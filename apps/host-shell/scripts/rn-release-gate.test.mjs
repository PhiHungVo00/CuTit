import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { validateReleasePair } from './release-plan.mjs';
import {
  MOBILE_RELEASE_WORKFLOW,
  PACKAGE,
  RELEASE_CERT_SHA256,
  REPO,
  buildComparePrUrl,
  buildReceiptPrBody,
  buildRnReleaseReceipt,
  checkLiveVersionGate,
  evaluateExistingRelease,
  parseRunId,
  parseStrictVersion,
  verifyAapt2Badging,
  verifyApksignerOutput,
  verifyCandidateApk,
  verifyCandidateManifest,
  verifyCandidateWorkflowRun
} from './rn-release-gate.mjs';

const COMMIT = 'a'.repeat(40);
const APK_BYTES = Buffer.from('fake-signed-rn-apk-content');
const APK_SHA = createHash('sha256').update(APK_BYTES).digest('hex');

const baseCandidate = {
  kind: 'rn-candidate',
  sourceCommit: COMMIT,
  applicationId: PACKAGE,
  version: '1.2.0',
  build: 1002000,
  minAndroid: '7.0',
  targetSdk: 36,
  abis: ['arm64-v8a', 'x86_64'],
  releaseProfile: 'production',
  signerSha256: RELEASE_CERT_SHA256,
  bytes: APK_BYTES.length,
  sha256: APK_SHA
};

const baseWorkflow = { id: 42, path: MOBILE_RELEASE_WORKFLOW, state: 'active' };
const baseRun = {
  id: 987654321,
  run_attempt: 1,
  path: MOBILE_RELEASE_WORKFLOW,
  workflow_id: 42,
  repository: { full_name: REPO },
  head_repository: { full_name: REPO },
  event: 'workflow_dispatch',
  head_branch: 'main',
  status: 'completed',
  conclusion: 'success',
  head_sha: COMMIT
};
const baseArtifact = { id: 555, name: 'rn-signed-candidate-1.2.0', expired: false };

const okApksigner = [
  'Verifies',
  'Verified using v2 scheme (APK Signature Scheme v2): true',
  'Number of signers: 1',
  `Signer #1 certificate SHA-256 digest: ${RELEASE_CERT_SHA256}`
].join('\n');

const okBadging = [
  `package: name='${PACKAGE}' versionCode='1002000' versionName='1.2.0' platformBuildVersionName='16' platformBuildVersionCode='36' compileSdkVersion='36' compileSdkVersionCodename='16'`,
  "minSdkVersion:'24'",
  "targetSdkVersion:'36'",
  "native-code: 'arm64-v8a' 'x86_64'"
].join('\n');

const chan = (v, b) => ({ latestVersion: v, latestBuild: b, minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null });

test('parseRunId: chỉ nhận chuỗi chữ số dương hợp lệ', () => {
  assert.equal(parseRunId('123456'), '123456');
  assert.equal(parseRunId('  42  '), '42');
  for (const bad of ['', '0', '-1', '012', '12a', '12;ls', '12\n34', '999999999999999999999']) {
    assert.throws(() => parseRunId(bad), undefined, JSON.stringify(bad));
  }
});

test('parseStrictVersion: tính đúng công thức build x.y.z', () => {
  assert.equal(parseStrictVersion('1.1.0'), 1001000);
  assert.equal(parseStrictVersion('1.2.345'), 1002345);
  assert.equal(parseStrictVersion('0.0.0', true), 0);
  for (const bad of ['0.0.0', '01.2.0', '1.1000.0', '1.0.1000', '1.2', 'v1.2.0', '1.2.0\n']) {
    assert.throws(() => parseStrictVersion(bad), undefined, JSON.stringify(bad));
  }
});

