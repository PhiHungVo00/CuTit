import { makeApp, guest } from './helpers.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { previewRelease, publish } from '../dist/services/content/publish.js';
import { bearer, enrollFully, grant, makeAdminApp, registerUser } from './admin-helpers.mjs';

const blobDirOf = (root) => join(root, 'blobs');
const putBlob = (blobDir, rel, content) => {
  const file = join(blobDir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

async function world(env = {}) {
  const root = mkdtempSync(join(tmpdir(), 'review-hardening-'));
  const blobDir = blobDirOf(root);
  const audioDir = join(root, 'audio');
  const mediaDir = join(root, 'media');
  const ctx = await makeAdminApp({ BLOB_DIR: blobDir, TTS_AUDIO_DIR: audioDir, MEDIA_DIR: mediaDir, ...env });
  await seedFromBundled(await ctx.db());
  const staff = async (name, role) => {
    await registerUser(ctx, name);
    await grant(ctx, name, role);
    return bearer((await enrollFully(ctx, name)).accessToken);
  };
  const call = (headers, method, path, payload) => ctx.app.inject({
    headers, method, url: '/admin/v1/content' + path, payload,
  });
  const detail = async (headers, id) => (await call(headers, 'GET', `/items/${id}`)).json();
  const hashOf = async (headers, id) => (await detail(headers, id)).current.hash;
  return { root, blobDir, audioDir, mediaDir, ctx, staff, call, detail, hashOf };
}

test('01: sửa/gửi/duyệt/từ chối phải gửi đúng mã băm và số bản; lệch 409 stale kèm bản hiện tại; sửa bản chờ duyệt về nháp', async () => {
  const w = await world();
  try {
    const editor = await w.staff('bien.tap', 'editor');
    const reviewer = await w.staff('duyet.1', 'reviewer');
    const other = await w.staff('duyet.2', 'reviewer');
    const created = await w.call(editor, 'POST', '/items', { kind: 'word', doc: { vi: 'quả táo', en: 'apple' } });
    assert.equal(created.statusCode, 200, created.body);
    const first = created.json().current;
    const id = first.id;

    // Thiếu baseHash => 400; sai băm => 409 stale kèm trạng thái hiện tại, không đổi dữ liệu.
    assert.equal((await w.call(editor, 'PUT', `/items/${id}`, { doc: { vi: 'một', en: 'one' }, baseRev: 1 })).statusCode, 400);
    const wrong = await w.call(editor, 'PUT', `/items/${id}`, { doc: { vi: 'một', en: 'one' }, baseRev: 1, baseHash: '0'.repeat(64) });
    assert.equal(wrong.statusCode, 409, wrong.body);
    assert.equal(wrong.json().error, 'stale');
    assert.equal(wrong.json().currentRev, 1);
    assert.equal(wrong.json().currentHash, first.hash);

    // Sửa đúng băm tại chỗ (bản nháp rev 1), băm đổi; dùng lại băm cũ => 409 stale dù cùng rev.
    const edited = await w.call(editor, 'PUT', `/items/${id}`, { doc: { vi: 'một', en: 'one' }, baseRev: 1, baseHash: first.hash });
    assert.equal(edited.statusCode, 200, edited.body);
    const stillDraft = edited.json().current;
    assert.equal(stillDraft.rev, 1);
    assert.notEqual(stillDraft.hash, first.hash);
    const oldHash = await w.call(editor, 'PUT', `/items/${id}`, { doc: { vi: 'hai', en: 'two' }, baseRev: 1, baseHash: first.hash });
    assert.equal(oldHash.statusCode, 409, oldHash.body);
    assert.equal(oldHash.json().error, 'stale');
    assert.equal(oldHash.json().currentHash, stillDraft.hash);

    // Gửi duyệt bằng băm cũ => 409 stale; đúng băm => in_review.
    const submitOld = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: first.hash });
    assert.equal(submitOld.statusCode, 409, submitOld.body);
    assert.equal(submitOld.json().error, 'stale');
    const submitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: stillDraft.hash });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const inReview = submitted.json().current;
    assert.equal(inReview.status, 'in_review');

    // Người soạn sửa tiếp bản in_review => về nháp, không duyệt nhầm nội dung vừa đổi.
    const editInReview = await w.call(editor, 'PUT', `/items/${id}`, { doc: { vi: 'ba', en: 'three' }, baseRev: 1, baseHash: inReview.hash });
    assert.equal(editInReview.statusCode, 200, editInReview.body);
    assert.equal(editInReview.json().current.status, 'draft');
    assert.equal(editInReview.json().current.doc.vi, 'ba');

    const resubmitted = await w.call(editor, 'POST', `/items/${id}/submit`, { baseHash: editInReview.json().current.hash });
    assert.equal(resubmitted.statusCode, 200, resubmitted.body);
    const reviewHash = resubmitted.json().current.hash;

    // Duyệt bằng băm trước khi gửi => 409 stale; bản vẫn in_review.
    const approveStale = await w.call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: inReview.hash });
    assert.equal(approveStale.statusCode, 409, approveStale.body);
    assert.equal(approveStale.json().error, 'stale');
    assert.equal(approveStale.json().currentHash, reviewHash);
    assert.equal((await w.detail(reviewer, id)).current.status, 'in_review');

    // Từ chối bằng băm cũ => 409 stale; đúng băm và lý do => rejected.
    const rejectStale = await w.call(reviewer, 'POST', `/items/${id}/reject`, { baseHash: inReview.hash, reason: 'sai' });
    assert.equal(rejectStale.statusCode, 409, rejectStale.body);
    const rejected = await w.call(other, 'POST', `/items/${id}/reject`, { baseHash: reviewHash, reason: 'thiếu dấu' });
    assert.equal(rejected.statusCode, 200, rejected.body);
    assert.equal(rejected.json().current.status, 'rejected');

    // Duyệt/từ chối lại bằng băm đã dùng => 409 bad_state.
    const again = await w.call(reviewer, 'POST', `/items/${id}/approve`, { baseHash: reviewHash });
    assert.equal(again.statusCode, 409, again.body);
    assert.equal(again.json().error, 'bad_state');
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});

