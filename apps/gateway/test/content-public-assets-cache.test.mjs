import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq } from 'drizzle-orm';
import { BUNDLED, setContentSource, speakableTexts } from '@vietlearning/content';
import { schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { publicAudioAllowed, publicMediaAllowed } from '../dist/services/content/publicAssets.js';
import { publish, rollback } from '../dist/services/content/publish.js';
import { seedFromBundled } from '../dist/services/content/seed.js';
import { testDbProvider } from './helpers.mjs';

const { contentAudio, contentEntries, contentReleases } = schema;
const NOW = new Date('2026-12-27T00:00:00Z');
const MISS_COUNT = 30;
const randSha = () => randomBytes(32).toString('hex');

afterEach(() => setContentSource(BUNDLED));

async function setup() {
  const provider = testDbProvider();
  const db = await provider.get();
  const dir = mkdtempSync(join(tmpdir(), 'public-assets-cache-'));
  const blobDir = join(dir, 'blob');
  const mediaDir = join(dir, 'media');
  const audioDir = join(dir, 'audio');
  mkdirSync(join(mediaDir, 'packs'), { recursive: true });
  mkdirSync(join(audioDir, 'packs'), { recursive: true });
  const blob = new FsBlobStore(blobDir);
  const audioStore = new FileAudioStore(audioDir);
  return {
    provider,
    db,
    blob,
    mediaDir,
    audioDir,
    audioStore,
    close: async () => {
      await provider.close();
      rmSync(dir, { recursive: true, force: true });
    }
  };
}

/**
 * Đếm truy vấn `content_releases` và `content_audio` qua `db.select` mà không khóa chặt
 * cách cài đặt cache (cho phép cả TTL/vô hiệu hóa khi phát hành lẫn đọc tăng dần `version > last`).
 */
function watchDb(db) {
  const counts = {
    releaseQueries: 0,
    releaseScans: 0,
    releaseAssetRows: 0,
    audioStatusQueries: 0
  };
  const reset = () => {
    counts.releaseQueries = 0;
    counts.releaseScans = 0;
    counts.releaseAssetRows = 0;
    counts.audioStatusQueries = 0;
  };

  const origSelect = db.select.bind(db);
  const wrapQuery = (target, tableKind) => {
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
          const readsAssetCols = /\bsnapshot\b|\baudio_map\b/.test(lower);
          // Coi là quét toàn bộ khi lọc theo nội dung JSONB (`@>` / `jsonb_path_exists`)
          // hoặc đọc `snapshot`/`audio_map` mà không lọc theo phiên bản (`where`).
          const isReleaseScan =
            tableKind === 'releases' &&
            (/jsonb_path_exists|@>/.test(lower) || (readsAssetCols && !/\bwhere\b/.test(lower)));
          return (onFulfilled, onRejected) => {
            if (tableKind === 'releases') {
              counts.releaseQueries += 1;
              if (isReleaseScan) counts.releaseScans += 1;
            } else if (tableKind === 'audio') {
              counts.audioStatusQueries += 1;
            }
            return obj.then(
              (rows) => {
                if (tableKind === 'releases' && readsAssetCols && Array.isArray(rows)) {
                  counts.releaseAssetRows += rows.length;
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
          if (out && typeof out === 'object' && typeof out.then === 'function') return wrapQuery(out, tableKind);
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
      const kind = table === contentReleases ? 'releases' : table === contentAudio ? 'audio' : null;
      return kind ? wrapQuery(fromQb, kind) : fromQb;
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

/** Đếm số lần parse các tệp gói mang sẵn trong test dựa trên chuỗi đánh dấu duy nhất. */
function watchJsonParses(marker) {
  const origParse = JSON.parse;
  const stats = { count: 0 };
  JSON.parse = function parse(text, reviver) {
    if ((typeof text === 'string' || Buffer.isBuffer(text)) && text.includes(marker)) stats.count += 1;
    return origParse.call(this, text, reviver);
  };
  return {
    stats,
    reset: () => {
      stats.count = 0;
    },
    restore: () => {
      JSON.parse = origParse;
    }
  };
}

test('publicMediaAllowed: nhiều tên ngẫu nhiên không quét lại content_releases và không parse lại gói trên đĩa', async () => {
  const s = await setup();
  const marker = `cache-media-marker-${randSha().slice(0, 12)}`;
  const bundledFile = `${randSha()}.svg`;
  writeFileSync(join(s.mediaDir, 'packs', 'pack-a.json'), JSON.stringify({ items: { [`${marker}-a`]: bundledFile } }));
  writeFileSync(join(s.mediaDir, 'packs', 'pack-b.json'), JSON.stringify({ items: { [`${marker}-b`]: `${randSha()}.webp` } }));

  const dbWatch = watchDb(s.db);
  const jsonWatch = watchJsonParses(marker);
  try {
    await seedFromBundled(s.db, { now: NOW });
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    // Làm nóng bộ nhớ đệm bằng một tên không tồn tại để đi qua cả DB lẫn gói mang sẵn.
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, `${randSha()}.svg`), false);
    dbWatch.reset();
    jsonWatch.reset();

    for (let i = 0; i < MISS_COUNT; i++) {
      assert.equal(await publicMediaAllowed(s.db, s.mediaDir, `${randSha()}.svg`), false);
    }

    assert.equal(
      dbWatch.counts.releaseScans,
      0,
      `Không được quét lại snapshot trong content_releases khi hỏi ${MISS_COUNT} tên ngẫu nhiên (thực tế: ${dbWatch.counts.releaseScans}/${dbWatch.counts.releaseQueries})`
    );
    assert.equal(
      dbWatch.counts.releaseAssetRows,
      0,
      `Không được đọc lại dòng snapshot/audio_map cũ khi chưa có bản phát hành mới (thực tế: ${dbWatch.counts.releaseAssetRows})`
    );
    assert.equal(
      jsonWatch.stats.count,
      0,
      `Không được đọc và parse lại gói ảnh mang sẵn khi hỏi ${MISS_COUNT} tên ngẫu nhiên (thực tế: ${jsonWatch.stats.count})`
    );

    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, BUNDLED.media[0].file), true);
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, bundledFile), true);
  } finally {
    jsonWatch.restore();
    dbWatch.restore();
    await s.close();
  }
});

test('publicAudioAllowed: nhiều tên ngẫu nhiên không quét lại content_releases và không parse lại gói trên đĩa, vẫn đọc tươi content_audio', async () => {
  const s = await setup();
  const marker = `cache-audio-marker-${randSha().slice(0, 12)}`;
  const bundledKey = randSha();
  const releasedKey = randSha();
  const releasedText = speakableTexts('u0a', 'north')[0];
  writeFileSync(
    join(s.audioDir, 'packs', 'pack-a-north.json'),
    JSON.stringify({ version: 1, pack: 'pack-a', dialect: 'north', model: 'bundled', voice: 'bundled', items: { [`${marker}-a`]: bundledKey } })
  );
  writeFileSync(
    join(s.audioDir, 'packs', 'pack-b-north.json'),
    JSON.stringify({ version: 1, pack: 'pack-b', dialect: 'north', model: 'bundled', voice: 'bundled', items: { [`${marker}-b`]: randSha() } })
  );

  const dbWatch = watchDb(s.db);
  const jsonWatch = watchJsonParses(marker);
  try {
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(contentAudio).values({
      sha256: releasedKey,
      blobKey: `content/audio/${releasedKey}.wav`,
      text: releasedText,
      dialect: 'north',
      status: 'approved',
      origin: 'seed'
    });
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    // Làm nóng bộ nhớ đệm bằng một khóa không tồn tại để đi qua cả DB lẫn gói mang sẵn.
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, randSha()), 'store');
    dbWatch.reset();
    jsonWatch.reset();

    for (let i = 0; i < MISS_COUNT; i++) {
      assert.equal(await publicAudioAllowed(s.db, s.audioStore, randSha()), 'store');
    }

    assert.equal(
      dbWatch.counts.releaseScans,
      0,
      `Không được quét lại audio_map trong content_releases khi hỏi ${MISS_COUNT} khóa ngẫu nhiên (thực tế: ${dbWatch.counts.releaseScans}/${dbWatch.counts.releaseQueries})`
    );
    assert.equal(
      dbWatch.counts.releaseAssetRows,
      0,
      `Không được đọc lại dòng snapshot/audio_map cũ khi chưa có bản phát hành mới (thực tế: ${dbWatch.counts.releaseAssetRows})`
    );
    assert.equal(
      jsonWatch.stats.count,
      0,
      `Không được đọc và parse lại gói âm thanh mang sẵn khi hỏi ${MISS_COUNT} khóa ngẫu nhiên (thực tế: ${jsonWatch.stats.count})`
    );
    assert.equal(
      dbWatch.counts.audioStatusQueries,
      MISS_COUNT,
      `Phải đọc tươi trạng thái content_audio ở mỗi request (thực tế: ${dbWatch.counts.audioStatusQueries}/${MISS_COUNT})`
    );

    assert.equal(await publicAudioAllowed(s.db, s.audioStore, bundledKey), 'any');
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, releasedKey), 'any');
  } finally {
    jsonWatch.restore();
    dbWatch.restore();
    await s.close();
  }
});