test('verifyCandidateWorkflowRun: chỉ chấp nhận run thành công từ mobile-rn-release.yml trên main', () => {
  const res = verifyCandidateWorkflowRun({ repo: REPO, workflow: baseWorkflow, run: baseRun, artifacts: { artifacts: [baseArtifact] } });
  assert.deepEqual(res, {
    runId: String(baseRun.id),
    runAttempt: 1,
    headSha: COMMIT,
    artifactId: 555,
    artifactName: 'rn-signed-candidate-1.2.0',
    version: '1.2.0',
    build: 1002000
  });

  assert.throws(() => verifyCandidateWorkflowRun({ repo: 'other/repo', workflow: baseWorkflow, run: baseRun, artifacts: { artifacts: [baseArtifact] } }));
  assert.throws(() => verifyCandidateWorkflowRun({ repo: REPO, workflow: { ...baseWorkflow, state: 'disabled_manually' }, run: baseRun, artifacts: { artifacts: [baseArtifact] } }));
  for (const badRun of [
    { path: '.github/workflows/other.yml' },
    { workflow_id: 99 },
    { repository: { full_name: 'fork/CuTit' } },
    { head_repository: { full_name: 'fork/CuTit' } },
    { event: 'pull_request' },
    { head_branch: 'feature' },
    { status: 'in_progress', conclusion: null },
    { conclusion: 'failure' },
    { head_sha: 'not-sha' }
  ]) {
    assert.throws(() => verifyCandidateWorkflowRun({ repo: REPO, workflow: baseWorkflow, run: { ...baseRun, ...badRun }, artifacts: { artifacts: [baseArtifact] } }), JSON.stringify(badRun));
  }
  for (const badArts of [
    [],
    [{ ...baseArtifact, expired: true }],
    [baseArtifact, { ...baseArtifact, id: 556, name: 'rn-signed-candidate-1.2.1' }],
    [{ ...baseArtifact, name: 'rn-signed-candidate-bad' }],
    [{ ...baseArtifact, name: 'rn-unsigned' }]
  ]) {
    assert.throws(() => verifyCandidateWorkflowRun({ repo: REPO, workflow: baseWorkflow, run: baseRun, artifacts: { artifacts: badArts } }), JSON.stringify(badArts));
  }
});

test('verifyApksignerOutput: bắt buộc đúng 1 signer v2 khớp vân tay cố định', () => {
  assert.doesNotThrow(() => verifyApksignerOutput(okApksigner));
  assert.doesNotThrow(() => verifyApksignerOutput(okApksigner.replace('Signer #1', 'V2 Signer:')));
  for (const bad of [
    okApksigner.replace('Verifies', 'DOES NOT VERIFY'),
    okApksigner.replace('v2 scheme (APK Signature Scheme v2): true', 'v2 scheme (APK Signature Scheme v2): false'),
    okApksigner.replace('Number of signers: 1', 'Number of signers: 2'),
    okApksigner.replace(RELEASE_CERT_SHA256, '0'.repeat(64)),
    okApksigner + `\nSigner #2 certificate SHA-256 digest: ${RELEASE_CERT_SHA256}`
  ]) {
    assert.throws(() => verifyApksignerOutput(bad));
  }
});

test('verifyAapt2Badging: kiểm ID, build, version, SDK, không debuggable, đủ 2 ABI', () => {
  // aapt2 (build-tools 35.0.0) dùng minSdkVersion, còn aapt cũ dùng sdkVersion.
  assert.deepEqual(verifyAapt2Badging(okBadging, '1.2.0'), { build: 1002000, abis: ['arm64-v8a', 'x86_64'] });
  const legacyBadging = okBadging.replace("minSdkVersion:'24'", "sdkVersion:'24'");
  assert.deepEqual(verifyAapt2Badging(legacyBadging, '1.2.0'), { build: 1002000, abis: ['arm64-v8a', 'x86_64'] });
  for (const bad of [
    okBadging.replace(PACKAGE, PACKAGE + '.rn'),
    okBadging.replace('1002000', '1001000'),
    okBadging.replace('1.2.0', '1.1.0'),
    okBadging.replace("minSdkVersion:'24'", "minSdkVersion:'23'"),
    legacyBadging.replace("sdkVersion:'24'", "sdkVersion:'23'"),
    okBadging + "\nsdkVersion:'23'",
    okBadging.replace("minSdkVersion:'24'\n", ''),
    okBadging.replace("targetSdkVersion:'36'", "targetSdkVersion:'35'"),
    okBadging + '\napplication-debuggable',
    okBadging.replace("'x86_64'", ''),
    okBadging.replace("'x86_64'", "'armeabi-v7a'")
  ]) {
    assert.throws(() => verifyAapt2Badging(bad, '1.2.0'));
  }
});

