import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nextMetadata, nextVersion, pairedRn, releaseMode, rnMetadata, validateReleasePair, verifyImmutableRelease } from './release-plan.mjs';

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

// Receipt giả chỉ là dữ liệu kiểm thử. Không có APK thật, không được đặt ở đường dẫn cutover.
const pair = JSON.parse(readFileSync(new URL('../../landing/test/rn-apk-release.mau.json', import.meta.url), 'utf8'));
const legacyLive = {
  ...live,
  apk: { ...live.apk, apkFile: { url: pair.legacy.url, sha256: pair.legacy.sha256, sizeBytes: pair.legacy.bytes } },
  rn: { ...live.play, minBuild: 0 }
};
function withReceipts(run) {
  const dir = mkdtempSync(join(tmpdir(), 'cutit-rn-release-'));
  const rn = join(dir, 'rn.json'), old = join(dir, 'legacy.json');
  try { run(rn, old); } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('mặc định giữ legacy nguyên vẹn; thiếu một receipt hoặc JSON hỏng thì dừng', () => withReceipts((r, l) => {
  assert.deepEqual(releaseMode(legacyLive, r, l), { mode: 'legacy' });
  writeFileSync(r, JSON.stringify(pair.rn));
  assert.throws(() => releaseMode(legacyLive, r, l), /đủ hai/);
  writeFileSync(l, '{');
  assert.throws(() => releaseMode(legacyLive, r, l));
  writeFileSync(l, JSON.stringify(pair.legacy));
  assert.deepEqual(releaseMode(legacyLive, r, l), { mode: 'rn', ...pair });
  assert.throws(() => releaseMode({...legacyLive, apk: {...legacyLive.apk, apkFile: {...legacyLive.apk.apkFile, sha256: 'c'.repeat(64)}}}, r, l));
  assert.throws(() => releaseMode({...legacyLive, rn: {...legacyLive.rn, latestBuild: pair.rn.build}}, r, l));
}));
test('receipt xác nhận đúng RN production, asset URL/version, signer, ABI, Android 6 và kích thước', () => {
  assert.deepEqual(validateReleasePair(pair.rn, pair.legacy), pair);
  for (const over of [
    { kind: 'rn-candidate' }, { version: '02.0.0' }, { build: 2000001 },
    { applicationId: 'vn.edu.uit.becutit.rn' }, { releaseProfile: 'migration-fixture' },
    { signerSha256: '0'.repeat(64) }, { abis: ['x86_64'] }, { minAndroid: '6.0' }, { targetSdk: 35 },
    { sourceCommit: 'not-a-commit' }, { sha256: 'bad' }, { bytes: 1.5 }, { bytes: 2147483648 },
    { url: pair.rn.url + '?fake=1' }, { url: pair.rn.url.replace('https://', 'http://') },
    { url: pair.rn.url.replace('github.com', 'evil.example') }
  ]) assert.throws(() => validateReleasePair({...pair.rn, ...over}, pair.legacy), JSON.stringify(over));
  for (const over of [{ minAndroid: '7.0' }, { bytes: 26214401 }, { url: pair.legacy.url + '#bad' }, { version: '2.0.0' }]) {
    assert.throws(() => validateReleasePair(pair.rn, {...pair.legacy, ...over}), JSON.stringify(over));
  }
});
test('RN chuyển hai kênh cùng build, web độc lập và không ép cập nhật; cấm bỏ receipt', () => withReceipts((r,l) => {
  const n = rnMetadata(legacyLive, pair, '1.0.2');
  assert.ok(pairedRn(n));
  assert.equal(n.web.latestBuild, 1000002);
  assert.equal(n.apk.latestBuild, 2000000);
  assert.equal(n.rn.latestBuild, 2000000);
  for (const key of ['apk', 'rn']) {
    assert.equal(n[key].downloadUrl, 'https://becutit.me/tai-apk');
    assert.equal(n[key].apkFile, null);
    assert.equal(n[key].minBuild, legacyLive[key].minBuild);
  }
  assert.deepEqual(n.play, legacyLive.play);
  assert.throws(() => releaseMode(n,r,l), /không được bỏ receipt/);
  writeFileSync(r,JSON.stringify(pair.rn));
  writeFileSync(l,JSON.stringify(pair.legacy));
  assert.equal(releaseMode(n,r,l).mode, 'rn');
  const n2 = rnMetadata(n, pair, nextVersion('1.0.0', n.web.latestVersion));
  assert.deepEqual(n2.apk, n.apk);
  assert.deepEqual(n2.rn, n.rn);
  assert.equal(n2.web.latestVersion, '1.0.3');
  assert.throws(() => rnMetadata(n, pair, n.web.latestVersion), /lùi/);
  assert.throws(() => releaseMode({...n, apk: {...n.apk, latestBuild: 2000001, latestVersion: '2.0.1'}, rn: {...n.rn, latestBuild: 2000001, latestVersion:'2.0.1'}},r,l), /lùi/);
}));
test('chỉ GitHub Release bất biến với đúng một asset, digest, size và URL mới đạt', () => {
  const asset = { name: 'becutit-rn-2.0.0.apk', browser_download_url: pair.rn.url, size: pair.rn.bytes, digest: 'sha256:' + pair.rn.sha256, state: 'uploaded' };
  const release = { tag_name: 'rn-v2.0.0', draft: false, prerelease: false, immutable: true, assets: [asset] };
  assert.doesNotThrow(() => verifyImmutableRelease(pair.rn, release));
  for (const over of [{ immutable: false }, { draft: true }, { prerelease: true }, { tag_name: 'rn-v1.0.1' }, { assets: [] }, { assets:[asset,asset] },
    { assets:[{...asset,size:1}] }, { assets:[{...asset,digest:'sha256:x'}] }, { assets:[{...asset,state:'new'}] }, { assets:[{...asset,browser_download_url:'https://evil.example'}] }]) {
    assert.throws(() => verifyImmutableRelease(pair.rn, {...release,...over}), JSON.stringify(over));
  }
});
