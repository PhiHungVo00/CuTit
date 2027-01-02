/**
 * Cổng kiểm và chuẩn bị biên nhận phát hành React Native Android cho workflow `phat-hanh-rn.yml`
 * (dùng chung cho đường bấm tay `workflow_dispatch` và đường tự động `workflow_call` với `tu_dong=true`).
 * Không đọc keystore, không ký APK, không in bí mật. Chỉ kiểm tra artifact ứng viên đã ký và dữ liệu công khai.
 * Dùng lại `versionToBuild` (version.mjs), `validateReleasePair` và `verifyImmutableRelease` (release-plan.mjs).
 */
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { validateReleasePair, verifyImmutableRelease } from './release-plan.mjs';
import { versionToBuild } from './version.mjs';

export const REPO = 'PhiHungVo00/CuTit';
export const PACKAGE = 'vn.edu.uit.becutit';
export const MOBILE_RELEASE_WORKFLOW = '.github/workflows/mobile-rn-release.yml';
// Vân tay CÔNG KHAI của chứng chỉ phát hành (đã kiểm trên bản Capacitor 1.0.70 và RN 1.1.0).
export const RELEASE_CERT_SHA256 = 'a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d';
export const REQUIRED_ABIS = ['arm64-v8a', 'x86_64'];
export const MAX_APK_BYTES = 2_147_483_647;
export const ARTIFACT_PREFIX = 'rn-signed-candidate-';

const HEX40 = /^[0-9a-f]{40}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const STRICT_SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const positiveInt = (n) => Number.isSafeInteger(n) && n > 0;
const apkDownloadUrl = (v) => `https://github.com/${REPO}/releases/download/rn-v${v}/becutit-rn-${v}.apk`;

export function parseRunId(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[1-9][0-9]*$/.test(s)) throw new Error('candidate_run_id phải là chuỗi chữ số dương hợp lệ.');
  const n = Number(s);
  if (!Number.isSafeInteger(n) || String(n) !== s) throw new Error('candidate_run_id vượt giới hạn số nguyên an toàn.');
  return s;
}

export function parseStrictVersion(version, allowZero = false) {
  if (typeof version !== 'string' || version.length > 24 || !STRICT_SEMVER.test(version)) {
    throw new Error(`Phiên bản RN không đúng dạng x.y.z: ${JSON.stringify(version)}`);
  }
  const build = versionToBuild(version);
  if (!allowZero && build < 1) throw new Error('Phiên bản RN phải lớn hơn 0.0.0.');
  return build;
}

/**
 * Xác nhận run ứng viên đến đúng từ `mobile-rn-release.yml` của repo này,
 * sự kiện workflow_dispatch trên nhánh main, kết luận success,
 * và có đúng một artifact `rn-signed-candidate-<version>` chưa hết hạn.
 */
export function verifyCandidateWorkflowRun({ repo, workflow, run, artifacts }) {
  if (repo !== REPO) throw new Error(`Repo không hợp lệ: ${repo}`);
  if (!workflow || workflow.path !== MOBILE_RELEASE_WORKFLOW || !positiveInt(workflow.id) || workflow.state !== 'active') {
    throw new Error('Workflow nguồn không phải mobile-rn-release.yml đang hoạt động.');
  }
  if (!run || !positiveInt(run.id) || run.path !== MOBILE_RELEASE_WORKFLOW || run.workflow_id !== workflow.id) {
    throw new Error('Run không thuộc workflow mobile-rn-release.yml của repo này.');
  }
  if (run.repository?.full_name !== REPO || run.head_repository?.full_name !== REPO) {
    throw new Error('Run không thuộc đúng repo nguồn PhiHungVo00/CuTit.');
  }
  if (run.event !== 'workflow_dispatch') throw new Error(`Run phải chạy bằng workflow_dispatch (nhận: ${run.event}).`);
  if (run.head_branch !== 'main') throw new Error(`Run phải chạy trên nhánh main (nhận: ${run.head_branch}).`);
  if (run.status !== 'completed' || run.conclusion !== 'success') {
    throw new Error(`Run ứng viên chưa hoàn tất thành công (status=${run.status}, conclusion=${run.conclusion}).`);
  }
  if (!HEX40.test(run.head_sha ?? '')) throw new Error('head_sha của run không hợp lệ.');

  const list = artifacts?.artifacts;
  if (!Array.isArray(list)) throw new Error('Không đọc được danh sách artifact của run ứng viên.');
  const matches = list.filter((a) => typeof a?.name === 'string' && a.name.startsWith(ARTIFACT_PREFIX) && a.expired === false);
  if (matches.length !== 1) {
    throw new Error(`Cần đúng 1 artifact ${ARTIFACT_PREFIX}<version> chưa hết hạn (tìm thấy: ${matches.length}).`);
  }
  const artifact = matches[0];
  if (!positiveInt(artifact.id)) throw new Error('ID artifact ứng viên không hợp lệ.');
  const version = artifact.name.slice(ARTIFACT_PREFIX.length);
  const build = parseStrictVersion(version);
  return {
    runId: String(run.id),
    runAttempt: positiveInt(run.run_attempt) ? run.run_attempt : 1,
    headSha: run.head_sha,
    artifactId: artifact.id,
    artifactName: artifact.name,
    version,
    build
  };
}

