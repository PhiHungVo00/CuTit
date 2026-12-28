import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeNextVersions, rejectReason } from './dong-bo-phien-ban.mjs';

const HOST = 'becutit.me';
const SHA = 'a'.repeat(64);
const apkFile = (over = {}) => ({
  url: `https://${HOST}/apk/becutit.apk`,
  sha256: SHA,
  sizeBytes: 10_000_000,
  ...over
});
const ch = (over = {}) => ({
  latestBuild: 1001000,
  latestVersion: '1.1.0',
  minBuild: 0,
  minBuildEnforceAt: null,
  notes: null,
  downloadUrl: null,
  apkFile: null,
  ...over
});
const base = (over = {}) => ({
  web: ch(),
  play: ch(),
  apk: ch({ apkFile: apkFile() }),
  ...over
});

test('tệp từ xa chưa có rn ⇒ giữ nguyên khóa rn đang có trên máy chủ', () => {
  const rn = ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001000 });
  const current = base({ rn });
  const next = base({ apk: ch({ latestBuild: 1002000, latestVersion: '1.2.0', apkFile: apkFile() }) });

  assert.equal(rejectReason(next, current, HOST), null);
  const merged = mergeNextVersions(next, current);
  assert.deepEqual(merged.rn, rn);
  assert.equal(merged.apk.latestBuild, 1002000);
});

test('tệp từ xa có rn hợp lệ (kể cả apkFile null hoặc hợp lệ) ⇒ nhận bản mới và không giữ rn cũ', () => {
  const current = base({ rn: ch({ latestBuild: 1001000, latestVersion: '1.1.0', minBuild: 500 }) });
  const nextRn = ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 500, apkFile: apkFile({ url: `https://${HOST}/apk/rn.apk` }) });
  const next = base({ rn: nextRn });

  assert.equal(rejectReason(next, current, HOST), null);
  assert.deepEqual(mergeNextVersions(next, current).rn, nextRn);

  const nextNoApk = base({ rn: ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 500, apkFile: null }) });
  assert.equal(rejectReason(nextNoApk, current, HOST), null);
});

test('từ chối tệp từ xa khi rn sai cấu trúc, lùi phiên bản, đổi minBuild hoặc sai apkFile', () => {
  const current = base({ rn: ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001000 }) });

  assert.equal(rejectReason(base({ rn: ch({ latestBuild: 1, minBuild: 2 }) }), current, HOST), 'kênh rn sai');
  assert.equal(rejectReason(base({ rn: ch({ latestBuild: 1001000, minBuild: 1001000 }) }), current, HOST), 'kênh rn lùi phiên bản');
  assert.equal(rejectReason(base({ rn: ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001500 }) }), current, HOST), 'kênh rn đổi minBuild');
  assert.equal(
    rejectReason(base({ rn: ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001000, apkFile: apkFile({ url: 'https://evil.example/rn.apk' }) }) }), current, HOST),
    'rn.apkFile sai host'
  );
  assert.equal(
    rejectReason(base({ rn: ch({ latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 1001000, apkFile: apkFile({ sha256: 'bad' }) }) }), current, HOST),
    'rn.apkFile sai mã băm hoặc kích thước'
  );
});

const LANDING = 'https://becutit.me/tai-apk';
const paired = (version='2.0.0', build=2000000) => base({
  apk: ch({ latestBuild:build, latestVersion:version, downloadUrl:LANDING, apkFile:null }),
  rn: ch({ latestBuild:build, latestVersion:version, downloadUrl:LANDING, apkFile:null })
});
test('RN cutover nhận cặp kênh mới hơn đúng số và URL, web tự tăng riêng', () => {
  const next = paired();
  assert.equal(rejectReason(next, base(), HOST), null);
  assert.equal(rejectReason(next, base({rn:ch({latestBuild:2000000,latestVersion:'2.0.0'})}), HOST), 'RN cutover cần số build mới hơn');
  const afterWeb = {...next, web:ch({latestBuild:1001001,latestVersion:'1.1.1'})};
  assert.equal(rejectReason(afterWeb,next,HOST), null);
  assert.equal(rejectReason(paired('2.0.1',2000001),next,HOST), null);
});
test('null chỉ hợp lệ cho cặp RN đồng nhất; không mất minBuild, không URL hoặc build giả', () => {
  const next = paired();
  for (const over of [
    { rn:undefined }, {rn:{...next.rn,latestBuild:1999999}}, {rn:{...next.rn,latestVersion:'2.0.1'}},
    { apk:{...next.apk,latestVersion:'2.00.0'}, rn:{...next.rn,latestVersion:'2.00.0'} },
    { apk:{...next.apk,apkFile:undefined} }, {rn:{...next.rn,apkFile:apkFile()}},
    ...['http://becutit.me/tai-apk','https://becutit.me:443/tai-apk','https://evil.example/tai-apk','https://user@becutit.me/tai-apk','https://becutit.me/tai-apk?x=1','https://becutit.me/apk'].map(downloadUrl => ({apk:{...next.apk,downloadUrl},rn:{...next.rn,downloadUrl}})),
    {rn:{...next.rn,minBuild:1}}, {apk:{...next.apk,minBuild:1}}
  ]) assert.notEqual(rejectReason({...next,...over},base(),HOST),null,JSON.stringify(over));
  assert.notEqual(rejectReason(next,base(),'other.example'),null);
});
test('sau cutover, từ chối bất kỳ bản APK legacy hoặc RN lùi kể cả số Capacitor cao hơn', () => {
  const current=paired();
  const legacy=base({apk:ch({latestBuild:3000000,latestVersion:'3.0.0',apkFile:apkFile()})});
  assert.equal(rejectReason(legacy,current,HOST),'không được quay lại APK cũ sau cutover RN');
  assert.equal(rejectReason(paired('1.1.0',1001000),current,HOST),'kênh apk lùi phiên bản');
});