test('02: tải được chính URL do TTS trả về', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'review-tts-'));
  const wav = Buffer.from('RIFF0000WAVEfmt data');
  const tts = {
    name: 'fake', model: 'fake', voice: 'Kore', promptVersion: 'v1',
    async synthesize() { return { wav }; },
  };
  const app = await makeApp({ TTS_AUDIO_DIR: dir }, { tts });
  try {
    const { headers } = await guest(app);
    const res = await app.inject({ method: 'POST', url: '/v1/speech/synthesize', headers,
      payload: { text: 'Câu mới', dialect: 'north' } });
    assert.equal(res.statusCode, 200, res.body);
    const audio = await app.inject({ url: new URL(res.json().audioUrl).pathname });
    assert.equal(audio.statusCode, 200, audio.body);
    assert.deepEqual(audio.rawPayload, wav);
  } finally {
    await app.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('02: gói cũ vẫn tải được tranh và WAV dù bản mới đã thay cả hai', async () => {
  const w = await world();
  try {
    const db = await w.ctx.db();
    const key = 'a'.repeat(64);
    const file = key + '.webp';
    const blobKey = 'content/audio/' + key + '.wav';
    putBlob(w.blobDir, blobKey, 'old audio');
    putBlob(w.blobDir, 'content/media/' + file, 'old image');
    await db.insert(schema.contentAudio).values({
      text: 'cũ', dialect: 'north', status: 'rejected', origin: 'upload', sha256: key, blobKey,
    });
    await db.insert(schema.contentReleases).values([
      { version: 101, manifest: {}, snapshot: { media: [{ file }] }, audioMap: { 'u0a-north': { cũ: key } } },
      { version: 102, manifest: {}, snapshot: { media: [] }, audioMap: {} },
    ]);
    assert.equal((await w.ctx.app.inject({ url: '/media/' + file + '?v=101' })).statusCode, 200);
    assert.equal((await w.ctx.app.inject({ url: '/audio/' + key + '.wav?v=101' })).statusCode, 200);
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});

test('02: chặn nội dung chưa duyệt, cho phép gói mang sẵn và xem trước qua quản trị', async () => {
  const w = await world();
  try {
    const editor = await w.staff('bien.tap', 'editor');
    const reviewer = await w.staff('duyet.1', 'reviewer');
    const support = await w.staff('ho.tro', 'support');
    const unlistedKey = '1'.repeat(64);
    const listedKey = '2'.repeat(64);
    const unlistedFile = `${'3'.repeat(64)}.svg`;
    const listedFile = `${'4'.repeat(64)}.svg`;
    const wav = Buffer.from('RIFF0000WAVEfmt data');

    // WAV chưa có dòng quản trị tải được, tranh chưa phát hành vẫn bị chặn.
    putBlob(w.blobDir, `content/audio/${unlistedKey}.wav`, wav);
    mkdirSync(w.audioDir, { recursive: true });
    writeFileSync(join(w.audioDir, `${unlistedKey}.wav`), wav);
    putBlob(w.blobDir, `content/media/${unlistedFile}`, '<svg/>');
    mkdirSync(w.mediaDir, { recursive: true });
    writeFileSync(join(w.mediaDir, unlistedFile), '<svg/>');
    const db = await w.ctx.db();
    const getAudio = () => w.ctx.app.inject({ url: `/audio/${unlistedKey}.wav` });
    assert.equal((await getAudio()).statusCode, 200);
    const row = (sha256, status) => ({
      text: 'thử', dialect: 'north', origin: 'upload', sha256, status, blobKey: `content/audio/${sha256}.wav`,
    });
    for (const status of ['draft', 'in_review', 'rejected']) {
      await db.insert(schema.contentAudio).values(row(unlistedKey, status));
      assert.equal((await getAudio()).statusCode, 404, status);
    }
    await db.insert(schema.contentAudio).values(row(listedKey, 'draft'));
    assert.equal((await w.ctx.app.inject({ url: `/media/${unlistedFile}` })).statusCode, 404);

    // Gói mang sẵn trên đĩa xác định tệp được phép tải công khai.
    putBlob(w.blobDir, `content/media/${listedFile}`, '<svg>listed</svg>');
    mkdirSync(join(w.mediaDir, 'packs'), { recursive: true });
    writeFileSync(join(w.mediaDir, 'packs', 'u0a.json'), JSON.stringify({ items: { m1: listedFile } }));
    writeFileSync(join(w.audioDir, `${listedKey}.wav`), wav);
    mkdirSync(join(w.audioDir, 'packs'), { recursive: true });
    writeFileSync(join(w.audioDir, 'packs', 'u0a-north.json'), JSON.stringify({
      version: 1, pack: 'u0a', dialect: 'north', model: 'test', voice: 'test', items: { 'xin chào': listedKey },
    }));
    const media = await w.ctx.app.inject({ url: `/media/${listedFile}` });
    assert.equal(media.statusCode, 200, media.body);
    const audio = await w.ctx.app.inject({ url: `/audio/${listedKey}.wav` });
    assert.equal(audio.statusCode, 200, audio.body);

    // Xem trước qua quản trị: cần phiên, quyền soạn, không cache; tệp không có thật => 404.
    assert.equal((await w.ctx.app.inject({ url: `/admin/v1/content/media/${unlistedFile}` })).statusCode, 401);
    assert.equal((await w.call(support, 'GET', `/media/${unlistedFile}`)).statusCode, 403);
    const previewMedia = await w.call(editor, 'GET', `/media/${unlistedFile}`);
    assert.equal(previewMedia.statusCode, 200, previewMedia.body);
    assert.equal(previewMedia.headers['cache-control'], 'no-store');
    assert.deepEqual(previewMedia.rawPayload, Buffer.from('<svg/>'));
    assert.equal((await w.call(editor, 'GET', `/media/${'f'.repeat(64)}.svg`)).statusCode, 404);
    assert.equal((await w.ctx.app.inject({ url: `/admin/v1/content/audio/${unlistedKey}.wav` })).statusCode, 401);
    assert.equal((await w.call(support, 'GET', `/audio/${unlistedKey}.wav`)).statusCode, 403);
    const previewAudio = await w.call(editor, 'GET', `/audio/${unlistedKey}.wav`);
    assert.equal(previewAudio.statusCode, 200, previewAudio.body);
    assert.equal(previewAudio.headers['cache-control'], 'no-store');
    assert.deepEqual(previewAudio.rawPayload, wav);
    assert.equal((await w.call(editor, 'GET', `/audio/${'f'.repeat(64)}.wav`)).statusCode, 404);

    // Phát hành: tệp lạ ngoài bản phát hành vẫn 404; tệp trong gói mang sẵn vẫn 200.
    const published = await w.call(reviewer, 'POST', '/release');
    assert.equal(published.statusCode, 200, published.body);
    assert.equal((await w.ctx.app.inject({ url: `/audio/${unlistedKey}.wav` })).statusCode, 404);
    assert.equal((await w.ctx.app.inject({ url: `/media/${unlistedFile}` })).statusCode, 404);
    assert.equal((await w.ctx.app.inject({ url: `/media/${listedFile}` })).statusCode, 200);
    assert.equal((await w.ctx.app.inject({ url: `/audio/${listedKey}.wav` })).statusCode, 200);
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});

test('02: thư mục packs là liên kết trỏ ra ngoài thì không được coi là tài nguyên mang sẵn', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'review-symlink-'));
  const outside = join(root, 'outside');
  mkdirSync(outside, { recursive: true });
  const file = `${'5'.repeat(64)}.svg`;
  writeFileSync(join(outside, file), '<svg>outside</svg>');
  writeFileSync(join(outside, 'u0a.json'), JSON.stringify({ items: { m1: file } }));
  const mediaDir = join(root, 'media');
  mkdirSync(mediaDir, { recursive: true });
  try {
    await symlink(outside, join(mediaDir, 'packs'), 'junction');
  } catch (err) {
    if (['EPERM', 'EACCES', 'EINVAL', 'ENOTSUP'].includes(err?.code)) {
      t.diagnostic('môi trường không tạo được liên kết thư mục; bỏ qua');
      rmSync(root, { recursive: true, force: true });
      return;
    }
    throw err;
  }
  const ctx = await makeAdminApp({ BLOB_DIR: join(root, 'blobs'), MEDIA_DIR: mediaDir });
  try {
    const res = await ctx.app.inject({ url: `/media/${file}` });
    assert.equal(res.statusCode, 404, res.body);
  } finally {
    await ctx.close();
    rmSync(root, { recursive: true, force: true });
    setContentSource(BUNDLED);
  }
});