test('verifyCandidateManifest và buildRnReleaseReceipt khớp đúng schema rn-release.json', () => {
  assert.equal(verifyCandidateManifest(baseCandidate, '1.2.0'), baseCandidate);
  for (const over of [
    { kind: 'rn-release' },
    { applicationId: 'vn.edu.uit.becutit.rn' },
    { releaseProfile: 'migration-fixture' },
    { build: 1002001 },
    { minAndroid: '6.0' },
    { targetSdk: 35 },
    { abis: ['arm64-v8a'] },
    { signerSha256: 'f'.repeat(64) },
    { sourceCommit: 'short' },
    { sha256: 'bad' },
    { bytes: 0 }
  ]) {
    assert.throws(() => verifyCandidateManifest({ ...baseCandidate, ...over }, '1.2.0'), JSON.stringify(over));
  }

  const receipt = buildRnReleaseReceipt(baseCandidate);
  const existingSchemaKeys = Object.keys(JSON.parse(readFileSync(new URL('../../landing/rn-release.json', import.meta.url), 'utf8')));
  assert.deepEqual(Object.keys(receipt), existingSchemaKeys);
  const legacy = JSON.parse(readFileSync(new URL('../../landing/legacy-apk-release.json', import.meta.url), 'utf8'));
  assert.doesNotThrow(() => validateReleasePair(receipt, legacy));
});

test('checkLiveVersionGate: đòi build cao hơn cả apk và rn, cho phép resume nếu cùng bản + cùng SHA', () => {
  const receipt = buildRnReleaseReceipt(baseCandidate);
  const older = { apk: chan('1.1.0', 1001000), rn: chan('1.1.0', 1001000) };
  assert.deepEqual(checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: older }), { action: 'release', resume: false });

  const noRn = { apk: chan('1.0.104', 1000104) };
  assert.deepEqual(checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: noRn }), { action: 'release', resume: false });

  const same = { apk: chan('1.2.0', 1002000), rn: chan('1.2.0', 1002000) };
  assert.deepEqual(checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: same, liveRnReceipt: receipt }), { action: 'resume', resume: true });

  // Cùng bản nhưng thiếu receipt live hoặc lệch SHA-256 -> dừng
  assert.throws(() => checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: same, liveRnReceipt: null }));
  assert.throws(() => checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: same, liveRnReceipt: { ...receipt, sha256: 'b'.repeat(64) } }));
  // Thấp hơn apk hoặc rn -> dừng
  assert.throws(() => checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: { apk: chan('1.2.1', 1002001), rn: chan('1.1.0', 1001000) } }));
  assert.throws(() => checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: { apk: chan('1.1.0', 1001000), rn: chan('1.2.1', 1002001) } }));
  // rn: null là manifest hỏng
  assert.throws(() => checkLiveVersionGate({ version: '1.2.0', build: 1002000, candidate: baseCandidate, live: { apk: chan('1.1.0', 1001000), rn: null } }));
});

test('evaluateExistingRelease: chưa có = missing, đã bất biến khớp = immutable_match, còn lại ném lỗi', () => {
  const receipt = buildRnReleaseReceipt(baseCandidate);
  const asset = { name: 'becutit-rn-1.2.0.apk', browser_download_url: receipt.url, size: receipt.bytes, digest: `sha256:${receipt.sha256}`, state: 'uploaded' };
  const release = { tag_name: 'rn-v1.2.0', draft: false, prerelease: false, immutable: true, assets: [asset] };

  assert.deepEqual(evaluateExistingRelease(receipt, []), { state: 'missing' });
  assert.equal(evaluateExistingRelease(receipt, [release]).state, 'immutable_match');
  assert.throws(() => evaluateExistingRelease(receipt, [release, release]));
  for (const bad of [
    { draft: true },
    { immutable: false },
    { prerelease: true },
    { assets: [] },
    { assets: [{ ...asset, digest: 'sha256:' + 'f'.repeat(64) }] },
    { assets: [{ ...asset, size: 1 }] }
  ]) {
    assert.throws(() => evaluateExistingRelease(receipt, [{ ...release, ...bad }]), JSON.stringify(bad));
  }
});

