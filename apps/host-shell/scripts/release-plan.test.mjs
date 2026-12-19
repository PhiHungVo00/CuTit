import test from 'node:test';
import assert from 'node:assert/strict';
import { nextMetadata, nextVersion } from './release-plan.mjs';

const channel = { latestBuild: 1000001, latestVersion: '1.0.1', minBuild: 1000000, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null };
const live = { web: channel, play: { ...channel, latestBuild: 0, latestVersion: '0.0.0', minBuild: 0 }, apk: channel };
const manifest = { version: '1.0.2', url: 'https://becutit.me/apk/becutit-1.0.2.apk', bytes: 5, sha256: 'a'.repeat(64), minAndroid: '6.0' };

test('nextVersion: tự tăng khi package.json chưa tăng, giữ số người đặt khi đã lớn hơn', () => {
  assert.equal(nextVersion('1.0.1', '1.0.1'), '1.0.2');
  assert.equal(nextVersion('1.0.0', '1.0.7'), '1.0.8');
  assert.equal(nextVersion('1.1.0', '1.0.7'), '1.1.0');
  assert.equal(nextVersion('1.0.0', '1.0.999'), '1.1.0');
});

test('nextMetadata: cập nhật web và apk, không đụng play và không tự ép cập nhật', () => {
  const m = nextMetadata(live, manifest);
  assert.equal(m.apk.latestBuild, 1000002);
  assert.deepEqual(m.apk.apkFile, { url: manifest.url, sha256: manifest.sha256, sizeBytes: 5 });
  assert.equal(m.apk.downloadUrl, 'https://becutit.me/tai-apk');
  assert.equal(m.web.latestVersion, '1.0.2');
  assert.equal(m.web.apkFile, null);
  assert.equal(m.apk.minBuild, 1000000);
  assert.deepEqual(m.play, live.play);
});

test('nextMetadata: từ chối phát hành lùi hoặc trùng số', () => {
  assert.throws(() => nextMetadata(live, { ...manifest, version: '1.0.1' }));
});