test('03: lưu tranh kiểm tệp có thật; đổi tệp tranh đã duyệt tạo nháp; phát hành báo thiếu tệp kể cả bản lấy lại từ trước', async () => {
  const w = await world();
  try {
    const editor = await w.staff('bien.tap', 'editor');
    const reviewer = await w.staff('duyet.1', 'reviewer');
    const f1 = `${'a'.repeat(64)}.svg`;
    const f2 = `${'b'.repeat(64)}.svg`;
    const missing = `${'c'.repeat(64)}.svg`;
    const doc = (file) => ({ kind: 'image', source: 'other', altVi: 'Tranh thử', altEn: 'Test art', file });

    // Tệp không có thật trong kho/đĩa/gói => 422 missing_file.
    const bad = await w.call(editor, 'POST', '/items', { kind: 'media', doc: doc(missing) });
    assert.equal(bad.statusCode, 422, bad.body);
    assert.equal(bad.json().error, 'missing_file');
    assert.equal(bad.json().file, missing);

    putBlob(w.blobDir, `content/media/${f1}`, '<svg>1</svg>');
    putBlob(w.blobDir, `content/media/${f2}`, '<svg>2</svg>');
    const created = await w.call(editor, 'POST', '/items', { kind: 'media', doc: doc(f1) });
    assert.equal(created.statusCode, 200, created.body);
    const mediaId = created.json().current.id;
    assert.equal(created.json().current.status, 'approved');

    // Sửa lời mô tả, giữ nguyên tệp => tranh vẫn tự duyệt (không đổi tệp).
    const sameFile = await w.call(editor, 'PUT', `/items/${mediaId}`, {
      doc: { ...doc(f1), altVi: 'Tranh mới' }, baseRev: 1, baseHash: created.json().current.hash,
    });
    assert.equal(sameFile.statusCode, 200, sameFile.body);
    assert.equal(sameFile.json().current.status, 'approved');
    assert.equal(sameFile.json().current.rev, 2);

    // Đổi tệp tranh đã duyệt => bản nháp mới, bản duyệt cũ còn nguyên.
    const changed = await w.call(editor, 'PUT', `/items/${mediaId}`, {
      doc: doc(f2), baseRev: 2, baseHash: sameFile.json().current.hash,
    });
    assert.equal(changed.statusCode, 200, changed.body);
    assert.equal(changed.json().current.status, 'draft');
    assert.equal(changed.json().current.rev, 3);
    assert.equal(changed.json().current.doc.file, f2);
    assert.equal(changed.json().current.doc.reviewed, false);
    assert.equal(changed.json().approved.rev, 2);
    assert.equal(changed.json().approved.doc.file, f1);

    // Đổi sang tệp không có thật => 422, không thêm bản.
    const badChange = await w.call(editor, 'PUT', `/items/${mediaId}`, {
      doc: doc(missing), baseRev: 3, baseHash: changed.json().current.hash,
    });
    assert.equal(badChange.statusCode, 422, badChange.body);
    assert.equal(badChange.json().error, 'missing_file');
    assert.equal((await w.detail(editor, mediaId)).revisions.length, 3);

    // Gửi duyệt rồi duyệt: bản mới thành approved với tệp mới.
    const submitted = await w.call(editor, 'POST', `/items/${mediaId}/submit`, { baseHash: changed.json().current.hash });
    assert.equal(submitted.statusCode, 200, submitted.body);
    const approved = await w.call(reviewer, 'POST', `/items/${mediaId}/approve`, { baseHash: submitted.json().current.hash });
    assert.equal(approved.statusCode, 200, approved.body);
    assert.equal(approved.json().current.status, 'approved');
    assert.equal(approved.json().current.doc.file, f2);
    assert.equal(approved.json().current.doc.reviewed, true);

    const published = await w.call(reviewer, 'POST', '/release');
    assert.equal(published.statusCode, 200, published.body);
    assert.equal((await w.ctx.app.inject({ url: `/media/${f2}` })).statusCode, 200);
    assert.equal((await w.ctx.app.inject({ url: `/media/${f1}` })).statusCode, 404);

    // Phát hành lại sau khi bản đã duyệt trỏ tới tệp không có thật => chặn missing_file.
    const db = await w.ctx.db();
    const [row] = await db.select().from(schema.contentEntries)
      .where(and(eq(schema.contentEntries.id, mediaId), eq(schema.contentEntries.status, 'approved')));
    await db.update(schema.contentEntries).set({ doc: { ...row.doc, file: missing } })
      .where(and(eq(schema.contentEntries.id, mediaId), eq(schema.contentEntries.rev, row.rev)));
    const preview = await w.call(reviewer, 'GET', '/release/preview');
    assert.equal(preview.statusCode, 200, preview.body);
    const previewErr = preview.json().errors.find((e) => e.reason === 'missing_file' && e.itemId === mediaId);
    assert.ok(previewErr, JSON.stringify(preview.json().errors));
    assert.equal(previewErr.to, 'file');
    const blocked = await w.call(reviewer, 'POST', '/release');
    assert.equal(blocked.statusCode, 422, blocked.body);
    assert.ok(blocked.json().errors.some((e) => e.reason === 'missing_file' && e.itemId === mediaId));
  } finally {
    await w.ctx.close();
    rmSync(w.root, { recursive: true, force: true });
  }
});