/** Kiểm đầu ra `apksigner verify --verbose --print-certs` với vân tay chứng chỉ phát hành cố định. */
export function verifyApksignerOutput(output) {
  if (typeof output !== 'string' || !/^Verifies\r?$/m.test(output)) {
    throw new Error('apksigner không xác nhận chữ ký hợp lệ (thiếu Verifies).');
  }
  if (!/^Verified using v2 scheme .*: true\r?$/m.test(output)) {
    throw new Error('APK không được xác minh bằng APK Signature Scheme v2.');
  }
  if (!/^Number of signers: 1\r?$/m.test(output)) {
    throw new Error('APK phải có đúng 1 signer.');
  }
  const allDigests = [...output.matchAll(/certificate SHA-256 digest:\s*([a-f0-9]{64})/gi)];
  const matched = [...output.matchAll(/^(?:Signer #1|V2 Signer:|V3\.0 Signer:) certificate SHA-256 digest: ([a-f0-9]{64})\r?$/gim)];
  if (allDigests.length !== 1 || matched.length !== 1 || matched[0][1].toLowerCase() !== RELEASE_CERT_SHA256) {
    throw new Error('Chứng chỉ ký APK không khớp vân tay phát hành cố định.');
  }
}

/** Kiểm đầu ra `aapt2 dump badging`: ID, versionCode, versionName, SDK, không debuggable, đủ 2 ABI. */
export function verifyAapt2Badging(output, version) {
  const build = parseStrictVersion(version);
  if (typeof output !== 'string') throw new Error('Thiếu đầu ra aapt2 dump badging.');
  const pkg = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(output);
  if (!pkg || pkg[1] !== PACKAGE || pkg[2] !== String(build) || pkg[3] !== version) {
    throw new Error('Sai applicationId, versionCode hoặc versionName trong APK.');
  }
  // aapt2 (build-tools 35+) in `minSdkVersion:'24'`, còn aapt cũ in `sdkVersion:'24'`.
  const minSdks = [...output.matchAll(/^(?:minSdkVersion|sdkVersion):'([^']*)'\r?$/gm)];
  if (minSdks.length === 0 || !minSdks.every((m) => m[1] === '24') || !/^targetSdkVersion:'36'\r?$/m.test(output)) {
    throw new Error('minSdkVersion hoặc targetSdkVersion của APK RN không đúng (cần 24 và 36).');
  }
  if (/^application-debuggable\b/m.test(output)) {
    throw new Error('APK RN không được bật debuggable.');
  }
  const native = /^native-code: (.+)$/m.exec(output);
  const abis = native ? [...native[1].matchAll(/'([^']+)'/g)].map((m) => m[1]) : [];
  if (abis.length !== REQUIRED_ABIS.length || !REQUIRED_ABIS.every((abi) => abis.includes(abi))) {
    throw new Error('APK RN phải chứa đúng hai ABI: arm64-v8a và x86_64.');
  }
  return { build, abis: [...REQUIRED_ABIS] };
}

/** Kiểm cấu trúc và giá trị `rn-candidate.json`. */
export function verifyCandidateManifest(candidate, expectedVersion) {
  const build = parseStrictVersion(expectedVersion);
  if (!candidate || typeof candidate !== 'object') throw new Error('rn-candidate.json không hợp lệ.');
  if (candidate.kind !== 'rn-candidate') throw new Error('rn-candidate.json sai kind.');
  if (candidate.applicationId !== PACKAGE) throw new Error('rn-candidate.json sai applicationId.');
  if (candidate.releaseProfile !== 'production') throw new Error('rn-candidate.json không phải production.');
  if (candidate.version !== expectedVersion || candidate.build !== build) {
    throw new Error('rn-candidate.json sai version hoặc build so với công thức versionCode.');
  }
  if (candidate.minAndroid !== '7.0' || candidate.targetSdk !== 36) {
    throw new Error('rn-candidate.json sai minAndroid hoặc targetSdk.');
  }
  if (!Array.isArray(candidate.abis) || candidate.abis.length !== REQUIRED_ABIS.length ||
      !REQUIRED_ABIS.every((abi) => candidate.abis.includes(abi))) {
    throw new Error('rn-candidate.json phải có đúng hai ABI: arm64-v8a và x86_64.');
  }
  if (candidate.signerSha256 !== RELEASE_CERT_SHA256) {
    throw new Error('rn-candidate.json sai vân tay chứng chỉ ký.');
  }
  if (!HEX40.test(candidate.sourceCommit ?? '')) {
    throw new Error('rn-candidate.json thiếu sourceCommit 40 ký tự hex.');
  }
  if (!HEX64.test(candidate.sha256 ?? '')) {
    throw new Error('rn-candidate.json sai sha256.');
  }
  if (!Number.isSafeInteger(candidate.bytes) || candidate.bytes < 1 || candidate.bytes > MAX_APK_BYTES) {
    throw new Error('rn-candidate.json sai bytes.');
  }
  return candidate;
}

/** Tạo biên nhận `apps/landing/rn-release.json` đúng schema hiện hữu. */
export function buildRnReleaseReceipt(candidate) {
  const c = verifyCandidateManifest(candidate, candidate?.version);
  return {
    kind: 'rn-release',
    version: c.version,
    build: c.build,
    url: apkDownloadUrl(c.version),
    bytes: c.bytes,
    sha256: c.sha256,
    minAndroid: c.minAndroid,
    applicationId: c.applicationId,
    releaseProfile: c.releaseProfile,
    sourceCommit: c.sourceCommit,
    targetSdk: c.targetSdk,
    abis: [...REQUIRED_ABIS],
    signerSha256: c.signerSha256
  };
}

/** So sánh ứng viên với `app-versions.json` công khai (và `rn-release.json` công khai nếu đang resume cùng bản). */
export function checkLiveVersionGate({ version, build, candidate, live, liveRnReceipt = null }) {
  const expectedBuild = parseStrictVersion(version);
  if (build !== expectedBuild) throw new Error('build không khớp công thức versionCode.');
  if (!live || typeof live !== 'object' || !live.apk) throw new Error('Manifest live thiếu kênh apk.');
  const channels = live.rn === undefined ? ['apk'] : ['apk', 'rn'];
  let maxLive = 0;
  for (const name of channels) {
    const ch = live[name];
    if (!ch || typeof ch !== 'object' || !Number.isSafeInteger(ch.latestBuild) || ch.latestBuild < 0 ||
        parseStrictVersion(ch.latestVersion, true) !== ch.latestBuild) {
      throw new Error(`Manifest live có kênh ${name} không hợp lệ.`);
    }
    if (ch.latestBuild > maxLive) maxLive = ch.latestBuild;
  }

  if (build > maxLive) return { action: 'release', resume: false };

  const allSame = channels.every((name) => live[name].latestBuild === build && live[name].latestVersion === version);
  if (allSame && liveRnReceipt) {
    const expected = buildRnReleaseReceipt(candidate);
    const sameReceipt =
      liveRnReceipt.kind === expected.kind &&
      liveRnReceipt.version === expected.version &&
      liveRnReceipt.build === expected.build &&
      liveRnReceipt.url === expected.url &&
      liveRnReceipt.bytes === expected.bytes &&
      liveRnReceipt.sha256 === expected.sha256 &&
      liveRnReceipt.minAndroid === expected.minAndroid &&
      liveRnReceipt.applicationId === expected.applicationId &&
      liveRnReceipt.releaseProfile === expected.releaseProfile &&
      liveRnReceipt.sourceCommit === expected.sourceCommit &&
      liveRnReceipt.targetSdk === expected.targetSdk &&
      Array.isArray(liveRnReceipt.abis) &&
      liveRnReceipt.abis.length === REQUIRED_ABIS.length &&
      REQUIRED_ABIS.every((abi) => liveRnReceipt.abis.includes(abi)) &&
      liveRnReceipt.signerSha256 === expected.signerSha256;
    if (sameReceipt) return { action: 'resume', resume: true };
    throw new Error(`Phiên bản ${version} đã phát hành nhưng biên nhận/SHA-256 khác ứng viên.`);
  }
  throw new Error(`Build ${build} (${version}) không cao hơn bản đang phát hành (${maxLive}).`);
}

function findAndroidTools() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Cần ANDROID_HOME hoặc ANDROID_SDK_ROOT.');
  const exe = process.platform === 'win32' ? '.exe' : '';
  const bt = join(sdk, 'build-tools', process.env.BECUTIT_BUILD_TOOLS || '35.0.0');
  const aapt2 = join(bt, 'aapt2' + exe);
  const signer = ['lib', ''].map((sub) => join(bt, sub, 'apksigner.jar')).find((p) => existsSync(p));
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', 'java' + exe) : 'java' + exe;
  if (!existsSync(aapt2) || !signer) {
    throw new Error(`Thiếu aapt2 hoặc apksigner.jar trong ${bt}.`);
  }
  return { aapt2, signer, java };
}

function execQuiet(tool, args) {
  try {
    return childProcess.execFileSync(tool, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
      timeout: 120_000,
      windowsHide: true
    });
  } catch {
    throw new Error(`Không kiểm được APK bằng ${basename(tool)}.`);
  }
}

export async function sha256File(filePath) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(filePath)) hash.update(chunk);
  return hash.digest('hex');
}

