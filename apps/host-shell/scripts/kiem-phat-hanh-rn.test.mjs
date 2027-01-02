import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  checkAppVersionsManifest,
  checkDownloadPageHtml,
  checkGatewayVersionResponse,
  checkLandingReceipt,
  fetchWithHttpsRedirects,
  retryUntilOk,
  runPostReleaseChecks,
  verifyRemoteApkStream
} from './kiem-phat-hanh-rn.mjs';

const APK_DATA = Buffer.from('sample-rn-release-apk-stream-payload');
const APK_SHA = createHash('sha256').update(APK_DATA).digest('hex');

const rnReceipt = {
  kind: 'rn-release',
  version: '1.2.0',
  build: 1002000,
  url: 'https://github.com/PhiHungVo00/CuTit/releases/download/rn-v1.2.0/becutit-rn-1.2.0.apk',
  bytes: APK_DATA.length,
  sha256: APK_SHA,
  minAndroid: '7.0',
  applicationId: 'vn.edu.uit.becutit',
  releaseProfile: 'production',
  sourceCommit: 'c'.repeat(40),
  targetSdk: 36,
  abis: ['arm64-v8a', 'x86_64'],
  signerSha256: 'a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d'
};

const legacyReceipt = {
  version: '1.0.104',
  url: 'https://becutit.me/apk/becutit-1.0.104.apk',
  bytes: 123,
  sha256: 'd'.repeat(64),
  minAndroid: '6.0'
};

const liveManifest = {
  web: { latestBuild: 1002001, latestVersion: '1.2.1', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null },
  play: { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null },
  apk: { latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: 'https://becutit.me/tai-apk', apkFile: null },
  rn: { latestBuild: 1002000, latestVersion: '1.2.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: 'https://becutit.me/tai-apk', apkFile: null }
};

const okHtml = `<html><body><span>${rnReceipt.version}</span><code>${rnReceipt.sha256}</code><a href="${rnReceipt.url}">Tải</a><a href="${legacyReceipt.url}">Android 6</a></body></html>`;

const okGw = (channel) => ({
  channel,
  latestBuild: rnReceipt.build,
  latestVersion: rnReceipt.version,
  minBuild: 0,
  status: 'update_available',
  notes: null,
  apkFile: null,
  downloadUrl: 'https://becutit.me/tai-apk',
  checkAfterSec: 21600
});

function streamOf(buf, chunkSize = 7) {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= buf.length) {
        controller.close();
        return;
      }
      controller.enqueue(buf.subarray(offset, offset + chunkSize));
      offset += chunkSize;
    }
  });
}

test('checkAppVersionsManifest: chấp nhận cặp RN khớp, từ chối lệch version/build/apkFile', () => {
  assert.deepEqual(checkAppVersionsManifest(liveManifest, rnReceipt), []);
  assert.ok(checkAppVersionsManifest({ ...liveManifest, apk: { ...liveManifest.apk, apkFile: { url: rnReceipt.url, sha256: APK_SHA, sizeBytes: 1 } } }, rnReceipt).length > 0);
  assert.ok(checkAppVersionsManifest({ ...liveManifest, rn: { ...liveManifest.rn, latestBuild: 1001000, latestVersion: '1.1.0' } }, rnReceipt).length > 0);
  assert.ok(checkAppVersionsManifest({ ...liveManifest, apk: { ...liveManifest.apk, latestBuild: 1001000, latestVersion: '1.1.0' }, rn: { ...liveManifest.rn, latestBuild: 1001000, latestVersion: '1.1.0' } }, rnReceipt).length > 0);
});

test('checkLandingReceipt: so khớp từng trường với apps/landing/rn-release.json', () => {
  assert.deepEqual(checkLandingReceipt(rnReceipt, rnReceipt), []);
  assert.deepEqual(checkLandingReceipt({ ...rnReceipt, abis: ['x86_64', 'arm64-v8a'] }, rnReceipt), []);
  assert.ok(checkLandingReceipt({ ...rnReceipt, sha256: '0'.repeat(64) }, rnReceipt).length > 0);
  assert.ok(checkLandingReceipt({ ...rnReceipt, bytes: 1 }, rnReceipt).length > 0);
  assert.ok(checkLandingReceipt({ ...rnReceipt, abis: ['arm64-v8a'] }, rnReceipt).length > 0);
});

test('checkDownloadPageHtml: yêu cầu đủ URL RN, version, SHA-256 và link legacy', () => {
  assert.deepEqual(checkDownloadPageHtml(okHtml, rnReceipt, legacyReceipt), []);
  assert.ok(checkDownloadPageHtml(okHtml.replace(rnReceipt.url, ''), rnReceipt, legacyReceipt).length > 0);
  assert.ok(checkDownloadPageHtml(okHtml.replace(rnReceipt.sha256, ''), rnReceipt, legacyReceipt).length > 0);
  assert.ok(checkDownloadPageHtml(okHtml.replaceAll(rnReceipt.version, ''), rnReceipt, legacyReceipt).length > 0);
  assert.ok(checkDownloadPageHtml(okHtml.replace(legacyReceipt.url, ''), rnReceipt, legacyReceipt).length > 0);
});