test('03: gói phát hành kiểm cả tranh lấy lại từ bản trước nếu tệp đã mất', async () => {
  const s = await world();
  try {
    const db = await s.ctx.db();
    const f1 = `${'e'.repeat(64)}.svg`;
    putBlob(s.blobDir, `content/media/${f1}`, '<svg>old</svg>');
    const media = {
      id: 'm99001', kind: 'image', source: 'other', altVi: 'Tranh cũ', altEn: 'Old art', file: f1, reviewed: true,
    };
    const unit = BUNDLED.course.units.find((u) => u.id === 'u1');
    const wordId = unit.lessons.flatMap((l) => l.exercises).find((e) => e.type === 'meaning').word;
    const word = BUNDLED.words.find((w) => w.id === wordId);
    await db.insert(schema.contentEntries).values({
      id: media.id, kind: 'media', rev: 1, status: 'approved', origin: 'manual', doc: media,
      editedAt: new Date(), reviewedAt: new Date(),
    });
    await db.update(schema.contentEntries).set({ doc: { ...word, image: media.id } })
      .where(and(eq(schema.contentEntries.id, word.id), eq(schema.contentEntries.status, 'approved')));

    // Import FsBlobStore-like blob wrapper over the same dir for service calls.
    const { FsBlobStore } = await import('../dist/services/blob/fsBlobStore.js');
    const blob = new FsBlobStore(s.blobDir);
    const first = await publish(db, blob, { actorUserId: null, now: new Date() });
    assert.equal(first.ok, true, JSON.stringify(first));

    // Xóa tệp và ngường dùng tranh; bản phát hành mới lấy lại mục cũ từ snapshot trước => vẫn phải kiểm tệp.
    rmSync(join(s.blobDir, 'content/media', f1));
    await db.update(schema.contentEntries).set({ deprecated: true })
      .where(and(eq(schema.contentEntries.id, media.id), eq(schema.contentEntries.status, 'approved')));
    const preview = await previewRelease(db, { blob });
    assert.ok(preview.errors.some((e) => e.reason === 'missing_file' && e.itemId === media.id), JSON.stringify(preview.errors));
    const second = await publish(db, blob, { actorUserId: null, now: new Date() });
    assert.equal(second.ok, false);
    assert.ok(second.errors.some((e) => e.reason === 'missing_file' && e.itemId === media.id), JSON.stringify(second.errors));
  } finally {
    await s.ctx.close();
    rmSync(s.root, { recursive: true, force: true });
    setContentSource(BUNDLED);
  }
});
