import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, setContentSource, speakableTexts } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { releasedAudioPack } from '../dist/services/content/audioPacks.js';
import { publicMediaAllowed } from '../dist/services/content/publicAssets.js';
import { publish, releasedMediaPack } from '../dist/services/content/publish.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { testDbProvider } from './helpers.mjs';

const { contentAudio, contentEntries, contentReleases } = schema;
const NOW = new Date('2026-12-27T00:00:00Z');
const REPEAT_COUNT = 20;
const CONCURRENT_COUNT = 20;
const randSha = () => randomBytes(32).toString('hex');

afterEach(() => setContentSource(BUNDLED));

async function setup() {
  const provider = testDbProvider();
  const db = await provider.get();
  const dir = mkdtempSync(join(tmpdir(), 'content-pack-cache-'));
  const blobDir = join(dir, 'blob');
  const mediaDir = join(dir, 'media');
  mkdirSync(join(mediaDir, 'packs'), { recursive: true });
  const blob = new FsBlobStore(blobDir);
  return {
    provider,
    db,
    blob,
    mediaDir,
    close: async () => {
      await provider.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

function findBundledMediaTarget() {
  const mediaById = new Map(BUNDLED.media.map((m) => [m.id, m]));
  const wordImage = new Map(BUNDLED.words.map((w) => [w.id, w.image]));
  const syllableImage = new Map(BUNDLED.syllables.map((s) => [s.id, s.image]));
  for (const unit of BUNDLED.course.units) {
    const refs = [...unit.lessons.flatMap((l) => l.exercises), ...(unit.testOut ?? [])];
    for (const ref of refs) {
      let mediaId;
      if (ref.type === 'meaning' || ref.type === 'listen') mediaId = wordImage.get(ref.word);
      else if (ref.type === 'assemble') mediaId = syllableImage.get(ref.syllable);
      else if (ref.type === 'teach' || ref.type === 'pickImage' || ref.type === 'listenPick') {
        mediaId = ref.target.kind === 'word'
          ? wordImage.get(ref.target.id)
          : ref.target.kind === 'syllable'
            ? syllableImage.get(ref.target.id)
            : undefined;
      }
      const mediaEntry = mediaId ? mediaById.get(mediaId) : undefined;
      if (mediaEntry?.file) return { unitId: unit.id, mediaEntry };
    }
  }
  throw new Error('Không tìm thấy tranh gắn với unit nào trong BUNDLED');
}

function audioRow(text, sha256, status = 'approved') {
  return {
    sha256,
    blobKey: `content/audio/${sha256}.wav`,
    text,
    dialect: 'north',
    status,
    origin: 'seed'
  };
}

/**
 * Đếm truy vấn `content_releases` qua `db.select` mà không khóa chặt cách cài đặt cache
 * (cho phép truy vấn số phiên bản rẻ ở mỗi request, và nạp cột `snapshot`/`audio_map` chung hoặc tách riêng).
 */
function watchDb(db) {
  const counts = {
    releaseQueries: 0,
    releaseAssetQueries: 0,
    releaseAssetRows: 0,
    snapshotQueries: 0,
    snapshotRows: 0,
    audioMapQueries: 0,
    audioMapRows: 0
  };
  const reset = () => {
    counts.releaseQueries = 0;
    counts.releaseAssetQueries = 0;
    counts.releaseAssetRows = 0;
    counts.snapshotQueries = 0;
    counts.snapshotRows = 0;
    counts.audioMapQueries = 0;
    counts.audioMapRows = 0;
  };

  const origSelect = db.select.bind(db);
  const wrapQuery = (target) => {
    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop === 'then') {
          let sqlText = '';
          try {
            if (typeof obj.toSQL === 'function') sqlText = String(obj.toSQL().sql ?? '');
          } catch {
            /* Bỏ qua nếu builder chưa sinh được SQL. */
          }
          const lower = sqlText.toLowerCase();
          const readsSnapshot = /\bsnapshot\b/.test(lower);
          const readsAudioMap = /\baudio_map\b/.test(lower);
          const readsAssetCols = readsSnapshot || readsAudioMap;
          return (onFulfilled, onRejected) => {
            counts.releaseQueries += 1;
            if (readsAssetCols) counts.releaseAssetQueries += 1;
            if (readsSnapshot) counts.snapshotQueries += 1;
            if (readsAudioMap) counts.audioMapQueries += 1;
            return obj.then(
              (rows) => {
                if (Array.isArray(rows)) {
                  if (readsAssetCols) counts.releaseAssetRows += rows.length;
                  if (readsSnapshot) counts.snapshotRows += rows.length;
                  if (readsAudioMap) counts.audioMapRows += rows.length;
                }
                return onFulfilled ? onFulfilled(rows) : rows;
              },
              onRejected
            );
          };
        }
        const value = Reflect.get(obj, prop, obj);
        if (typeof value !== 'function') return value;
        return (...args) => {
          const out = value.apply(obj, args);
          if (out === obj) return proxy;
          if (out && typeof out === 'object' && typeof out.then === 'function') return wrapQuery(out);
          return out;
        };
      }
    });
    return proxy;
  };

  db.select = (...args) => {
    const qb = origSelect(...args);
    const origFrom = qb.from.bind(qb);
    qb.from = (table, ...rest) => {
      const fromQb = origFrom(table, ...rest);
      return table === contentReleases ? wrapQuery(fromQb) : fromQb;
    };
    return qb;
  };

  return {
    counts,
    reset,
    restore: () => {
      db.select = origSelect;
    }
  };
}

