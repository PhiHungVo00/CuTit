import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import * as blobs from '../dist/services/blob/index.js';
import { runFeedbackPurge } from '../dist/services/feedback/purge.js';
import { runChatBlobMaintenance } from '../dist/services/chat/attachments.js';
import { createDbProvider, schema } from '../dist/db/client.js';
import { makeApp } from './helpers.mjs';

const put = (blob, key, data) => blob.put(key, Readable.from([Buffer.from(data)]), {
  contentType: 'application/octet-stream', maxBytes: 1024
});

test('job góp ý và chat giữ nguyên content, kể cả khóa đã lọt vào hàng xóa', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'content-isolation-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
  t.after(() => dbp.close());
  const db = await dbp.get();
  const blob = blobs.createBlobStore({ BLOB_PROVIDER: 'fs', BLOB_DIR: dir });
  const [content, feedback, chat] = ['content/packs/a.json', 'feedback/a/x.png', 'chat/a/x.png'];
  const now = new Date();

  for (const [run, removable] of [[runFeedbackPurge, feedback], [runChatBlobMaintenance, chat]]) {
    await put(blob, content, '{}');
    await put(blob, removable, 'old');
    await db.insert(schema.blobDeletions).values([content, removable].map((blobKey) => ({ blobKey, reason: 'test' }))).onConflictDoNothing();
    await run(db, blob, now);
    const object = await blob.get(content);
    assert.ok(object);
    for await (const chunk of object.stream) assert.equal(chunk.toString(), '{}');
    assert.equal(await blob.get(removable), null);
  }
  assert.throws(() => blobs.assertPurgeable('content/x'), { code: 'invalid_blob_key' });
  assert.throws(() => blobs.assertPurgeable('chat/../content/x.json'), { code: 'invalid_blob_key' });
});

test('audio và tranh ưu tiên BlobStore (dự phòng đĩa); pack chưa phát hành bỏ qua kho cũ', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'content-routes-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const blob = blobs.createBlobStore({ BLOB_PROVIDER: 'fs', BLOB_DIR: join(dir, 'blobs') });
  const app = await makeApp({ TTS_AUDIO_DIR: join(dir, 'audio'), MEDIA_DIR: join(dir, 'media') }, { blob });
  t.after(() => app.close());
  // Audio và tranh phải thuộc gói mang sẵn trước khi kiểm tra thứ tự đọc blob và đĩa.
  const audioKey = 'a'.repeat(64);
  const image = 'b'.repeat(64) + '.svg';
  await mkdir(join(dir, 'audio', 'packs'), { recursive: true });
  await writeFile(join(dir, 'audio', 'packs', 'u0b-north.json'), JSON.stringify({
    version: 1, pack: 'u0b', dialect: 'north', model: 'content', voice: 'reviewed', items: { a1: audioKey },
  }));
  await mkdir(join(dir, 'media', 'packs'), { recursive: true });
  await writeFile(join(dir, 'media', 'packs', 'u0a.json'), JSON.stringify({ items: { m1: image } }));
  const fileCases = [
    [`audio/${audioKey}.wav`, 'audio/wav', 'wav'],
    [`media/${image}`, 'image/svg+xml', 'svg'],
  ];
  for (const [path, type, format] of fileCases) {
    const file = join(dir, path);
    const data = (origin) => `${format}-${origin}`;
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data('local'));
    await put(blob, `content/${path}`, data('blob'));
    for (const origin of ['blob', 'local']) {
      const response = await app.inject({ url: `/${path}` });
      assert.equal(response.statusCode, 200, path);
      assert.equal(response.body, data(origin), path);
      assert.equal(response.headers['content-type'].split(';')[0], type);
      assert.equal(response.headers['cross-origin-resource-policy'], 'cross-origin');
      assert.equal(response.headers['cache-control'], 'public, max-age=31536000, immutable');
      if (format === 'svg') assert.equal(response.headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'");
      if (origin === 'blob') await blob.delete(`content/${path}`);
    }
  }

  for (const path of ['audio/packs/u0a-north.json', 'media/packs/u0a.json']) {
    const file = join(dir, path);
    const data = (origin) => JSON.stringify({ origin });
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, data('local'));
    await put(blob, `content/${path}`, data('blob'));
    const response = await app.inject({ url: `/${path}` });
    assert.equal(response.statusCode, 200, path);
    assert.equal(response.body, data('local'), path);
    assert.equal(response.headers['content-type'].split(';')[0], 'application/json');
    assert.equal(response.headers['cross-origin-resource-policy'], 'cross-origin');
    assert.equal(response.headers['cache-control'], 'public, max-age=300');
  }
});