test('checkGatewayVersionResponse: kiểm đúng kênh, version, build, downloadUrl và apkFile=null', () => {
  assert.deepEqual(checkGatewayVersionResponse(okGw('rn'), 'rn', rnReceipt), []);
  assert.deepEqual(checkGatewayVersionResponse(okGw('apk'), 'apk', rnReceipt), []);
  assert.ok(checkGatewayVersionResponse(okGw('web'), 'rn', rnReceipt).length > 0);
  assert.ok(checkGatewayVersionResponse({ ...okGw('rn'), latestVersion: '1.1.0' }, 'rn', rnReceipt).length > 0);
  assert.ok(checkGatewayVersionResponse({ ...okGw('rn'), apkFile: { url: rnReceipt.url, sha256: APK_SHA, sizeBytes: 1 } }, 'rn', rnReceipt).length > 0);
  assert.ok(checkGatewayVersionResponse({ ...okGw('apk'), downloadUrl: 'https://evil.example' }, 'apk', rnReceipt).length > 0);
});

test('fetchWithHttpsRedirects: chỉ theo chuyển hướng https và giới hạn số bước', async () => {
  const hops = [];
  const fetchImpl = async (url) => {
    hops.push(url);
    if (url === 'https://a.example/start') {
      return new Response(null, { status: 302, headers: { location: 'https://b.example/final' } });
    }
    return new Response('ok', { status: 200 });
  };
  const res = await fetchWithHttpsRedirects('https://a.example/start', { fetchImpl });
  assert.equal(res.status, 200);
  assert.deepEqual(hops, ['https://a.example/start', 'https://b.example/final']);

  await assert.rejects(() => fetchWithHttpsRedirects('http://insecure.example', { fetchImpl }), /https/);
  await assert.rejects(() => fetchWithHttpsRedirects('https://a.example/start', {
    fetchImpl: async () => new Response(null, { status: 302, headers: { location: 'http://downgrade.example/file' } })
  }), /https/);
});

test('verifyRemoteApkStream: khớp stream bytes/SHA-256 và chặn lệch dữ liệu', async () => {
  const okFetch = async () => new Response(streamOf(APK_DATA), { status: 200, headers: { 'content-length': String(APK_DATA.length) } });
  const res = await verifyRemoteApkStream(rnReceipt.url, rnReceipt, { fetchImpl: okFetch });
  assert.deepEqual(res, { bytes: APK_DATA.length, sha256: APK_SHA });

  await assert.rejects(() => verifyRemoteApkStream(rnReceipt.url, { ...rnReceipt, sha256: '0'.repeat(64) }, { fetchImpl: okFetch }), /SHA-256/);
  await assert.rejects(() => verifyRemoteApkStream(rnReceipt.url, { ...rnReceipt, bytes: APK_DATA.length + 1 }, { fetchImpl: okFetch }), /Content-Length/);
  await assert.rejects(() => verifyRemoteApkStream(rnReceipt.url, rnReceipt, {
    fetchImpl: async () => new Response(streamOf(Buffer.concat([APK_DATA, Buffer.from('extra')])), { status: 200 })
  }), /vượt mức/);
  await assert.rejects(() => verifyRemoteApkStream(rnReceipt.url, rnReceipt, {
    fetchImpl: async () => new Response('missing', { status: 404 })
  }), /HTTP 404/);
});

test('retryUntilOk: thử lại có giới hạn rồi thành công hoặc ném lỗi', async () => {
  let calls = 0;
  const val = await retryUntilOk('test', async () => {
    calls++;
    if (calls < 3) throw new Error('chưa đồng bộ');
    return 'xong';
  }, { attempts: 4, delayMs: 0, log: () => {} });
  assert.equal(val, 'xong');
  assert.equal(calls, 3);

  await assert.rejects(() => retryUntilOk('fail', async () => { throw new Error('vẫn lệch'); }, { attempts: 2, delayMs: 0, log: () => {} }), /thất bại sau 2 lần/);
});

test('runPostReleaseChecks: chờ Gateway đồng bộ xong thì đạt, lệch thì báo lỗi rõ ràng', async () => {
  let gwCalls = 0;
  const fetchImpl = async (url) => {
    const u = new URL(url);
    if (u.pathname === '/apk/app-versions.json') return Response.json(liveManifest);
    if (u.pathname === '/apk/rn-release.json') return Response.json(rnReceipt);
    if (u.pathname === '/tai-apk') return new Response(okHtml, { status: 200 });
    if (u.pathname === '/v1/app/version') {
      gwCalls++;
      const ch = u.searchParams.get('channel');
      // Mô phỏng máy chủ chưa đồng bộ xong ở lượt đầu (2 request rn + apk).
      if (gwCalls <= 2) return Response.json({ ...okGw(ch), latestVersion: '1.1.0', latestBuild: 1001000 });
      return Response.json(okGw(ch));
    }
    if (url === rnReceipt.url) {
      return new Response(streamOf(APK_DATA), { status: 200, headers: { 'content-length': String(APK_DATA.length) } });
    }
    return new Response('not found', { status: 404 });
  };

  const pass = await runPostReleaseChecks({
    rnReceipt,
    legacyReceipt,
    fetchImpl,
    sleep: async () => {},
    attempts: 2,
    delayMs: 0,
    gatewayAttempts: 3,
    gatewayDelayMs: 0,
    log: () => {}
  });
  assert.equal(pass.ok, true);
  assert.equal(pass.errors.length, 0);
  assert.equal(gwCalls, 4);

  const badShaFetch = async (url) => {
    if (url === rnReceipt.url) return new Response(streamOf(Buffer.from('wrong-bytes')), { status: 200 });
    return fetchImpl(url);
  };
  const fail = await runPostReleaseChecks({
    rnReceipt,
    legacyReceipt,
    fetchImpl: badShaFetch,
    sleep: async () => {},
    attempts: 1,
    delayMs: 0,
    gatewayAttempts: 1,
    gatewayDelayMs: 0,
    log: () => {}
  });
  assert.equal(fail.ok, false);
  assert.ok(fail.errors.some((e) => e.includes('APK RN')));
});