/** Làm lỗi đúng 1 truy vấn `content_releases` đầu tiên để kiểm nhánh bỏ promise lỗi và thử lại. */
function failNextReleaseQuery(db, err) {
  let failed = false;
  const origSelect = db.select.bind(db);
  const wrapQuery = (target) => {
    const proxy = new Proxy(target, {
      get(obj, prop) {
        if (prop === 'then') {
          if (!failed) {
            failed = true;
            return (onFulfilled, onRejected) => Promise.reject(err).then(onFulfilled, onRejected);
          }
          return obj.then.bind(obj);
        }
        const value = Reflect.get(obj, prop, obj);
        if (typeof value !== 'function') return value;
        return (...args) => {
          const out = value.apply(obj, args);
          if (out === obj) return proxy;
          if (out && typeof out === 'object' && typeof out.then === 'function') return wrapQuery(out);
          return out;
        };
      }
    });
    return proxy;
  };

  db.select = (...args) => {
    const qb = origSelect(...args);
    const origFrom = qb.from.bind(qb);
    qb.from = (table, ...rest) => {
      const fromQb = origFrom(table, ...rest);
      return table === contentReleases ? wrapQuery(fromQb) : fromQb;
    };
    return qb;
  };

  return () => {
    db.select = origSelect;
  };
}

