import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, localizeText, setContentSource, speakableTexts } from '@vietlearning/content';
import { DialectSchema } from '@vietlearning/contracts/api';
import { createDbProvider, schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { publish } from '../dist/services/content/publish.js';
import { buildBundledLearnerEntries, seedFromBundled } from '../dist/services/content/seed.js';
import { approveItem, entryHash, submitItem, updateItem } from '../dist/services/content/workflow.js';
import { parsePhatKhoBaiArgs, runPhatKhoBai } from '../dist/tools/phat-kho-bai.js';
import { NO_CHANGES_LINE, buildSshArgs, parseThuOutput, runTuPhatKhoBai } from '../../../deploy/azure/tu-phat-kho-bai.mjs';
import { TARGET_JOB_NAME, runXetTuPhatKhoBai } from '../../../deploy/azure/xet-tu-phat-kho-bai.mjs';

const { adminAccounts, contentEntries, contentReleases, contentAudio, adminAuditLog } = schema;
const NOW = new Date('2027-01-02T10:00:00Z');
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
const capScript = join(repoRoot, 'deploy/azure/cap-nhat-tu-github.sh');
const linux = { skip: process.platform !== 'linux' };
const read = (rel) => readFileSync(join(repoRoot, rel), 'utf8');
const stripComments = (text) => text.split(/\r?\n/).filter((line) => !/^\s*#/.test(line)).join('\n');
const sha = (s) => createHash('sha256').update(s).digest('hex');

afterEach(() => setContentSource(BUNDLED));

async function setup() {
  const provider = createDbProvider({ DATABASE_URL: undefined, PGLITE_DIR: 'memory://' });
  const db = await provider.get();
  const dir = mkdtempSync(join(tmpdir(), 'phat-kho-bai-'));
  const blob = new FsBlobStore(join(dir, 'blobs'));
  return {
    provider,
    db,
    blob,
    dir,
    close: async () => {
      await provider.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function seedFullAudio(db, bundle) {
  const seen = new Set();
  const rows = [];
  setContentSource(bundle);
  try {
    for (const unit of bundle.course.units) {
      if (unit.inactive || unit.reviewed === false) continue;
      for (const dialect of DialectSchema.options) {
        for (const text of speakableTexts(unit.id, dialect)) {
          const key = `${dialect}\u0000${text}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const digest = sha(`${dialect}:${text}`);
          rows.push({
            text,
            dialect,
            blobKey: `content/audio/${digest}.wav`,
            sha256: digest,
            status: 'approved',
            origin: 'seed',
            createdAt: NOW,
          });
        }
      }
    }
  } finally {
    setContentSource(BUNDLED);
  }
  for (let i = 0; i < rows.length; i += 200) {
    await db.insert(contentAudio).values(rows.slice(i, i + 200)).onConflictDoNothing();
  }
}

async function snapshotTables(db) {
  const entries = await db.select().from(contentEntries);
  const releases = await db.select().from(contentReleases);
  const audits = await db.select().from(adminAuditLog);
  return {
    entryCount: entries.length,
    releaseVersions: releases.map((r) => r.version).sort((a, b) => a - b),
    auditCount: audits.length,
    entriesHash: sha(JSON.stringify(entries.sort((a, b) => `${a.id}:${a.rev}`.localeCompare(`${b.id}:${b.rev}`)))),
  };
}

test('parsePhatKhoBaiArgs: chỉ chấp nhận không tham số, thu, hoặc ghi <1-9 chữ số> <16 hex thường>', () => {
  assert.deepEqual(parsePhatKhoBaiArgs([]), { ok: true, parsed: { mode: 'thu' } });
  assert.deepEqual(parsePhatKhoBaiArgs(['thu']), { ok: true, parsed: { mode: 'thu' } });
  assert.deepEqual(parsePhatKhoBaiArgs(['ghi', '18', '0123456789abcdef']), {
    ok: true,
    parsed: { mode: 'ghi', baseVersion: 18, planHash: '0123456789abcdef' },
  });
  for (const bad of [
    ['xoa'],
    ['thu', 'extra'],
    ['ghi'],
    ['ghi', '18'],
    ['ghi', '0', '0123456789abcdef'],
    ['ghi', '01', '0123456789abcdef'],
    ['ghi', '1234567890', '0123456789abcdef'],
    ['ghi', '18', '0123456789ABCDEF'],
    ['ghi', '18', '0123456789abcde'],
    ['ghi', '18', '0123456789abcdef0'],
    ['ghi', '18', '0123456789abcdef', 'extra'],
  ]) {
    assert.equal(parsePhatKhoBaiArgs(bad).ok, false, `phải từ chối ${JSON.stringify(bad)}`);
  }
});

test('phat-kho-bai (thu): không ghi DB hay kho tệp (put/delete đều là no-op)', async () => {
  const s = await setup();
  try {
    const oldBundle = structuredClone(BUNDLED);
    const targetWord = oldBundle.words[0];
    targetWord.en = 'OLD_EN_FOR_DRY_RUN';
    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, oldBundle);
    const pub = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(pub.ok && pub.version === 1);

    const before = await snapshotTables(s.db);
    let putCalls = 0;
    let deleteCalls = 0;
    const spyBlob = {
      async put() { putCalls += 1; throw new Error('không được gọi put khi thu'); },
      get: (k, r) => s.blob.get(k, r),
      exists: (k) => s.blob.exists(k),
      async delete() { deleteCalls += 1; throw new Error('không được gọi delete khi thu'); },
      totalBytes: (p, o) => s.blob.totalBytes(p, o),
      listKeys: (p) => s.blob.listKeys(p),
    };

    const lines = [];
    const res = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: spyBlob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: (line) => lines.push(line),
    });

    assert.equal(res.code, 0, res.error || lines.join('\n'));
    assert.equal(res.ok, true);
    assert.equal(res.mode, 'thu');
    assert.equal(res.baseVersion, 1);
    assert.equal(res.newVersion, 2);
    assert.match(res.planHash, /^[0-9a-f]{16}$/);
    assert.equal(res.changes.some((c) => c.action === 'replace' && c.id === targetWord.id), true);
    assert.equal(putCalls, 0);
    assert.equal(deleteCalls, 0);
    assert.deepEqual(await snapshotTables(s.db), before);
  } finally {
    await s.close();
  }
});

test('phat-kho-bai (ghi): cập nhật mục seed, bỏ qua mục admin/AI và mục có nháp mới, thêm mục thiếu, giữ nguyên audioMap cũ và ghi audit', async () => {
  const s = await setup();
  try {
    const oldBundle = structuredClone(BUNDLED);
    const seedWord = oldBundle.words[0];
    const adminWord = oldBundle.words[1];
    const draftWord = oldBundle.words[2];
    const missingWordId = oldBundle.words[3].id;
    const origSeedEn = seedWord.en;
    const origMissingWord = structuredClone(oldBundle.words[3]);

    seedWord.en = 'OLD_SEED_EN';
    adminWord.en = 'ADMIN_EDITED_EN';
    draftWord.en = 'OLD_BEFORE_DRAFT_EN';
    oldBundle.words = oldBundle.words.filter((w) => w.id !== missingWordId);
    // Loại tham chiếu tạm tới missingWord để bản 1 phát hành được.
    for (const unit of oldBundle.course.units) {
      for (const lesson of unit.lessons) {
        lesson.exercises = lesson.exercises.filter((e) => !('word' in e && e.word === missingWordId) && !(e.target?.kind === 'word' && e.target.id === missingWordId));
      }
      unit.testOut = unit.testOut.filter((e) => !('word' in e && e.word === missingWordId) && !(e.target?.kind === 'word' && e.target.id === missingWordId));
    }

    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, BUNDLED);
    // Đánh dấu adminWord là do quản trị sửa (non-seed) và thêm bản nháp mới hơn cho draftWord.
    await s.db.update(contentEntries).set({ origin: 'manual' }).where(and(eq(contentEntries.id, adminWord.id), eq(contentEntries.rev, 1)));
    await s.db.insert(contentEntries).values({
      id: draftWord.id,
      kind: 'word',
      rev: 2,
      status: 'draft',
      origin: 'manual',
      doc: { ...draftWord, en: 'PENDING_DRAFT_EN' },
      editedAt: NOW,
    });
    const pub = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(pub.ok && pub.version === 1);
    const [v1] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 1));

    const dry = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dry.code, 0, dry.error);
    assert.equal(dry.changes.some((c) => c.action === 'replace' && c.id === seedWord.id), true);
    assert.equal(dry.changes.some((c) => c.action === 'add' && c.id === missingWordId), true);
    assert.equal(dry.skipped.some((x) => x.id === adminWord.id && x.reason === 'non_seed_origin'), true);
    assert.equal(dry.skipped.some((x) => x.id === draftWord.id && x.reason === 'newer_rev'), true);

    const writeRes = await runPhatKhoBai(['ghi', String(dry.baseVersion), dry.planHash], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: 'http://127.0.0.1:4000/v1/content/manifest',
      fetchImpl: async () => new Response(JSON.stringify({ version: 2 }), { status: 200, headers: { 'content-type': 'application/json' } }),
      now: () => NOW,
      out: () => {},
    });
    assert.equal(writeRes.code, 0, writeRes.error);
    assert.equal(writeRes.newVersion, 2);

    // seedWord rev 1 superseded, rev 2 approved seed với nội dung mới
    const seedRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, seedWord.id));
    seedRevs.sort((a, b) => a.rev - b.rev);
    assert.equal(seedRevs.length, 2);
    assert.equal(seedRevs[0].status, 'superseded');
    assert.equal(seedRevs[1].status, 'approved');
    assert.equal(seedRevs[1].origin, 'seed');
    assert.equal(seedRevs[1].doc.en, origSeedEn);

    // missingWord được thêm mới là approved seed
    const addedRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, missingWordId));
    assert.equal(addedRevs.length, 1);
    assert.equal(addedRevs[0].status, 'approved');
    assert.equal(addedRevs[0].origin, 'seed');
    assert.equal(addedRevs[0].doc.vi, origMissingWord.vi);

    // adminWord và draftWord không bị chạm
    const adminRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, adminWord.id));
    assert.equal(adminRevs.length, 1);
    assert.equal(adminRevs[0].origin, 'manual');
    assert.equal(adminRevs[0].doc.en, 'ADMIN_EDITED_EN');

    const draftRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, draftWord.id));
    assert.equal(draftRevs.length, 2);
    assert.equal(draftRevs.find((r) => r.status === 'draft').doc.en, 'PENDING_DRAFT_EN');

    // Mọi khóa/giá trị audioMap cũ giữ nguyên
    const [v2] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 2));
    for (const [group, items] of Object.entries(v1.audioMap)) {
      for (const [text, key] of Object.entries(items)) {
        assert.equal(v2.audioMap[group]?.[text], key, `đổi audioMap cũ ở ${group} | ${text}`);
      }
    }

    // Ghi admin_audit_log với tác nhân cli
    const audits = await s.db.select().from(adminAuditLog);
    const pubAudit = audits.find((a) => a.action === 'content.publish' && a.targetId === '2');
    assert.ok(pubAudit);
    assert.equal(pubAudit.actorKind, 'cli');
    assert.equal(pubAudit.actorUserId, null);
    assert.equal(pubAudit.targetType, 'content_release');
  } finally {
    await s.close();
  }
});

test('phat-kho-bai: từ chối khi DB lệch bản phát hành, sai baseVersion hoặc sai planHash', async () => {
  const s = await setup();
  try {
    const oldBundle = structuredClone(BUNDLED);
    oldBundle.words[0].en = 'OLD_EN';
    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, oldBundle);
    assert.ok((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).ok);

    const dry = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dry.code, 0, dry.error);

    const before = await snapshotTables(s.db);
    const wrongBase = await runPhatKhoBai(['ghi', '99', dry.planHash], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(wrongBase.code, 1);
    assert.match(wrongBase.error, /baseVersion/);
    assert.deepEqual(await snapshotTables(s.db), before);

    const wrongHash = await runPhatKhoBai(['ghi', '1', '0000000000000000'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(wrongHash.code, 1);
    assert.match(wrongHash.error, /planHash/);
    assert.deepEqual(await snapshotTables(s.db), before);

    // Sửa trực tiếp DB chưa phát hành => công cụ phải từ chối.
    await s.db.update(contentEntries).set({ doc: { ...oldBundle.words[1], en: 'UNPUBLISHED_CHANGE' } })
      .where(and(eq(contentEntries.id, oldBundle.words[1].id), eq(contentEntries.rev, 1)));
    const dirty = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dirty.code, 1);
    assert.match(dirty.error, /khác bản phát hành mới nhất/);
  } finally {
    await s.close();
  }
});

test('phat-kho-bai: thiếu âm thanh thì hủy và liệt kê nhóm + văn bản; có âm thanh ở nhóm khác cùng miền hoặc TTS_AUDIO_DIR thì dùng lại', async () => {
  const s = await setup();
  try {
    const baseBundle = structuredClone(BUNDLED);
    await seedFromBundled(s.db, { bundle: baseBundle, now: NOW });
    await seedFullAudio(s.db, baseBundle);
    assert.ok((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).ok);

    // Thêm một từ hoàn toàn mới vào u1 để phát sinh văn bản đọc mới chưa có âm thanh.
    const nextBundle = structuredClone(BUNDLED);
    const uniqueText = 'cốm làng vòng thử nghiệm';
    nextBundle.words.push({ id: 'w99991', vi: uniqueText, en: 'test green rice', reviewed: true });
    nextBundle.course.units.find((u) => u.id === 'u1').lessons[0].exercises.push({ type: 'meaning', word: 'w99991', dir: 'vi-en' });

    const missing = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: nextBundle,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(missing.code, 1);
    assert.match(missing.error, /Thiếu âm thanh/);
    assert.ok(missing.error.includes('u1-north'), missing.error);
    assert.ok(missing.error.includes(uniqueText), missing.error);

    // Cung cấp âm thanh qua TTS_AUDIO_DIR cho cả 3 miền => chạy thử đạt.
    const audioDir = join(s.dir, 'tts');
    mkdirSync(join(audioDir, 'packs'), { recursive: true });
    for (const dialect of DialectSchema.options) {
      const key = sha(`tts-dir:${dialect}:${uniqueText}`);
      writeFileSync(join(audioDir, `${key}.wav`), Buffer.alloc(128, 1));
      writeFileSync(join(audioDir, 'packs', `extra-${dialect}.json`), JSON.stringify({
        version: 1,
        pack: 'extra',
        dialect,
        model: 'test',
        voice: 'test',
        items: { [uniqueText]: key },
      }));
    }
    const withDir = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: nextBundle,
      learnerEntries: [],
      audioDir,
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(withDir.code, 0, withDir.error);
    assert.equal(withDir.addedAudio.filter((a) => a.text === uniqueText && a.source === 'tts_audio_dir').length, 3);

    // Trường hợp dùng lại từ nhóm khác cùng miền trong audioMap cũ (ví dụ u0c -> u0a).
    const [v1] = await s.db.select().from(contentReleases).where(eq(contentReleases.version, 1));
    const u0cText = Object.keys(v1.audioMap['u0c-north'] ?? {}).find(
      (t) => !(t in (v1.audioMap['u0a-north'] ?? {}))
        && (t in (v1.audioMap['u0c-central'] ?? {}))
        && (t in (v1.audioMap['u0c-south'] ?? {}))
        && localizeText(t, 'central') === t
        && localizeText(t, 'south') === t,
    );
    assert.ok(u0cText, 'cần có văn bản trong u0c chưa có ở u0a');
    const reuseBundle = structuredClone(BUNDLED);
    reuseBundle.words.push({ id: 'w99992', vi: u0cText, en: 'reused text', reviewed: true });
    reuseBundle.course.units.find((u) => u.id === 'u0a').lessons[0].exercises.push({ type: 'meaning', word: 'w99992', dir: 'vi-en' });
    const reused = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: reuseBundle,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(reused.code, 0, reused.error);
    const hit = reused.addedAudio.find((a) => a.group === 'u0a-north' && a.text === u0cText);
    assert.ok(hit, 'phải thêm u0a-north dùng lại từ u0c-north');
    assert.equal(hit.source, 'reused_audio_map');
    assert.equal(hit.key, v1.audioMap['u0c-north'][u0cText]);
  } finally {
    await s.close();
  }
});

test('phat-kho-bai: bỏ qua mục seed đã bị quản trị sửa qua luồng workflow (giữ origin=seed, editedBy khác null) hoặc có bản cũ editedBy khác null', async () => {
  const s = await setup();
  try {
    const [editor] = await s.db.insert(adminAccounts).values({ username: 'editor1', passwordHash: 'x' }).returning();
    const [reviewer] = await s.db.insert(adminAccounts).values({ username: 'reviewer1', passwordHash: 'x' }).returning();

    const oldBundle = structuredClone(BUNDLED);
    const workflowWord = oldBundle.words[0];
    const untouchedWord = oldBundle.words[1];
    const oldEditedWord = oldBundle.words[2];
    const origUntouchedEn = untouchedWord.en;

    workflowWord.en = 'SEEDED_DRAFT_EN';
    workflowWord.reviewed = false;
    untouchedWord.en = 'OLD_UNTOUCHED_SEED_EN';
    oldEditedWord.en = 'OLD_V2_AFTER_ADMIN_EDIT_EN';

    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, BUNDLED);

    const [seededDraft] = await s.db.select().from(contentEntries).where(eq(contentEntries.id, workflowWord.id));
    assert.equal(seededDraft.status, 'draft');
    assert.equal(seededDraft.origin, 'seed');
    assert.equal(seededDraft.editedBy, null);

    // Sửa nháp seed qua đúng 3 hàm workflow thật: update -> submit -> approve.
    const { id: _id, reviewed: _rev, ...draftInput } = { ...workflowWord, en: 'ADMIN_WORKFLOW_EN' };
    await s.db.transaction(async (tx) => {
      const updated = await updateItem(tx, workflowWord.id, {
        doc: draftInput,
        baseRev: seededDraft.rev,
        baseHash: entryHash(seededDraft),
        actorUserId: editor.id,
        now: NOW,
        blob: s.blob,
      });
      const submitted = await submitItem(tx, workflowWord.id, editor.id, NOW, entryHash(updated));
      await approveItem(tx, workflowWord.id, reviewer.id, NOW, entryHash(submitted), { blob: s.blob });
    });

    const [approvedAfterWorkflow] = await s.db.select().from(contentEntries).where(eq(contentEntries.id, workflowWord.id));
    assert.equal(approvedAfterWorkflow.status, 'approved');
    assert.equal(approvedAfterWorkflow.origin, 'seed');
    assert.equal(approvedAfterWorkflow.editedBy, editor.id);
    assert.equal(approvedAfterWorkflow.doc.en, 'ADMIN_WORKFLOW_EN');

    // Trường hợp bản cũ (superseded) có editedBy khác null nhưng bản mới nhất (approved) có origin='seed' và editedBy=null.
    await s.db.update(contentEntries)
      .set({ status: 'superseded', editedBy: editor.id })
      .where(and(eq(contentEntries.id, oldEditedWord.id), eq(contentEntries.rev, 1)));
    await s.db.insert(contentEntries).values({
      id: oldEditedWord.id,
      kind: 'word',
      rev: 2,
      status: 'approved',
      origin: 'seed',
      doc: { ...oldEditedWord, en: 'OLD_V2_AFTER_ADMIN_EDIT_EN', reviewed: true },
      editedBy: null,
      editedAt: NOW,
      reviewedAt: NOW,
    });

    const pub = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(pub.ok && pub.version === 1);

    const dry = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dry.code, 0, dry.error);
    assert.equal(dry.changes.some((c) => c.id === workflowWord.id), false);
    assert.equal(dry.skipped.some((x) => x.id === workflowWord.id && x.reason === 'admin_edited' && x.origin === 'seed'), true);
    assert.equal(dry.changes.some((c) => c.id === oldEditedWord.id), false);
    assert.equal(dry.skipped.some((x) => x.id === oldEditedWord.id && x.reason === 'admin_edited' && x.origin === 'seed'), true);
    assert.equal(dry.changes.some((c) => c.action === 'replace' && c.id === untouchedWord.id), true);

    const writeRes = await runPhatKhoBai(['ghi', String(dry.baseVersion), dry.planHash], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(writeRes.code, 0, writeRes.error);
    assert.equal(writeRes.newVersion, 2);

    const wfRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, workflowWord.id));
    assert.equal(wfRevs.length, 1);
    assert.equal(wfRevs[0].origin, 'seed');
    assert.equal(wfRevs[0].editedBy, editor.id);
    assert.equal(wfRevs[0].doc.en, 'ADMIN_WORKFLOW_EN');

    const oldEdRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, oldEditedWord.id));
    assert.equal(oldEdRevs.length, 2);
    assert.equal(oldEdRevs.find((r) => r.status === 'approved').doc.en, 'OLD_V2_AFTER_ADMIN_EDIT_EN');

    const untouchedRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, untouchedWord.id));
    assert.equal(untouchedRevs.find((r) => r.status === 'approved').doc.en, origUntouchedEn);
  } finally {
    await s.close();
  }
});

test('phat-kho-bai: không bao giờ thêm hoặc thay nội dung người học (LEARNER_CONTENT_KINDS, kể cả app_page); khác bản đóng sẵn thì bỏ qua với needs_review', async () => {
  const s = await setup();
  try {
    const allLearner = buildBundledLearnerEntries(true);
    const appPageEntry = allLearner.find((e) => e.kind === 'app_page');
    const roleplayEntry = allLearner.find((e) => e.kind === 'roleplay_scenario');
    const missingCultureEntry = allLearner.find((e) => e.kind === 'culture_card');
    const identicalHonorificEntry = allLearner.find((e) => e.kind === 'honorific_pair');
    assert.ok(appPageEntry && roleplayEntry && missingCultureEntry && identicalHonorificEntry);

    const modifiedAppPageDoc = structuredClone(appPageEntry.doc);
    const firstViKey = Object.keys(modifiedAppPageDoc.vi).find((k) => !k.startsWith('topic'));
    assert.ok(firstViKey);
    modifiedAppPageDoc.vi[firstViKey] = 'OLD_APP_PAGE_VALUE';

    const modifiedRoleplayDoc = structuredClone(roleplayEntry.doc);
    modifiedRoleplayDoc.title = 'OLD_ROLEPLAY_TITLE';

    const oldBundle = structuredClone(BUNDLED);
    const targetWord = oldBundle.words[0];
    const origWordEn = targetWord.en;
    targetWord.en = 'OLD_WORD_WITH_LEARNER_SKIP';

    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, BUNDLED);
    await s.db.insert(contentEntries).values([
      {
        id: appPageEntry.id,
        kind: appPageEntry.kind,
        rev: 1,
        status: 'approved',
        origin: 'seed',
        doc: modifiedAppPageDoc,
        editedBy: null,
        editedAt: NOW,
        reviewedAt: NOW,
      },
      {
        id: roleplayEntry.id,
        kind: roleplayEntry.kind,
        rev: 1,
        status: 'approved',
        origin: 'seed',
        doc: modifiedRoleplayDoc,
        editedBy: null,
        editedAt: NOW,
        reviewedAt: NOW,
      },
      {
        id: identicalHonorificEntry.id,
        kind: identicalHonorificEntry.kind,
        rev: 1,
        status: 'approved',
        origin: 'seed',
        doc: structuredClone(identicalHonorificEntry.doc),
        editedBy: null,
        editedAt: NOW,
        reviewedAt: NOW,
      },
    ]);
    assert.ok((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).ok);

    const learnerSubset = [appPageEntry, roleplayEntry, missingCultureEntry, identicalHonorificEntry];
    const dry = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: learnerSubset,
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dry.code, 0, dry.error);
    assert.deepEqual(
      dry.changes.map((c) => c.id),
      [targetWord.id],
    );
    assert.equal(dry.skipped.some((x) => x.id === appPageEntry.id && x.reason === 'needs_review'), true);
    assert.equal(dry.skipped.some((x) => x.id === roleplayEntry.id && x.reason === 'needs_review'), true);
    assert.equal(dry.skipped.some((x) => x.id === missingCultureEntry.id && x.reason === 'needs_review'), true);
    assert.equal(dry.skipped.some((x) => x.id === identicalHonorificEntry.id), false);

    const writeRes = await runPhatKhoBai(['ghi', String(dry.baseVersion), dry.planHash], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: learnerSubset,
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(writeRes.code, 0, writeRes.error);

    const appPageRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, appPageEntry.id));
    assert.equal(appPageRevs.length, 1);
    assert.equal(appPageRevs[0].doc.vi[firstViKey], 'OLD_APP_PAGE_VALUE');

    const roleplayRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, roleplayEntry.id));
    assert.equal(roleplayRevs.length, 1);
    assert.equal(roleplayRevs[0].doc.title, 'OLD_ROLEPLAY_TITLE');

    const missingCultureRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, missingCultureEntry.id));
    assert.equal(missingCultureRevs.length, 0);

    const wordRevs = await s.db.select().from(contentEntries).where(eq(contentEntries.id, targetWord.id));
    assert.equal(wordRevs.find((r) => r.status === 'approved').doc.en, origWordEn);
  } finally {
    await s.close();
  }
});

test('phat-kho-bai (ghi): kiểm sau commit thất bại thì trả mã thoát 3 nhưng DB đã commit', async () => {
  const s = await setup();
  try {
    const oldBundle = structuredClone(BUNDLED);
    oldBundle.words[0].en = 'OLD_EN_FOR_POST_COMMIT';
    await seedFromBundled(s.db, { bundle: oldBundle, now: NOW });
    await seedFullAudio(s.db, BUNDLED);
    assert.ok((await publish(s.db, s.blob, { actorUserId: null, now: NOW })).ok);

    const dry = await runPhatKhoBai(['thu'], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: null,
      now: () => NOW,
      out: () => {},
    });
    assert.equal(dry.code, 0, dry.error);

    const writeRes = await runPhatKhoBai(['ghi', String(dry.baseVersion), dry.planHash], {
      db: s.db,
      blob: s.blob,
      bundle: BUNDLED,
      learnerEntries: [],
      manifestUrl: 'http://127.0.0.1:4000/v1/content/manifest',
      fetchImpl: async () => new Response(JSON.stringify({ version: 1 }), { status: 200, headers: { 'content-type': 'application/json' } }),
      now: () => NOW,
      out: () => {},
    });
    assert.equal(writeRes.code, 3);
    assert.equal(writeRes.ok, false);
    assert.equal(writeRes.newVersion, 2);
    assert.match(writeRes.error, /Đã commit bản 2/);
    assert.match(writeRes.error, /manifest/);

    const releases = await s.db.select().from(contentReleases);
    assert.deepEqual(releases.map((r) => r.version).sort((a, b) => a - b), [1, 2]);
  } finally {
    await s.close();
  }
});

test('workflow phat-kho-bai.yml: giữ nút bấm tay thu/ghi, thêm workflow_run có job xét riêng không secret/concurrency và không nội suy vào run', () => {
  const yml = stripComments(read('.github/workflows/phat-kho-bai.yml'));
  const deployYml = stripComments(read('.github/workflows/cap-nhat-may-chu-thu.yml'));
  const toolSrc = read('apps/gateway/src/tools/phat-kho-bai.ts');

  // Khớp chuỗi thật trong công cụ apps/gateway/src/tools/phat-kho-bai.ts để tránh lệch về sau.
  assert.ok(toolSrc.includes(`out('${NO_CHANGES_LINE}')`), 'công cụ đã đổi chuỗi không có thay đổi');
  assert.ok(
    toolSrc.includes('out(`OK: chạy thử đạt. Sẵn sàng phát hành bản ${baseVersion + 1} với: ghi ${baseVersion} ${planHash}`)'),
    'công cụ đã đổi chuỗi sẵn sàng phát hành',
  );
  assert.ok(deployYml.includes(`name: Cập nhật máy chủ thử`), 'tên workflow triển khai đã đổi');
  assert.ok(deployYml.includes(`name: ${TARGET_JOB_NAME}`), 'tên job kiểm sau triển khai đã đổi');

  const onMatch = yml.match(/^on:\r?\n([\s\S]*?)^permissions:/m);
  assert.ok(onMatch, 'thiếu khối on:');
  assert.match(onMatch[1], /\bworkflow_dispatch:/);
  assert.match(onMatch[1], /\bworkflow_run:/);
  assert.match(onMatch[1], /workflows:\s*\[Cập nhật máy chủ thử\]/);
  assert.match(onMatch[1], /types:\s*\[completed\]/);
  assert.match(onMatch[1], /branches:\s*\[main\]/);
  assert.doesNotMatch(onMatch[1], /\b(push|pull_request|schedule)\s*:/);
  assert.match(onMatch[1], /mode:/);
  assert.match(onMatch[1], /type:\s*choice/);
  assert.match(onMatch[1], /options:\s*\[thu,\s*ghi\]/);
  assert.match(onMatch[1], /default:\s*thu/);
  assert.match(onMatch[1], /base_version:/);
  assert.match(onMatch[1], /plan_hash:/);

  assert.match(yml, /^permissions:\r?\n\s+contents:\s*read\b/m);
  assert.doesNotMatch(yml, /\bwrite\b/);

  // Tách 3 job theo thứ tự
  const jobsPart = yml.split(/^jobs:\r?\n/m)[1];
  assert.ok(jobsPart, 'thiếu khối jobs:');
  const jobMatches = [...jobsPart.matchAll(/^  ([a-z0-9-]+):\r?\n/gm)];
  const topJobs = jobMatches.map((m) => m[1]);
  assert.deepEqual(topJobs, ['xet-tu-dong', 'tu-phat-kho-bai', 'phat-kho-bai']);

  const jobBlocks = {};
  for (let i = 0; i < jobMatches.length; i += 1) {
    const start = jobMatches[i].index;
    const end = i + 1 < jobMatches.length ? jobMatches[i + 1].index : jobsPart.length;
    jobBlocks[jobMatches[i][1]] = jobsPart.slice(start, end);
  }

  // Job xét tự động: quyền actions: read, KHÔNG secret, KHÔNG environment, KHÔNG concurrency group.
  const xetBlock = jobBlocks['xet-tu-dong'];
  assert.match(xetBlock, /github\.ref == 'refs\/heads\/main'/);
  assert.match(xetBlock, /github\.event_name == 'workflow_run'/);
  assert.match(xetBlock, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(xetBlock, /github\.event\.workflow_run\.head_branch == 'main'/);
  assert.match(xetBlock, /github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
  assert.match(xetBlock, /permissions:\r?\n\s+contents:\s*read\r?\n\s+actions:\s*read\b/);
  assert.doesNotMatch(xetBlock, /\benvironment:/);
  assert.doesNotMatch(xetBlock, /\bconcurrency:/);
  assert.doesNotMatch(xetBlock, /\bsecrets\./);
  assert.ok(xetBlock.includes('node deploy/azure/xet-tu-phat-kho-bai.mjs'));

  // Job tự phát kho bài: chỉ chạy khi xet-tu-dong trả chay == 'true', dùng chung environment/concurrency.
  const autoBlock = jobBlocks['tu-phat-kho-bai'];
  assert.match(autoBlock, /\bneeds:\s*xet-tu-dong\b/);
  assert.match(autoBlock, /github\.ref == 'refs\/heads\/main'/);
  assert.match(autoBlock, /github\.event_name == 'workflow_run'/);
  assert.match(autoBlock, /needs\.xet-tu-dong\.result == 'success'/);
  assert.match(autoBlock, /needs\.xet-tu-dong\.outputs\.chay == 'true'/);
  assert.match(autoBlock, /\benvironment:\s*may-chu-thu\b/);
  assert.match(autoBlock, /concurrency:\r?\n\s+group:\s*cap-nhat-may-chu-thu\r?\n\s+cancel-in-progress:\s*false\b/);
  assert.doesNotMatch(autoBlock, /\bactions:\s*read\b/);
  assert.ok(autoBlock.includes('node deploy/azure/tu-phat-kho-bai.mjs'));
  assert.match(autoBlock, /if:\s*steps\.phat\.outputs\.da_ghi == 'true'/);
  assert.ok(autoBlock.split(/[\s"'()]+/).some((word) => word === 'https://api-thu.becutit.me/v1/content/manifest'));

  // Job bấm tay: chỉ chạy khi workflow_dispatch trên main, giữ nguyên cấu hình cũ.
  const manualBlock = jobBlocks['phat-kho-bai'];
  assert.match(manualBlock, /github\.ref == 'refs\/heads\/main'/);
  assert.match(manualBlock, /github\.event_name == 'workflow_dispatch'/);
  assert.match(manualBlock, /\benvironment:\s*may-chu-thu\b/);
  assert.match(manualBlock, /concurrency:\r?\n\s+group:\s*cap-nhat-may-chu-thu\r?\n\s+cancel-in-progress:\s*false\b/);
  assert.ok(manualBlock.includes('GITHUB_STEP_SUMMARY'));
  // So khớp nguyên từ (không so chuỗi con) để CodeQL không báo nhầm kiểm URL.
  assert.ok(manualBlock.split(/[\s"'()]+/).some((word) => word === 'https://api-thu.becutit.me/v1/content/manifest'));

  const secretRefs = [...yml.matchAll(/\bsecrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual(secretRefs, ['MAY_CHU_THU_SSH_KEY', 'MAY_CHU_THU_SSH_KEY']);

  // Không nội suy ${{ }} vào bất kỳ dòng run: nào (cả single-line lẫn block script).
  const runBlocks = [...yml.matchAll(/^[ \t]+run:\s*(?:\|\r?\n([\s\S]*?)(?=^[ \t]{6}- |^[ \t]{2,4}\S|$)|([^\r\n]+))/gm)];
  assert.ok(runBlocks.length >= 6, 'thiếu các bước run:');
  for (const m of runBlocks) {
    const script = m[1] ?? m[2] ?? '';
    assert.doesNotMatch(script, /\$\{\{/, `không được nội suy biểu thức GitHub trực tiếp vào run: ${script.slice(0, 80)}`);
  }

  // Cùng SHA checkout/setup-node và phiên bản cloudflared như cap-nhat-may-chu-thu.yml
  const checkoutSha = deployYml.match(/actions\/checkout@([0-9a-f]{40})/)?.[1];
  const setupNodeSha = deployYml.match(/actions\/setup-node@([0-9a-f]{40})/)?.[1];
  const cfVer = deployYml.match(/CLOUDFLARED_VERSION:\s*'([^']+)'/)?.[1];
  const cfSha = deployYml.match(/CLOUDFLARED_SHA256:\s*'([0-9a-f]{64})'/)?.[1];
  assert.ok(checkoutSha && setupNodeSha && cfVer && cfSha);
  const usesList = [...yml.matchAll(/uses:\s*([^\s]+)/g)].map((m) => m[1]);
  assert.deepEqual(usesList, [
    `actions/checkout@${checkoutSha}`,
    `actions/setup-node@${setupNodeSha}`,
    `actions/checkout@${checkoutSha}`,
    `actions/setup-node@${setupNodeSha}`,
    `actions/checkout@${checkoutSha}`,
  ]);
  assert.ok(autoBlock.includes(`CLOUDFLARED_VERSION: '${cfVer}'`));
  assert.ok(autoBlock.includes(`CLOUDFLARED_SHA256: '${cfSha}'`));
  assert.ok(manualBlock.includes(`CLOUDFLARED_VERSION: '${cfVer}'`));
  assert.ok(manualBlock.includes(`CLOUDFLARED_SHA256: '${cfSha}'`));

  for (const flag of [
    '-o StrictHostKeyChecking=yes',
    '-o UserKnownHostsFile=deploy/azure/known_hosts',
    '-o GlobalKnownHostsFile=/dev/null',
    '-o HostKeyAlias=becutit-thu',
    '-o IdentitiesOnly=yes',
    '-o BatchMode=yes',
    '-o ProxyCommand="cloudflared access ssh --hostname %h"',
    '-o ServerAliveInterval=15',
    'becutit-deploy@ssh.becutit.me',
  ]) {
    assert.ok(manualBlock.includes(flag), `thiếu tùy chọn SSH ở job bấm tay: ${flag}`);
  }
  assert.doesNotMatch(yml, /\bssh\s+-v/);
  assert.doesNotMatch(yml, /\bset\s+-x\b/);
});

test('workflow .github/workflows/*.yml: mọi dòng không rỗng ở cột 0 là khóa cấp cao nhất hoặc chú thích', () => {
  const dir = join(repoRoot, '.github/workflows');
  const files = readdirSync(dir).filter((f) => f.endsWith('.yml')).sort();
  assert.ok(files.length > 0, 'không tìm thấy tệp workflow nào');
  const bad = [];
  for (const file of files) {
    const lines = readFileSync(join(dir, file), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.length === 0 || /^[ \t]/.test(line)) continue;
      if (!/^(?:#|[A-Za-z_][A-Za-z0-9_-]*:(?:\s|$))/.test(line)) {
        bad.push(`${file}:${i + 1}: ${line}`);
      }
    }
  }
  assert.deepEqual(bad, [], `Có dòng bắt đầu ở cột 0 không phải khóa cấp cao nhất hay chú thích:\n${bad.join('\n')}`);
});

function createKhoBaiScriptFixture(t, { blobProvider = 'fs', withTool = true, createBlobDir = true } = {}) {
  const tmp = mkdtempSync(join(tmpdir(), 'kho-bai-sh-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));

  const root = join(tmp, 'opt');
  const current = join(root, 'current');
  const gwDir = join(current, 'apps', 'gateway');
  const toolDir = join(gwDir, 'dist', 'tools');
  const blobDir = join(tmp, 'blobs');
  const binDir = join(tmp, 'bin');
  const logFile = join(tmp, 'calls.log');
  mkdirSync(gwDir, { recursive: true });
  mkdirSync(binDir, { recursive: true });
  if (withTool) {
    mkdirSync(toolDir, { recursive: true });
    writeFileSync(join(toolDir, 'phat-kho-bai.js'), '// stub\n');
  }
  if (createBlobDir) mkdirSync(blobDir, { recursive: true });
  writeFileSync(logFile, '');

  const envFile = join(tmp, 'gateway.env');
  writeFileSync(envFile, `NODE_ENV=production\nPORT=4000\nBLOB_PROVIDER=${blobProvider}\nBLOB_DIR=${blobDir}\n`, { mode: 0o600 });

  const healthFile = join(tmp, 'health');
  writeFileSync(healthFile, 'healthy');

  const pgrepStub = join(binDir, 'pgrep');
  writeFileSync(pgrepStub, '#!/usr/bin/env bash\nexit "${STUB_PGREP_EXIT:-1}"\n', { mode: 0o755 });

  const systemctlStub = join(binDir, 'systemctl');
  writeFileSync(
    systemctlStub,
    `#!/usr/bin/env bash
printf 'systemctl %s\\n' "$*" >> "${logFile}"
if [ "\${1:-}" = "start" ] && [ "\${STUB_BACKUP_FAIL:-0}" = "1" ]; then
  exit 1
fi
exit 0
`,
    { mode: 0o755 },
  );

  const systemdRunStub = join(binDir, 'systemd-run');
  writeFileSync(
    systemdRunStub,
    `#!/usr/bin/env bash
printf 'systemd-run %s\\n' "$*" >> "${logFile}"
echo "planHash: 0123456789abcdef"
exit "\${STUB_SYSTEMD_RUN_EXIT:-0}"
`,
    { mode: 0o755 },
  );

  const nodeStub = join(binDir, 'node');
  writeFileSync(nodeStub, '#!/usr/bin/env bash\nexit 0\n', { mode: 0o755 });

  function runHeader(header, { extraEnv = {}, args = [] } = {}) {
    return spawnSync('bash', [capScript, ...args], {
      input: `${header}\n`,
      encoding: 'utf8',
      timeout: 15_000,
      env: {
        PATH: process.env.PATH,
        HOME: tmp,
        BECUTIT_ROOT: root,
        BECUTIT_ENV_FILE: envFile,
        BECUTIT_HEALTH_URL: `file://${healthFile}`,
        BECUTIT_HEALTH_WAIT_SEC: '1',
        BECUTIT_NODE_BIN: nodeStub,
        BECUTIT_PGREP_BIN: pgrepStub,
        BECUTIT_SYSTEMCTL_BIN: systemctlStub,
        BECUTIT_SYSTEMD_RUN_BIN: systemdRunStub,
        ...extraEnv,
      },
    });
  }

  return {
    root,
    current,
    gwDir,
    blobDir,
    envFile,
    calls: () => readFileSync(logFile, 'utf8'),
    runHeader,
  };
}

test('cap-nhat-tu-github.sh (kho-bai): từ chối tiêu đề sai định dạng, thiếu công cụ, bận hoặc sao lưu hỏng', linux, (t) => {
  const f = createKhoBaiScriptFixture(t);
  for (const bad of [
    'kho-bai',
    'kho-bai xoa',
    'kho-bai thu extra',
    'kho-bai thu ',
    'kho-bai ghi',
    'kho-bai ghi 0 0123456789abcdef',
    'kho-bai ghi 01 0123456789abcdef',
    'kho-bai ghi 1234567890 0123456789abcdef',
    'kho-bai ghi 1 0123456789ABCDEF',
    'kho-bai ghi 1 0123456789abcde',
    'kho-bai ghi 1 0123456789abcdef0',
    'kho-bai ghi 1 0123456789abcdef;id',
    'kho-bai ghi 1 $(id)',
    'kho-bai thu\r',
  ]) {
    const res = f.runHeader(bad);
    assert.notEqual(res.status, 0, `phải từ chối tiêu đề ${JSON.stringify(bad)}`);
    assert.match(res.stderr, /tiêu đề không hợp lệ/);
  }
  assert.equal(f.calls(), '');

  const busy = f.runHeader('kho-bai thu', { extraEnv: { STUB_PGREP_EXIT: '0' } });
  assert.notEqual(busy.status, 0);

  const backupFail = f.runHeader('kho-bai ghi 18 0123456789abcdef', { extraEnv: { STUB_BACKUP_FAIL: '1' } });
  assert.notEqual(backupFail.status, 0);
  assert.match(f.calls(), /systemctl start becutit-backup\.service/);
  assert.doesNotMatch(f.calls(), /systemd-run/);

  const noTool = createKhoBaiScriptFixture(t, { withTool: false });
  const miss = noTool.runHeader('kho-bai thu');
  assert.notEqual(miss.status, 0);
  assert.match(miss.stderr, /thiếu công cụ phát kho bài/);
  assert.equal(noTool.calls(), '');
});

test('cap-nhat-tu-github.sh (kho-bai): thu không backup/ReadWritePaths/restart; ghi có backup, ReadWritePaths chỉ với fs và restart', linux, (t) => {
  const fsFix = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const rThu = fsFix.runHeader('kho-bai thu');
  assert.equal(rThu.status, 0, rThu.stderr || rThu.stdout);
  assert.ok(rThu.stdout.includes('planHash: 0123456789abcdef'));
  const thuCalls = fsFix.calls();
  assert.doesNotMatch(thuCalls, /systemctl start becutit-backup\.service/);
  assert.doesNotMatch(thuCalls, /systemctl restart becutit-gateway/);
  assert.doesNotMatch(thuCalls, /ReadWritePaths=/);
  assert.match(thuCalls, /systemd-run .*User=becutit/);
  assert.match(thuCalls, /WorkingDirectory=.*\/current\/apps\/gateway/);
  assert.match(thuCalls, /ProtectSystem=strict/);
  assert.match(thuCalls, /ProtectHome=true/);
  assert.match(thuCalls, /PrivateTmp=true/);
  assert.match(thuCalls, /NoNewPrivileges=true/);

  const fsGhi = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const rGhiFs = fsGhi.runHeader('kho-bai ghi 18 0123456789abcdef');
  assert.equal(rGhiFs.status, 0, rGhiFs.stderr || rGhiFs.stdout);
  const ghiFsCalls = fsGhi.calls();
  const backupIdx = ghiFsCalls.indexOf('systemctl start becutit-backup.service');
  const runIdx = ghiFsCalls.indexOf('systemd-run');
  const restartIdx = ghiFsCalls.indexOf('systemctl restart becutit-gateway');
  assert.ok(backupIdx >= 0 && runIdx > backupIdx && restartIdx > runIdx, ghiFsCalls);
  assert.ok(ghiFsCalls.includes(`ReadWritePaths=${fsGhi.blobDir}`), ghiFsCalls);

  const r2Ghi = createKhoBaiScriptFixture(t, { blobProvider: 'r2', createBlobDir: false });
  const rGhiR2 = r2Ghi.runHeader('kho-bai ghi 18 0123456789abcdef');
  assert.equal(rGhiR2.status, 0, rGhiR2.stderr || rGhiR2.stdout);
  assert.doesNotMatch(r2Ghi.calls(), /ReadWritePaths=/);
  assert.match(r2Ghi.calls(), /systemctl start becutit-backup\.service/);
  assert.match(r2Ghi.calls(), /systemctl restart becutit-gateway/);
});

test('cap-nhat-tu-github.sh (kho-bai): mã 3 ở chế độ ghi vẫn khởi động lại Gateway, kiểm /healthz rồi thoát 1 kèm cảnh báo', linux, (t) => {
  const okHealth = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const r3Ok = okHealth.runHeader('kho-bai ghi 18 0123456789abcdef', { extraEnv: { STUB_SYSTEMD_RUN_EXIT: '3' } });
  assert.equal(r3Ok.status, 1);
  const okCalls = okHealth.calls();
  const backupIdx = okCalls.indexOf('systemctl start becutit-backup.service');
  const runIdx = okCalls.indexOf('systemd-run');
  const restartIdx = okCalls.indexOf('systemctl restart becutit-gateway');
  assert.ok(backupIdx >= 0 && runIdx > backupIdx && restartIdx > runIdx, okCalls);
  assert.match(r3Ok.stderr, /ĐÃ được ghi/);
  assert.match(r3Ok.stderr, /mã 3/);

  const badHealth = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const r3Bad = badHealth.runHeader('kho-bai ghi 18 0123456789abcdef', {
    extraEnv: {
      STUB_SYSTEMD_RUN_EXIT: '3',
      BECUTIT_HEALTH_URL: `file://${join(badHealth.root, 'khong-ton-tai')}`,
      BECUTIT_HEALTH_WAIT_SEC: '1',
    },
  });
  assert.equal(r3Bad.status, 1);
  assert.match(badHealth.calls(), /systemctl restart becutit-gateway/);
  assert.match(r3Bad.stderr, /ĐÃ ghi/);
  assert.match(r3Bad.stderr, /healthz/);

  const r1Ghi = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const r1Res = r1Ghi.runHeader('kho-bai ghi 18 0123456789abcdef', { extraEnv: { STUB_SYSTEMD_RUN_EXIT: '1' } });
  assert.equal(r1Res.status, 1);
  assert.match(r1Ghi.calls(), /systemctl start becutit-backup\.service/);
  assert.match(r1Ghi.calls(), /systemd-run/);
  assert.doesNotMatch(r1Ghi.calls(), /systemctl restart becutit-gateway/);

  const r3Thu = createKhoBaiScriptFixture(t, { blobProvider: 'fs' });
  const r3ThuRes = r3Thu.runHeader('kho-bai thu', { extraEnv: { STUB_SYSTEMD_RUN_EXIT: '3' } });
  assert.equal(r3ThuRes.status, 1);
  assert.doesNotMatch(r3Thu.calls(), /systemctl start becutit-backup\.service/);
  assert.doesNotMatch(r3Thu.calls(), /systemctl restart becutit-gateway/);
});

function createCiEnvFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'tu-phat-kho-bai-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const outputFile = join(dir, 'github_output');
  const summaryFile = join(dir, 'github_summary');
  const knownHosts = join(dir, 'known_hosts');
  writeFileSync(outputFile, '');
  writeFileSync(summaryFile, '');
  writeFileSync(knownHosts, 'becutit-thu ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIStub\n');
  return {
    dir,
    outputFile,
    summaryFile,
    knownHosts,
    readOutput: () => readFileSync(outputFile, 'utf8'),
    readSummary: () => readFileSync(summaryFile, 'utf8'),
  };
}

test('xet-tu-phat-kho-bai.mjs: chỉ trả chay=true khi đúng repo, nhánh main, conclusion=success và job kiểm sau triển khai thành công', (t) => {
  const baseEnv = (fx, extra = {}) => ({
    GITHUB_OUTPUT: fx.outputFile,
    GITHUB_STEP_SUMMARY: fx.summaryFile,
    GITHUB_REPOSITORY: 'owner/CuTit',
    RUN_ID: '12345',
    RUN_ATTEMPT: '2',
    GH_TOKEN: 'ghs_stub_token',
    HEAD_REPO: 'owner/CuTit',
    HEAD_BRANCH: 'main',
    RUN_CONCLUSION: 'success',
    ...extra,
  });

  // Đủ điều kiện (kiểm phân trang nhiều trang và đúng tham số gh api).
  const okFx = createCiEnvFixture(t);
  let seenArgs = null;
  const okRes = runXetTuPhatKhoBai(baseEnv(okFx), {
    log: () => {},
    errLog: () => {},
    runGh: (args) => {
      seenArgs = args;
      return {
        status: 0,
        signal: null,
        stdout: JSON.stringify([
          { total_count: 2, jobs: [{ name: 'Xét có cần cập nhật', status: 'completed', conclusion: 'success' }] },
          { total_count: 2, jobs: [{ name: TARGET_JOB_NAME, status: 'completed', conclusion: 'success' }] },
        ]),
        stderr: '',
        error: null,
      };
    },
  });
  assert.equal(okRes.code, 0);
  assert.equal(okRes.chay, true);
  assert.equal(okFx.readOutput(), 'chay=true\n');
  assert.deepEqual(seenArgs, [
    'api',
    '--paginate',
    '--slurp',
    'repos/owner/CuTit/actions/runs/12345/attempts/2/jobs?per_page=100',
  ]);

  // Các trường hợp bỏ qua an toàn (chay=false, mã 0).
  for (const [label, extraEnv, pages, expectCallGh] of [
    ['fork khác repo', { HEAD_REPO: 'fork/CuTit' }, [], false],
    ['nhánh khác main', { HEAD_BRANCH: 'feat/test' }, [], false],
    ['workflow thất bại', { RUN_CONCLUSION: 'failure' }, [], false],
    [
      'lượt bỏ qua triển khai (không có job kiểm)',
      {},
      [{ total_count: 1, jobs: [{ name: 'Xét có cần cập nhật', status: 'completed', conclusion: 'success' }] }],
      true,
    ],
    [
      'job kiểm bị skipped',
      {},
      [{ total_count: 1, jobs: [{ name: TARGET_JOB_NAME, status: 'completed', conclusion: 'skipped' }] }],
      true,
    ],
    [
      'job kiểm chưa xong',
      {},
      [{ total_count: 1, jobs: [{ name: TARGET_JOB_NAME, status: 'in_progress', conclusion: null }] }],
      true,
    ],
  ]) {
    const fx = createCiEnvFixture(t);
    let called = false;
    const res = runXetTuPhatKhoBai(baseEnv(fx, extraEnv), {
      log: () => {},
      errLog: () => {},
      runGh: () => {
        called = true;
        return { status: 0, signal: null, stdout: JSON.stringify(pages), stderr: '', error: null };
      },
    });
    assert.equal(res.code, 0, label);
    assert.equal(res.chay, false, label);
    assert.equal(fx.readOutput(), 'chay=false\n', label);
    assert.equal(called, expectCallGh, label);
  }

  // Các trường hợp lỗi phải trả mã 1 (không bỏ qua âm thầm).
  for (const [label, extraEnv, ghRes] of [
    ['thiếu GITHUB_OUTPUT', { GITHUB_OUTPUT: '' }, null],
    ['RUN_ID sai', { RUN_ID: '12a' }, null],
    ['RUN_ATTEMPT sai', { RUN_ATTEMPT: '0' }, null],
    ['thiếu GH_TOKEN', { GH_TOKEN: '' }, null],
    ['gh thoát khác 0', {}, { status: 1, signal: null, stdout: '', stderr: 'boom', error: null }],
    ['gh lỗi tiến trình', {}, { status: null, signal: null, stdout: '', stderr: '', error: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }],
    ['JSON hỏng', {}, { status: 0, signal: null, stdout: '{bad', stderr: '', error: null }],
    ['mảng trang rỗng', {}, { status: 0, signal: null, stdout: '[]', stderr: '', error: null }],
    ['thiếu jobs', {}, { status: 0, signal: null, stdout: '[{}]', stderr: '', error: null }],
    [
      'thiếu job so với total_count',
      {},
      { status: 0, signal: null, stdout: JSON.stringify([{ total_count: 2, jobs: [{ name: TARGET_JOB_NAME, status: 'completed', conclusion: 'success' }] }]), stderr: '', error: null },
    ],
    [
      'trùng tên job kiểm',
      {},
      {
        status: 0,
        signal: null,
        stdout: JSON.stringify([{
          total_count: 2,
          jobs: [
            { name: TARGET_JOB_NAME, status: 'completed', conclusion: 'success' },
            { name: TARGET_JOB_NAME, status: 'completed', conclusion: 'success' },
          ],
        }]),
        stderr: '',
        error: null,
      },
    ],
  ]) {
    const fx = createCiEnvFixture(t);
    const res = runXetTuPhatKhoBai(baseEnv(fx, extraEnv), {
      log: () => {},
      errLog: () => {},
      runGh: () => ghRes,
    });
    assert.equal(res.code, 1, label);
    assert.equal(res.chay, null, label);
  }
});

test('parseThuOutput: nhận diện nghiêm ngặt không đổi / sẵn sàng phát hành / mọi trường hợp bất thường', () => {
  const noChangeOut = [
    '==> Chạy phát kho bài (thu) bằng user becutit',
    'Chế độ: CHẠY THỬ (thu - không ghi dữ liệu)',
    'Phiên bản gốc: 18',
    'Thay thế (seed): 0',
    'Thêm mới (seed): 0',
    'Bỏ qua: 1',
    '  - [bỏ qua] app_page:home (needs_review)',
    'Âm thanh mới thêm vào audioMap: 0',
    NO_CHANGES_LINE,
  ].join('\n');
  assert.deepEqual(parseThuOutput(noChangeOut), { action: 'noop', reason: NO_CHANGES_LINE });

  const readyOut = [
    '==> Chạy phát kho bài (thu) bằng user becutit',
    'Chế độ: CHẠY THỬ (thu - không ghi dữ liệu)',
    'Phiên bản gốc: 18',
    'planHash: 0123456789abcdef',
    'Thay thế (seed): 1',
    '  - [thay] word:w1 (rev 1 -> 2)',
    'Thêm mới (seed): 0',
    'Bỏ qua: 0',
    'Âm thanh mới thêm vào audioMap: 1',
    '  - [audio] u1-north | OK: chạy thử đạt. Sẵn sàng phát hành bản 99 với: ghi 98 fedcba9876543210 (content_audio)',
    'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef',
  ].join('\n');
  assert.deepEqual(parseThuOutput(readyOut), {
    action: 'write',
    baseVersion: '18',
    newVersion: '19',
    planHash: '0123456789abcdef',
    header: 'kho-bai ghi 18 0123456789abcdef',
  });

  // Trường hợp chỉ thêm audioMap (nếu công cụ sau này hỗ trợ và in cùng dòng xác nhận).
  const audioOnlyOut = [
    'Chế độ: CHẠY THỬ (thu - không ghi dữ liệu)',
    'Phiên bản gốc: 18',
    'planHash: abcdef0123456789',
    'Thay thế (seed): 0',
    'Thêm mới (seed): 0',
    'Âm thanh mới thêm vào audioMap: 2',
    'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 abcdef0123456789',
  ].join('\n');
  assert.equal(parseThuOutput(audioOnlyOut).action, 'write');
  assert.equal(parseThuOutput(audioOnlyOut).header, 'kho-bai ghi 18 abcdef0123456789');

  // Biên 9 chữ số -> 10 chữ số.
  assert.equal(
    parseThuOutput('OK: chạy thử đạt. Sẵn sàng phát hành bản 1000000000 với: ghi 999999999 0123456789abcdef').action,
    'write',
  );

  // Mọi trường hợp lỗi / mơ hồ / mâu thuẫn / chèn thêm dòng.
  for (const [label, bad] of [
    ['không phải chuỗi', null],
    ['rỗng', ''],
    ['không nhận ra', 'OK: xong rồi'],
    ['chỉ xuất hiện trong dòng audio', '  - [audio] u1-north | OK: chạy thử đạt. Sẵn sàng phát hành bản 2 với: ghi 1 0123456789abcdef (content_audio)'],
    ['bản mới không bằng base+1', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 20 với: ghi 18 0123456789abcdef'],
    ['số 0 đầu', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 02 với: ghi 01 0123456789abcdef'],
    ['hex hoa', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789ABCDEF'],
    ['hex thiếu ký tự', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcde'],
    ['khoảng trắng đầu dòng', ' OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef'],
    ['đuôi rác', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef extra'],
    ['CR lẫn giữa dòng', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\rgarbage'],
    ['nhiều dòng OK', 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef'],
    ['nhiều dòng không đổi', `${NO_CHANGES_LINE}\n${NO_CHANGES_LINE}`],
    ['mâu thuẫn cả hai', `${NO_CHANGES_LINE}\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef`],
    ['planHash đi kèm không đổi', `planHash: 0123456789abcdef\n${NO_CHANGES_LINE}`],
    ['planHash lệch', 'planHash: fedcba9876543210\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef'],
    ['Phiên bản gốc lệch', 'Phiên bản gốc: 17\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef'],
    ['dòng không đổi thiếu dấu chấm', 'Không có mục mới hoặc thay đổi cần phát hành'],
    ['dòng gần khớp OK đi kèm không đổi', `${NO_CHANGES_LINE}\nOK: chạy thử đạt. Bản giả`],
  ]) {
    assert.equal(parseThuOutput(bad).action, 'error', `phải từ chối: ${label}`);
  }
});

test('runTuPhatKhoBai: giả lập SSH cho không đổi, tự ghi, lỗi SSH, đầu ra lạ, dọn khóa tạm và không lộ secret', (t) => {
  const secretValue = '-----BEGIN OPENSSH PRIVATE KEY-----\nSECRET_TEST_KEY_VALUE\n-----END OPENSSH PRIVATE KEY-----';

  // Kiểm bộ tùy chọn SSH dùng lại giống đường bấm tay.
  const argsCheck = buildSshArgs('/tmp/k', 'deploy/azure/known_hosts');
  for (const expected of [
    'StrictHostKeyChecking=yes',
    'UserKnownHostsFile=deploy/azure/known_hosts',
    'GlobalKnownHostsFile=/dev/null',
    'HostKeyAlias=becutit-thu',
    'IdentitiesOnly=yes',
    'BatchMode=yes',
    'ProxyCommand=cloudflared access ssh --hostname %h',
    'ServerAliveInterval=15',
    'becutit-deploy@ssh.becutit.me',
  ]) {
    assert.ok(argsCheck.includes(expected), `thiếu cờ SSH: ${expected}`);
  }

  // 1) Không có thay đổi -> chỉ gửi kho-bai thu, xanh và dừng, không gửi ghi.
  const noopFx = createCiEnvFixture(t);
  const noopCalls = [];
  const noopLogs = [];
  const noopRes = runTuPhatKhoBai(
    {
      RUNNER_TEMP: noopFx.dir,
      GITHUB_OUTPUT: noopFx.outputFile,
      GITHUB_STEP_SUMMARY: noopFx.summaryFile,
      MAY_CHU_THU_SSH_KEY: secretValue,
    },
    {
      knownHostsPath: noopFx.knownHosts,
      installSignalHandlers: false,
      log: (line) => noopLogs.push(line),
      errLog: (line) => noopLogs.push(line),
      runSsh: (args, input, childEnv) => {
        assert.equal(childEnv.MAY_CHU_THU_SSH_KEY, undefined);
        noopCalls.push({ args, input });
        return {
          status: 0,
          signal: null,
          stdout: `Phiên bản gốc: 18\n${NO_CHANGES_LINE}\n\`\`\`backtick-test\`\`\`\n`,
          stderr: '',
          error: null,
        };
      },
    },
  );
  assert.equal(noopRes.code, 0);
  assert.equal(noopRes.action, 'noop');
  assert.deepEqual(noopCalls.map((c) => c.input), ['kho-bai thu\n']);
  assert.equal(noopFx.readOutput(), 'da_ghi=false\n');
  assert.ok(noopFx.readSummary().includes('````text'), 'phải nâng độ dài fence khi output có 3 backtick');
  assert.ok(!noopLogs.join('\n').includes('SECRET_TEST_KEY_VALUE'));
  assert.ok(!noopFx.readSummary().includes('SECRET_TEST_KEY_VALUE'));
  assert.deepEqual(
    readdirSync(noopFx.dir).filter((name) => name.startsWith('phat-kho-bai-')),
    [],
    'phải xóa thư mục khóa tạm sau khi chạy xong',
  );

  // 2) Đúng một dòng sẵn sàng -> gửi đúng kho-bai ghi <base> <hash16> và xuất base_version.
  const writeFx = createCiEnvFixture(t);
  const writeCalls = [];
  const writeRes = runTuPhatKhoBai(
    {
      RUNNER_TEMP: writeFx.dir,
      GITHUB_OUTPUT: writeFx.outputFile,
      GITHUB_STEP_SUMMARY: writeFx.summaryFile,
      MAY_CHU_THU_SSH_KEY: secretValue,
    },
    {
      knownHostsPath: writeFx.knownHosts,
      installSignalHandlers: false,
      log: () => {},
      errLog: () => {},
      runSsh: (_args, input, childEnv) => {
        assert.equal(childEnv.MAY_CHU_THU_SSH_KEY, undefined);
        writeCalls.push(input);
        if (writeCalls.length === 1) {
          return {
            status: 0,
            signal: null,
            stdout: 'Phiên bản gốc: 18\nplanHash: 0123456789abcdef\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\n',
            stderr: '',
            error: null,
          };
        }
        return { status: 0, signal: null, stdout: 'OK: đã phát hành kho bài bản 19.\n', stderr: '', error: null };
      },
    },
  );
  assert.equal(writeRes.code, 0);
  assert.equal(writeRes.action, 'write');
  assert.deepEqual(writeCalls, ['kho-bai thu\n', 'kho-bai ghi 18 0123456789abcdef\n']);
  assert.equal(writeFx.readOutput(), 'da_ghi=true\nbase_version=18\n');
  assert.deepEqual(readdirSync(writeFx.dir).filter((name) => name.startsWith('phat-kho-bai-')), []);

  // 3) Bước thu lỗi SSH / nhiều dòng OK -> đỏ và tuyệt đối không gửi ghi.
  for (const [label, thuRes] of [
    ['ssh thoát 255', { status: 255, signal: null, stdout: '', stderr: 'conn failed', error: null }],
    ['lỗi spawn', { status: null, signal: null, stdout: '', stderr: '', error: Object.assign(new Error('ENOENT'), { code: 'ENOENT' }) }],
    [
      'nhiều dòng OK',
      {
        status: 0,
        signal: null,
        stdout: 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\nOK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\n',
        stderr: '',
        error: null,
      },
    ],
    ['stdout không nhận ra', { status: 0, signal: null, stdout: 'xin chào\n', stderr: '', error: null }],
  ]) {
    const fx = createCiEnvFixture(t);
    const calls = [];
    const res = runTuPhatKhoBai(
      {
        RUNNER_TEMP: fx.dir,
        GITHUB_OUTPUT: fx.outputFile,
        GITHUB_STEP_SUMMARY: fx.summaryFile,
        MAY_CHU_THU_SSH_KEY: secretValue,
      },
      {
        knownHostsPath: fx.knownHosts,
        installSignalHandlers: false,
        log: () => {},
        errLog: () => {},
        runSsh: (_args, input) => {
          calls.push(input);
          return thuRes;
        },
      },
    );
    assert.equal(res.code, 1, label);
    assert.deepEqual(calls, ['kho-bai thu\n'], `không được gửi ghi khi ${label}`);
    assert.equal(fx.readOutput(), 'da_ghi=false\n', label);
    assert.deepEqual(readdirSync(fx.dir).filter((name) => name.startsWith('phat-kho-bai-')), [], label);
  }

  // 4) Bước ghi thất bại (ví dụ mã 3 -> cap-nhat-tu-github.sh thoát 1) -> đỏ, da_ghi=false, giữ cảnh báo.
  const ghiFailFx = createCiEnvFixture(t);
  const ghiFailCalls = [];
  const ghiFailRes = runTuPhatKhoBai(
    {
      RUNNER_TEMP: ghiFailFx.dir,
      GITHUB_OUTPUT: ghiFailFx.outputFile,
      GITHUB_STEP_SUMMARY: ghiFailFx.summaryFile,
      MAY_CHU_THU_SSH_KEY: secretValue,
    },
    {
      knownHostsPath: ghiFailFx.knownHosts,
      installSignalHandlers: false,
      log: () => {},
      errLog: () => {},
      runSsh: (_args, input) => {
        ghiFailCalls.push(input);
        if (ghiFailCalls.length === 1) {
          return {
            status: 0,
            signal: null,
            stdout: 'OK: chạy thử đạt. Sẵn sàng phát hành bản 19 với: ghi 18 0123456789abcdef\n',
            stderr: '',
            error: null,
          };
        }
        return {
          status: 1,
          signal: null,
          stdout: '',
          stderr: '!! CẢNH BÁO: Nội dung ĐÃ được ghi vào DB (mã 3).\n',
          error: null,
        };
      },
    },
  );
  assert.equal(ghiFailRes.code, 1);
  assert.deepEqual(ghiFailCalls, ['kho-bai thu\n', 'kho-bai ghi 18 0123456789abcdef\n']);
  assert.equal(ghiFailFx.readOutput(), 'da_ghi=false\n');
  assert.ok(ghiFailFx.readSummary().includes('mã 3'));

  // 5) Thiếu khóa SSH hoặc thiếu known_hosts -> dừng sớm không gọi SSH.
  const noKeyFx = createCiEnvFixture(t);
  let calledNoKey = false;
  const noKeyRes = runTuPhatKhoBai(
    { RUNNER_TEMP: noKeyFx.dir, GITHUB_OUTPUT: noKeyFx.outputFile, MAY_CHU_THU_SSH_KEY: '   ' },
    { knownHostsPath: noKeyFx.knownHosts, installSignalHandlers: false, errLog: () => {}, runSsh: () => { calledNoKey = true; } },
  );
  assert.equal(noKeyRes.code, 1);
  assert.equal(calledNoKey, false);

  const noHostsFx = createCiEnvFixture(t);
  let calledNoHosts = false;
  const noHostsRes = runTuPhatKhoBai(
    { RUNNER_TEMP: noHostsFx.dir, GITHUB_OUTPUT: noHostsFx.outputFile, MAY_CHU_THU_SSH_KEY: secretValue },
    { knownHostsPath: join(noHostsFx.dir, 'khong-co'), installSignalHandlers: false, errLog: () => {}, runSsh: () => { calledNoHosts = true; } },
  );
  assert.equal(noHostsRes.code, 1);
  assert.equal(calledNoHosts, false);
});

test('tu-phat-kho-bai.mjs và xet-tu-phat-kho-bai.mjs: lỗi bất ngờ khi chạy tiến trình con phải thoát mã khác 0', (t) => {
  const tuScript = join(repoRoot, 'deploy/azure/tu-phat-kho-bai.mjs');
  const xetScript = join(repoRoot, 'deploy/azure/xet-tu-phat-kho-bai.mjs');
  const safeBaseEnv = process.platform === 'win32' && process.env.SystemRoot
    ? { PATH: '', SystemRoot: process.env.SystemRoot }
    : { PATH: '' };

  // 1) tu-phat-kho-bai.mjs: RUNNER_TEMP không tồn tại, khóa giả, cwd có deploy/azure/known_hosts
  // -> qua kiểm khóa và known_hosts, sau đó mkdtempSync ném ENOENT thật; không mạng, không gọi ssh.
  const tuFx = createCiEnvFixture(t);
  const tuHostsDir = join(tuFx.dir, 'deploy', 'azure');
  mkdirSync(tuHostsDir, { recursive: true });
  writeFileSync(join(tuHostsDir, 'known_hosts'), 'becutit-thu ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIStub\n');
  const missingTemp = join(tuFx.dir, 'khong-ton-tai', 'runner-temp');
  const tuRes = spawnSync(process.execPath, [tuScript], {
    cwd: tuFx.dir,
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...safeBaseEnv,
      RUNNER_TEMP: missingTemp,
      GITHUB_OUTPUT: tuFx.outputFile,
      GITHUB_STEP_SUMMARY: tuFx.summaryFile,
      MAY_CHU_THU_SSH_KEY: 'fake-key-for-subprocess-error-test',
    },
  });
  assert.equal(tuRes.error, undefined);
  assert.equal(tuRes.signal, null);
  assert.notEqual(tuRes.status, 0, `phải thoát mã khác 0 khi mkdtempSync ném lỗi (stdout=${tuRes.stdout}, stderr=${tuRes.stderr})`);
  assert.match(tuRes.stderr, /ENOENT/);
  assert.equal(tuFx.readOutput(), '');

  // 2) xet-tu-phat-kho-bai.mjs: GITHUB_OUTPUT nằm trong thư mục không tồn tại, HEAD_REPO khác repo
  // -> bỏ qua gọi gh (không mạng), sau đó appendFileSync ném ENOENT thật.
  const xetFx = createCiEnvFixture(t);
  const missingOutput = join(xetFx.dir, 'khong-ton-tai', 'github_output');
  const xetRes = spawnSync(process.execPath, [xetScript], {
    cwd: xetFx.dir,
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...safeBaseEnv,
      GITHUB_OUTPUT: missingOutput,
      GITHUB_REPOSITORY: 'owner/CuTit',
      RUN_ID: '12345',
      RUN_ATTEMPT: '1',
      GH_TOKEN: 'ghs_stub_token',
      HEAD_REPO: 'fork/CuTit',
      HEAD_BRANCH: 'main',
      RUN_CONCLUSION: 'success',
    },
  });
  assert.equal(xetRes.error, undefined);
  assert.equal(xetRes.signal, null);
  assert.notEqual(xetRes.status, 0, `phải thoát mã khác 0 khi appendFileSync ném lỗi (stdout=${xetRes.stdout}, stderr=${xetRes.stderr})`);
  assert.match(xetRes.stderr, /ENOENT/);
});
