import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadConfig } from '../dist/config.js';
import { makeApp, ORIGIN } from './helpers.mjs';

test('MEDIA_DIR mặc định nằm cạnh kho âm thanh và có thể cấu hình riêng', () => {
  const defaults = loadConfig({ NODE_ENV: 'test' });
  assert.equal(defaults.MEDIA_DIR, join(dirname(defaults.TTS_AUDIO_DIR), 'media'));
  const audio = join(tmpdir(), 'becutit-storage', 'audio');
  assert.equal(loadConfig({ NODE_ENV: 'test', TTS_AUDIO_DIR: audio }).MEDIA_DIR, join(dirname(audio), 'media'));
  const media = join(tmpdir(), 'custom-course-images');
  assert.equal(loadConfig({ NODE_ENV: 'test', MEDIA_DIR: media }).MEDIA_DIR, media);
});

test('Gateway phục vụ tranh và manifest công khai với loại tệp, cache và CSP đúng quy định', async (t) => {
  const storage = await mkdtemp(join(tmpdir(), 'becutit-media-'));
  t.after(() => rm(storage, { recursive: true, force: true }));
  const dir = join(storage, 'media');
  const svgFile = `${'a'.repeat(64)}.svg`;
  const webpFile = `${'b'.repeat(64)}.webp`;
  const svgData = '<svg xmlns="http://www.w3.org/2000/svg"/>';
  const webpData = Buffer.from('RIFFxxxxWEBP', 'ascii');
  const manifest = { items: { m1: svgFile, m2: webpFile } };
  // Dùng tên riêng để gói đã phát hành của khóa không lấn fixture lưu trên đĩa.
  const packFile = 'media-fixture.json';
  await mkdir(join(dir, 'packs'), { recursive: true });
  await Promise.all([
    writeFile(join(dir, svgFile), svgData),
    writeFile(join(dir, webpFile), webpData),
    writeFile(join(dir, 'packs', packFile), JSON.stringify(manifest)),
    writeFile(join(dir, 'packs', 'bad.json'), '{'),
    writeFile(join(dir, 'unknown.txt'), 'tệp nội bộ')
  ]);
  const app = await makeApp({ MEDIA_DIR: dir });
  t.after(() => app.close());
  const get = (path) => app.inject({ method: 'GET', url: path, headers: { origin: ORIGIN } });

  const fluent = await get('/media/fluent/Cow');
  assert.equal(fluent.statusCode, 200);
  assert.match(fluent.headers['content-type'], /^image\/svg\+xml/);
  assert.equal(fluent.headers['cache-control'], 'public, max-age=3600');
  assert.match(fluent.body, /<svg\b/);

  const pack = await get(`/media/packs/${packFile}`);
  assert.equal(pack.statusCode, 200);
  assert.deepEqual(pack.json(), manifest);
  assert.match(pack.headers['content-type'], /^application\/json/);
  assert.equal(pack.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(pack.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.equal(pack.headers['cache-control'], 'public, max-age=300');

  const svg = await get(`/media/${svgFile}`);
  assert.equal(svg.statusCode, 200);
  assert.equal(svg.body, svgData);
  assert.equal(svg.headers['content-type'], 'image/svg+xml');
  assert.equal(svg.headers['content-security-policy'], "default-src 'none'; style-src 'unsafe-inline'");
  assert.equal(svg.headers['cross-origin-resource-policy'], 'cross-origin');
  assert.equal(svg.headers['cache-control'], 'public, max-age=31536000, immutable');

  const webp = await get(`/media/${webpFile}`);
  assert.equal(webp.statusCode, 200);
  assert.equal(webp.headers['content-type'], 'image/webp');
  assert.deepEqual(webp.rawPayload, webpData);

  for (const path of ['/media/not-a-hash.svg', '/media/unknown.txt', '/media/packs/bad.json', '/media/packs/missing.json', '/media/../x', '/media/packs/%2e%2e%2funknown.txt', '/media/packs/%2e%2e%5cunknown.txt']) {
    assert.ok([400, 404].includes((await get(path)).statusCode), path);
  }

  const externalPacks = join(storage, 'external');
  await rename(join(dir, 'packs'), externalPacks);
  await symlink(externalPacks, join(dir, 'packs'), 'junction');
  assert.equal((await get(`/media/packs/${packFile}`)).statusCode, 404);
});