/** Kiểm toàn diện APK ứng viên trên đĩa so với `rn-candidate.json`, chữ ký và `aapt2`. */
export async function verifyCandidateApk({ dir, expectedVersion, tools = findAndroidTools() }) {
  const expectedApkName = `becutit-rn-${expectedVersion}.apk`;
  const entries = readdirSync(dir);
  const apks = entries.filter((f) => f.toLowerCase().endsWith('.apk'));
  if (apks.length !== 1 || apks[0] !== expectedApkName) {
    throw new Error(`Artifact phải chứa đúng một APK tên ${expectedApkName} (tìm thấy: ${apks.join(', ') || 'không có'}).`);
  }
  const candidatePath = join(dir, 'rn-candidate.json');
  if (!existsSync(candidatePath)) throw new Error('Artifact thiếu rn-candidate.json.');
  const candidate = verifyCandidateManifest(JSON.parse(readFileSync(candidatePath, 'utf8')), expectedVersion);
  const originalApk = join(dir, expectedApkName);
  const sizeBytes = statSync(originalApk).size;
  if (sizeBytes !== candidate.bytes) {
    throw new Error(`Kích thước APK không khớp rn-candidate.json (${sizeBytes} != ${candidate.bytes}).`);
  }

  // Kiểm trên bản sao tạm để tránh thay đổi tệp giữa lúc kiểm và lúc băm.
  const tmp = mkdtempSync(join(tmpdir(), 'cutit-rn-release-gate-'));
  const copy = join(tmp, expectedApkName);
  try {
    copyFileSync(originalApk, copy);
    if (statSync(copy).size !== sizeBytes) throw new Error('APK thay đổi trong lúc sao chép.');
    const sha256 = await sha256File(copy);
    if (sha256 !== candidate.sha256) {
      throw new Error(`SHA-256 APK không khớp rn-candidate.json (thực: ${sha256}, mong: ${candidate.sha256}).`);
    }
    const sigOut = execQuiet(tools.java, ['-jar', tools.signer, 'verify', '--verbose', '--print-certs', copy]);
    verifyApksignerOutput(sigOut);
    const badgingOut = execQuiet(tools.aapt2, ['dump', 'badging', copy]);
    verifyAapt2Badging(badgingOut, expectedVersion);
    if (statSync(originalApk).size !== sizeBytes || (await sha256File(originalApk)) !== sha256) {
      throw new Error('APK gốc thay đổi trong lúc kiểm.');
    }
    return { apkPath: originalApk, candidate, receipt: buildRnReleaseReceipt(candidate) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Kiểm danh sách GitHub Release (kể cả draft) cho tag `rn-v<version>`.
 * - Không tồn tại -> `{ state: 'missing' }`.
 * - Đã tồn tại, bất biến, đúng SHA/size/URL -> `{ state: 'immutable_match', release }`.
 * - Tồn tại nhưng khác SHA/size, còn draft hoặc không bất biến -> ném lỗi.
 */
export function evaluateExistingRelease(rnReceipt, releases) {
  if (!Array.isArray(releases)) throw new Error('Danh sách GitHub Release không hợp lệ.');
  const tag = `rn-v${rnReceipt.version}`;
  const matches = releases.filter((r) => r?.tag_name === tag);
  if (matches.length === 0) return { state: 'missing' };
  if (matches.length > 1) throw new Error(`Có nhiều hơn một GitHub Release mang tag ${tag}.`);
  const release = matches[0];
  verifyImmutableRelease(rnReceipt, release);
  return { state: 'immutable_match', release };
}

/** Tạo nội dung mô tả PR biên nhận (dùng chung cho link `quick_pull=1` và bước mở PR bằng GitHub App). */
export function buildReceiptPrBody({ version, sha256, bytes, sourceCommit, tuDong = false }) {
  const lines = [
    `Cập nhật biên nhận \`apps/landing/rn-release.json\` cho bản React Native Android **${version}**.`,
    '',
    `- Release bất biến: \`rn-v${version}\``,
    `- Source commit: \`${sourceCommit}\``,
    `- APK SHA-256: \`${sha256}\``,
    `- Kích thước: ${bytes} byte`,
    '- Giữ nguyên `apps/landing/legacy-apk-release.json`.'
  ];
  if (tuDong) {
    lines.push(
      '- **Chưa thử trên máy thật** (phát hành tự động sau khi đủ cổng CI, giả lập, fixture và kiểm chữ ký).',
      '',
      'Chờ CI `verify` xanh rồi gộp (tự gộp qua GitHub App nếu đã cấu hình; `main` vẫn bắt buộc `verify` xanh).'
    );
  } else {
    lines.push('', 'Chờ CI `verify` xanh rồi chủ dự án duyệt gộp. Không tự gộp.');
  }
  return lines.join('\n');
}

/** Tạo link mở PR 1 cú nhấp (`quick_pull=1`) kèm tiêu đề và mô tả. */
export function buildComparePrUrl({ repo = REPO, branch, version, sha256, bytes, sourceCommit, tuDong = false }) {
  const encodedBranch = branch.split('/').map(encodeURIComponent).join('/');
  const url = new URL(`https://github.com/${repo}/compare/main...${encodedBranch}`);
  url.searchParams.set('quick_pull', '1');
  url.searchParams.set('title', `Phát hành RN Android ${version}`);
  url.searchParams.set('body', buildReceiptPrBody({ version, sha256, bytes, sourceCommit, tuDong }));
  return url.toString();
}

function readGhJson(apiPath, extraArgs = []) {
  try {
    const out = childProcess.execFileSync('gh', ['api', ...extraArgs, apiPath], {
      encoding: 'utf8',
      maxBuffer: 16 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
    return JSON.parse(out);
  } catch {
    throw new Error(`Không gọi được GitHub API: ${apiPath}`);
  }
}

if (import.meta.main === undefined) throw new Error('Cần Node.js 24.2+ để chạy rn-release-gate.');
if (import.meta.main) {
  const { values: a, positionals: [cmd] } = parseArgs({
    allowPositionals: true,
    options: {
      'run-id': { type: 'string' },
      repo: { type: 'string', default: REPO },
      out: { type: 'string' },
      dir: { type: 'string' },
      version: { type: 'string' },
      live: { type: 'string' },
      'live-rn': { type: 'string' },
      'out-receipt': { type: 'string' },
      'out-meta': { type: 'string' },
      apk: { type: 'string' },
      receipt: { type: 'string' },
      releases: { type: 'string' },
      'expected-sha': { type: 'string' },
      'expected-bytes': { type: 'string' },
      branch: { type: 'string' },
      'tu-dong': { type: 'boolean', default: false },
      rn: { type: 'string' },
      legacy: { type: 'string' }
    }
  });

  if (cmd === 'verify-run') {
    const runId = parseRunId(a['run-id']);
    if (!a.out) throw new Error('Cần --out cho verify-run.');
    const base = `repos/${a.repo}/actions`;
    const workflow = readGhJson(`${base}/workflows/mobile-rn-release.yml`);
    const run = readGhJson(`${base}/runs/${runId}`);
    const artifacts = readGhJson(`${base}/runs/${runId}/artifacts?per_page=100`);
    const result = verifyCandidateWorkflowRun({ repo: a.repo, workflow, run, artifacts });
    writeFileSync(a.out, JSON.stringify(result, null, 2) + '\n');
    console.log(`Đã xác nhận run ${result.runId}: artifact ${result.artifactName} (version ${result.version}).`);
  } else if (cmd === 'verify-apk') {
    if (!a.dir || !a.version || !a.live || !a['out-receipt'] || !a['out-meta']) {
      throw new Error('Cần --dir, --version, --live, --out-receipt, --out-meta cho verify-apk.');
    }
    const verified = await verifyCandidateApk({ dir: a.dir, expectedVersion: a.version });
    const live = JSON.parse(readFileSync(a.live, 'utf8'));
    const liveRnReceipt = a['live-rn'] && existsSync(a['live-rn']) ? JSON.parse(readFileSync(a['live-rn'], 'utf8')) : null;
    const gate = checkLiveVersionGate({
      version: verified.receipt.version,
      build: verified.receipt.build,
      candidate: verified.candidate,
      live,
      liveRnReceipt
    });
    writeFileSync(a['out-receipt'], JSON.stringify(verified.receipt, null, 2) + '\n');
    writeFileSync(a['out-meta'], JSON.stringify({ ...verified.receipt, resume: gate.resume, action: gate.action }, null, 2) + '\n');
    console.log(`Đã kiểm APK RN ${verified.receipt.version} (${verified.receipt.bytes} byte, action=${gate.action}).`);
  } else if (cmd === 'check-existing-release') {
    if (!a.receipt || !a.releases) throw new Error('Cần --receipt và --releases.');
    const rnReceipt = JSON.parse(readFileSync(a.receipt, 'utf8'));
    const raw = JSON.parse(readFileSync(a.releases, 'utf8'));
    const list = Array.isArray(raw) && Array.isArray(raw[0]) ? raw.flat() : raw;
    const res = evaluateExistingRelease(rnReceipt, list);
    console.log(res.state);
  } else if (cmd === 'verify-local-artifact') {
    if (!a.apk || !a.receipt || !a['expected-sha'] || !a['expected-bytes']) {
      throw new Error('Cần --apk, --receipt, --expected-sha, --expected-bytes.');
    }
    const expectedBytes = Number(a['expected-bytes']);
    const receipt = JSON.parse(readFileSync(a.receipt, 'utf8'));
    const size = statSync(a.apk).size;
    const sha = await sha256File(a.apk);
    if (!Number.isSafeInteger(expectedBytes) || size !== expectedBytes || size !== receipt.bytes) {
      throw new Error(`Kích thước artifact không khớp (thực: ${size}, mong: ${expectedBytes}).`);
    }
    if (!HEX64.test(a['expected-sha']) || sha !== a['expected-sha'] || sha !== receipt.sha256) {
      throw new Error('SHA-256 artifact không khớp giá trị đã kiểm ở job kiem.');
    }
    console.log('Artifact đã kiểm khớp hoàn toàn.');
  } else if (cmd === 'compare-url') {
    if (!a.branch || !a.receipt) throw new Error('Cần --branch và --receipt.');
    const r = JSON.parse(readFileSync(a.receipt, 'utf8'));
    console.log(buildComparePrUrl({
      repo: a.repo,
      branch: a.branch,
      version: r.version,
      sha256: r.sha256,
      bytes: r.bytes,
      sourceCommit: r.sourceCommit,
      tuDong: a['tu-dong']
    }));
  } else if (cmd === 'pr-body') {
    if (!a.receipt) throw new Error('Cần --receipt.');
    const r = JSON.parse(readFileSync(a.receipt, 'utf8'));
    console.log(buildReceiptPrBody({
      version: r.version,
      sha256: r.sha256,
      bytes: r.bytes,
      sourceCommit: r.sourceCommit,
      tuDong: a['tu-dong']
    }));
  } else if (cmd === 'verify-pair') {
    if (!a.rn || !a.legacy) throw new Error('Cần --rn và --legacy.');
    const rn = JSON.parse(readFileSync(a.rn, 'utf8'));
    const legacy = JSON.parse(readFileSync(a.legacy, 'utf8'));
    validateReleasePair(rn, legacy);
    console.log(`Cặp biên nhận hợp lệ: RN ${rn.version} + legacy ${legacy.version}.`);
  } else {
    throw new Error('Lệnh không hợp lệ. Dùng: verify-run | verify-apk | check-existing-release | verify-local-artifact | compare-url | pr-body | verify-pair');
  }
}