test('publicAudioAllowed: trạng thái content_audio (in_review / approved / rejected) được đọc tươi mỗi lần gọi', async () => {
  const s = await setup();
  const key = randSha();
  const text = `cau thu cache ${randSha().slice(0, 8)}`;
  try {
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(contentAudio).values({
      sha256: key,
      blobKey: `content/audio/${key}.wav`,
      text,
      dialect: 'north',
      status: 'in_review',
      origin: 'upload'
    });
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, key), false);

    await s.db.update(contentAudio).set({ status: 'approved' }).where(eq(contentAudio.sha256, key));
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, key), 'any');

    await s.db.update(contentAudio).set({ status: 'rejected' }).where(eq(contentAudio.sha256, key));
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, key), false);
  } finally {
    await s.close();
  }
});

test('bản phát hành mới dùng được NGAY sau publish và rollback không làm mất tệp của bản cũ', async () => {
  const s = await setup();
  const text = speakableTexts('u0a', 'north')[0];
  const v1AudioKey = randSha();
  const v2AudioKey = randSha();
  const mediaEntry = BUNDLED.media[0];
  const v1MediaFile = mediaEntry.file;
  const v2MediaFile = `${randSha()}.svg`;
  const audioRow = (sha256, status = 'approved') => ({
    sha256,
    blobKey: `content/audio/${sha256}.wav`,
    text,
    dialect: 'north',
    status,
    origin: 'seed'
  });

  try {
    await seedFromBundled(s.db, { now: NOW });
    await s.db.insert(contentAudio).values(audioRow(v1AudioKey));
    const v1 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v1.ok && v1.version === 1);

    // Làm nóng bộ nhớ đệm ở bản 1 trước khi phát hành bản 2.
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v1MediaFile), true);
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v1AudioKey), 'any');
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v2MediaFile), false);
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v2AudioKey), 'store');

    await s.blob.put(`content/media/${v2MediaFile}`, Readable.from(['<svg/>']), { contentType: 'image/svg+xml', maxBytes: 16 });
    await s.db.update(contentEntries).set({ doc: { ...mediaEntry, file: v2MediaFile } })
      .where(and(eq(contentEntries.id, mediaEntry.id), eq(contentEntries.status, 'approved')));
    await s.db.update(contentAudio).set({ status: 'superseded' }).where(eq(contentAudio.sha256, v1AudioKey));
    await s.db.insert(contentAudio).values(audioRow(v2AudioKey));

    const v2 = await publish(s.db, s.blob, { actorUserId: null, now: NOW });
    assert.ok(v2.ok && v2.version === 2);

    // Tệp của bản 2 tải được NGAY, tệp của bản 1 vẫn còn hợp lệ.
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v2MediaFile), true);
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v1MediaFile), true);
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v2AudioKey), 'any');
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v1AudioKey), 'any');

    const back = await rollback(s.db, s.blob, 1, { actorUserId: null, now: NOW });
    assert.deepEqual(back, { ok: true, version: 3 });

    // Hạ trạng thái trong content_audio để chứng minh cả khóa của bản 1 lẫn bản 2 vẫn được giữ nhờ audioMap của các bản phát hành cũ.
    await s.db.update(contentAudio).set({ status: 'in_review' }).where(eq(contentAudio.sha256, v1AudioKey));
    await s.db.update(contentAudio).set({ status: 'in_review' }).where(eq(contentAudio.sha256, v2AudioKey));

    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v1MediaFile), true);
    assert.equal(await publicMediaAllowed(s.db, s.mediaDir, v2MediaFile), true);
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v1AudioKey), 'any');
    assert.equal(await publicAudioAllowed(s.db, s.audioStore, v2AudioKey), 'any');
  } finally {
    await s.close();
  }
});