test('buildComparePrUrl và buildReceiptPrBody: đường tay giữ câu chữ cũ, đường tự động ghi rõ chưa thử máy thật', () => {
  const manualUrl = buildComparePrUrl({ branch: 'phat-hanh/rn-v1.2.0', version: '1.2.0', sha256: APK_SHA, bytes: APK_BYTES.length, sourceCommit: COMMIT });
  const parsed = new URL(manualUrl);
  assert.equal(parsed.origin, 'https://github.com');
  assert.equal(parsed.pathname, `/${REPO}/compare/main...phat-hanh/rn-v1.2.0`);
  assert.equal(parsed.searchParams.get('quick_pull'), '1');
  assert.match(parsed.searchParams.get('title') ?? '', /1\.2\.0/);
  const manualBody = parsed.searchParams.get('body') ?? '';
  assert.match(manualBody, new RegExp(APK_SHA));
  assert.match(manualBody, /Không tự gộp\./);
  assert.doesNotMatch(manualBody, /Chưa thử trên máy thật/);

  const autoUrl = buildComparePrUrl({ branch: 'phat-hanh/rn-v1.2.0', version: '1.2.0', sha256: APK_SHA, bytes: APK_BYTES.length, sourceCommit: COMMIT, tuDong: true });
  const autoBody = new URL(autoUrl).searchParams.get('body') ?? '';
  assert.match(autoBody, /Chưa thử trên máy thật/);
  assert.match(autoBody, new RegExp(APK_SHA));
  assert.doesNotMatch(autoBody, /Không tự gộp/);
  assert.equal(buildReceiptPrBody({ version: '1.2.0', sha256: APK_SHA, bytes: APK_BYTES.length, sourceCommit: COMMIT, tuDong: true }), autoBody);
});

test('verifyCandidateApk: kiểm đúng tệp, SHA-256, bytes, apksigner và aapt2 (mock công cụ SDK)', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cutit-gate-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const apkName = 'becutit-rn-1.2.0.apk';
  const apkPath = join(dir, apkName);
  writeFileSync(apkPath, APK_BYTES);
  writeFileSync(join(dir, 'rn-candidate.json'), JSON.stringify(baseCandidate));
  const tools = { java: 'java', signer: '/sdk/apksigner.jar', aapt2: '/sdk/aapt2' };

  const mock = t.mock.method(childProcess, 'execFileSync', (cmd, args, opts) => {
    assert.notEqual(opts?.shell, true);
    const name = basename(cmd);
    if (name === 'java') return okApksigner;
    if (name === 'aapt2') {
      assert.deepEqual(args.slice(0, 2), ['dump', 'badging']);
      return okBadging;
    }
    throw new Error(`unexpected tool: ${cmd}`);
  });

  const ok = await verifyCandidateApk({ dir, expectedVersion: '1.2.0', tools });
  assert.equal(ok.receipt.version, '1.2.0');
  assert.equal(ok.receipt.sha256, APK_SHA);
  assert.equal(mock.mock.callCount(), 2);

  // Tệp bị đổi SHA-256 -> từ chối
  writeFileSync(apkPath, Buffer.from('tampered-rn-apk-content-!!'));
  await assert.rejects(() => verifyCandidateApk({ dir, expectedVersion: '1.2.0', tools }), /SHA-256/);

  // Dư thêm APK khác -> từ chối
  writeFileSync(apkPath, APK_BYTES);
  writeFileSync(join(dir, 'extra.apk'), 'x');
  await assert.rejects(() => verifyCandidateApk({ dir, expectedVersion: '1.2.0', tools }), /đúng một APK/);
});