test('releasedAudioPack và releasedMediaPack: N request lặp chỉ nạp dữ liệu bản phát hành tối đa 1 lần', async () => {
  const s = await setup();
  const text = speakableTexts('u0a', 'north')[0];
  const v1AudioKey = randSha();
  const { unitId, mediaEntry } = findBundledMediaTarget();
  const dbWatch = watchDb(s.db);
  try {
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(contentAudio).values(audioRow(text, v1AudioKey));
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    dbWatch.reset();
    for (let i = 0; i < REPEAT_COUNT; i++) {
      const pack = await releasedAudioPack(s.db, 'u0a-north');
      assert.equal(pack?.items[text], v1AudioKey);
    }
    assert.ok(
      dbWatch.counts.releaseAssetQueries <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedAudioPack chỉ được nạp dữ liệu bản phát hành tối đa 1 lần (thực tế: ${dbWatch.counts.releaseAssetQueries})`
    );
    assert.ok(
      dbWatch.counts.audioMapRows <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedAudioPack chỉ được đọc dòng audio_map tối đa 1 lần (thực tế: ${dbWatch.counts.audioMapRows})`
    );

    dbWatch.reset();
    for (let i = 0; i < REPEAT_COUNT; i++) {
      const pack = await releasedMediaPack(s.db, unitId);
      assert.equal(pack?.items[mediaEntry.id], mediaEntry.file);
    }
    assert.ok(
      dbWatch.counts.releaseAssetQueries <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedMediaPack chỉ được nạp dữ liệu bản phát hành tối đa 1 lần (thực tế: ${dbWatch.counts.releaseAssetQueries})`
    );
    assert.ok(
      dbWatch.counts.snapshotRows <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedMediaPack chỉ được đọc dòng snapshot tối đa 1 lần (thực tế: ${dbWatch.counts.snapshotRows})`
    );

    dbWatch.reset();
    for (let i = 0; i < REPEAT_COUNT; i++) {
      const pack = await releasedAudioPack(s.db, 'u0a-north', 1);
      assert.equal(pack?.items[text], v1AudioKey);
    }
    assert.ok(
      dbWatch.counts.releaseAssetQueries <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedAudioPack(?v=1) chỉ được nạp dữ liệu tối đa 1 lần (thực tế: ${dbWatch.counts.releaseAssetQueries})`
    );
    assert.ok(
      dbWatch.counts.audioMapRows <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedAudioPack(?v=1) chỉ được đọc dòng audio_map tối đa 1 lần (thực tế: ${dbWatch.counts.audioMapRows})`
    );

    dbWatch.reset();
    for (let i = 0; i < REPEAT_COUNT; i++) {
      const pack = await releasedMediaPack(s.db, unitId, 1);
      assert.equal(pack?.items[mediaEntry.id], mediaEntry.file);
    }
    assert.ok(
      dbWatch.counts.releaseAssetQueries <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedMediaPack(?v=1) chỉ được nạp dữ liệu tối đa 1 lần (thực tế: ${dbWatch.counts.releaseAssetQueries})`
    );
    assert.ok(
      dbWatch.counts.snapshotRows <= 1,
      `N=${REPEAT_COUNT} lần gọi releasedMediaPack(?v=1) chỉ được đọc dòng snapshot tối đa 1 lần (thực tế: ${dbWatch.counts.snapshotRows})`
    );
  } finally {
    dbWatch.restore();
    await s.close();
  }
});

test('publicMediaAllowed: N lời gọi ĐỒNG THỜI đầu tiên chỉ nạp bản phát hành 1 lần', async () => {
  const s = await setup();
  const { mediaEntry } = findBundledMediaTarget();
  const v1MediaFile = mediaEntry.file;
  const dbWatch = watchDb(s.db);
  try {
    await seedFromBundled(s.db, { now: NOW });
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    dbWatch.reset();
    const files = Array.from({ length: CONCURRENT_COUNT }, (_, i) => (i % 2 === 0 ? v1MediaFile : `${randSha()}.svg`));
    const results = await Promise.all(files.map((file) => publicMediaAllowed(s.db, s.mediaDir, file)));

    results.forEach((allowed, i) => {
      assert.equal(allowed, i % 2 === 0);
    });
    assert.equal(
      dbWatch.counts.releaseAssetQueries,
      1,
      `N=${CONCURRENT_COUNT} lời gọi đồng thời đầu tiên chỉ được nạp content_releases 1 lần (thực tế: ${dbWatch.counts.releaseAssetQueries})`
    );
    assert.equal(
      dbWatch.counts.releaseAssetRows,
      1,
      `N=${CONCURRENT_COUNT} lời gọi đồng thời đầu tiên chỉ được đọc 1 dòng snapshot/audio_map (thực tế: ${dbWatch.counts.releaseAssetRows})`
    );
  } finally {
    dbWatch.restore();
    await s.close();
  }
});

test('publicMediaAllowed: bỏ promise đang chạy khi lỗi để lần gọi sau thử lại thành công', async () => {
  const s = await setup();
  const { mediaEntry } = findBundledMediaTarget();
  try {
    await seedFromBundled(s.db, { now: NOW });
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    const boom = new Error('transient db failure');
    const restore = failNextReleaseQuery(s.db, boom);
    try {
      await assert.rejects(() => publicMediaAllowed(s.db, s.mediaDir, mediaEntry.file), /transient db failure/);
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(await publicMediaAllowed(s.db, s.mediaDir, mediaEntry.file), true);
    } finally {
      restore();
    }
  } finally {
    await s.close();
  }
});

test('releasedAudioPack và releasedMediaPack: chưa có bản => undefined, bản mới thấy ngay, ?v= cũ đúng, ?v= không tồn tại => null', async () => {
  const s = await setup();
  const text = speakableTexts('u0a', 'north')[0];
  const v1AudioKey = randSha();
  const v2AudioKey = randSha();
  const { unitId, mediaEntry } = findBundledMediaTarget();
  const v1MediaFile = mediaEntry.file;
  const v2MediaFile = `${randSha()}.svg`;
  try {
    await seedFromBundled(s.db, { now: NOW });

    // Chưa có bản phát hành nào => dự phòng gói mang sẵn (undefined); hỏi ?v= cụ thể => null.
    assert.equal(await releasedAudioPack(s.db, 'u0a-north'), undefined);
    assert.equal(await releasedMediaPack(s.db, unitId), undefined);
    assert.equal(await releasedAudioPack(s.db, 'u0a-north', 1), null);
    assert.equal(await releasedMediaPack(s.db, unitId, 1), null);

    await s.db.insert(contentAudio).values(audioRow(text, v1AudioKey));
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    // Làm nóng bộ nhớ đệm ở bản 1.
    assert.equal((await releasedAudioPack(s.db, 'u0a-north'))?.items[text], v1AudioKey);
    assert.equal((await releasedMediaPack(s.db, unitId))?.items[mediaEntry.id], v1MediaFile);
    assert.equal(await releasedAudioPack(s.db, 'u0a-north', 999), null);
    assert.equal(await releasedMediaPack(s.db, unitId, 999), null);

    // Phát hành bản 2 với âm thanh và tranh mới.
    await s.blob.put(`content/media/${v2MediaFile}`, Readable.from(['<svg/>']), { contentType: 'image/svg+xml', maxBytes: 16 });
    await s.db.update(contentEntries).set({ doc: { ...mediaEntry, file: v2MediaFile } })
      .where(and(eq(contentEntries.kind, 'media'), eq(contentEntries.id, mediaEntry.id), eq(contentEntries.status, 'approved')));
    await s.db.update(contentAudio).set({ status: 'superseded' }).where(eq(contentAudio.sha256, v1AudioKey));
    await s.db.insert(contentAudio).values(audioRow(text, v2AudioKey));

    const v2 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v2.ok && v2.version === 2);

    // Bản mới thấy ngay.
    assert.equal((await releasedAudioPack(s.db, 'u0a-north'))?.items[text], v2AudioKey);
    assert.equal((await releasedMediaPack(s.db, unitId))?.items[mediaEntry.id], v2MediaFile);

    // ?v= bản cũ trả đúng dữ liệu bản cũ; ?v=2 trả bản 2; ?v= không tồn tại => null.
    assert.equal((await releasedAudioPack(s.db, 'u0a-north', 1))?.items[text], v1AudioKey);
    assert.equal((await releasedMediaPack(s.db, unitId, 1))?.items[mediaEntry.id], v1MediaFile);
    assert.equal((await releasedAudioPack(s.db, 'u0a-north', 2))?.items[text], v2AudioKey);
    assert.equal((await releasedMediaPack(s.db, unitId, 2))?.items[mediaEntry.id], v2MediaFile);
    assert.equal(await releasedAudioPack(s.db, 'u0a-north', 999), null);
    assert.equal(await releasedMediaPack(s.db, unitId, 999), null);
  } finally {
    await s.close();
  }
});
