import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { schema } from '../dist/db/client.js';
import { makeApp, testDbProvider } from './helpers.mjs';

const WAV = Buffer.from('RIFF0000WAVEfmt data');

const putFile = (root, rel, content) => {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

async function world() {
  const root = mkdtempSync(join(tmpdir(), 'content-audio-orphan-'));
  const blobDir = join(root, 'blobs');
  const audioDir = join(root, 'audio');
  const mediaDir = join(root, 'media');
  const dbp = testDbProvider();
  const app = await makeApp(
    { BLOB_DIR: blobDir, TTS_AUDIO_DIR: audioDir, MEDIA_DIR: mediaDir },
    { db: dbp },
  );
  await app.contentReady;
  const close = async () => {
    await app.close();
    await dbp.close();
    rmSync(root, { recursive: true, force: true });
  };
  return { root, blobDir, audioDir, mediaDir, app, dbp, close };
}

test('blob mồ côi không có dòng content_audio và không có trong kho TTS => 404', async () => {
  const w = await world();
  try {
    const key = '1'.repeat(64);
    putFile(w.blobDir, `content/audio/${key}.wav`, WAV);

    const res = await w.app.inject({ url: `/audio/${key}.wav` });
    assert.equal(res.statusCode, 404, res.body);
  } finally {
    await w.close();
  }
});

test('khóa không có dòng content_audio nhưng có trong kho TTS => 200', async () => {
  const w = await world();
  try {
    const key = '2'.repeat(64);
    putFile(w.audioDir, `${key}.wav`, WAV);

    const res = await w.app.inject({ url: `/audio/${key}.wav` });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.rawPayload, WAV);
  } finally {
    await w.close();
  }
});

test('khóa không có dòng nhưng nằm trong audioMap bản phát hành, tệp ở blob => 200', async () => {
  const w = await world();
  try {
    const key = '3'.repeat(64);
    putFile(w.blobDir, `content/audio/${key}.wav`, WAV);
    const db = await w.dbp.get();
    await db.insert(schema.contentReleases).values({
      version: 101,
      manifest: {},
      snapshot: { media: [] },
      audioMap: { 'u0a-north': { 'xin chào': key } },
    });

    const res = await w.app.inject({ url: `/audio/${key}.wav` });
    assert.equal(res.statusCode, 200, res.body);
    assert.deepEqual(res.rawPayload, WAV);
  } finally {
    await w.close();
  }
});
