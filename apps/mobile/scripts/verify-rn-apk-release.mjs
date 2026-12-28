/**
 * Chốt kiểm APK React Native dùng để nâng cấp bản Capacitor cùng applicationId/chứng chỉ.
 * Không ký, không tải lên, không đọc keystore. Chỉ đọc APK đã ký và metadata công khai.
 * Android SDK: https://developer.android.com/tools/apksigner
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

export const PACKAGE = 'vn.edu.uit.becutit';
// Vân tay CÔNG KHAI đã kiểm trực tiếp bản Capacitor 1.0.70; phải cùng khóa để Android cài đè.
export const RELEASE_CERT_SHA256 = 'a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d';
const ABIS = ['arm64-v8a', 'x86_64'];
const MAX_BUILD = 2100000000n;
const MAX_APK_BYTES = 2 * 1024 ** 3;


const REPO = 'PhiHungVo00/CuTit';
const GATES = [
  { file: 'ci.yml', event:'push', job:'verify', steps:['Tổng hợp các bước bắt buộc'] },
  { file:'mobile-rn-apk.yml', event:'workflow_dispatch', job:'android-smoke', steps:['Kiểm thử Jest React Native với Gateway thử thật','Smoke React Native','Smoke gọi thoại'] },
  { file:'mobile-rn-ios.yml', event:'workflow_dispatch', job:'ios-smoke', steps:['Dựng app React Native và chạy đăng ký/đăng nhập thật'] },
  { file:'mobile-rn-migration.yml', event:'workflow_dispatch', job:'legacy-android-upgrade', steps:['Khởi động AVD riêng Android 35 và cài đè thật giữ dữ liệu'] }
];
const id = (n) => Number.isSafeInteger(n) && n > 0;
const exactCommit = (s) => typeof s === 'string' && /^[a-f0-9]{40}$/.test(s);
const passed = (r) => r?.status === 'completed' && r.conclusion === 'success';

export function verifyGateRun({ source, gate, workflow, run, jobs }) {
  const path = '.github/workflows/' + gate.file;
  if (!exactCommit(source) || workflow?.path !== path || !id(workflow.id) || workflow.state !== 'active' ||
      run?.path !== path || run.workflow_id !== workflow.id || !id(run.id) || !id(run.run_attempt) ||
      run.head_sha !== source || run.head_branch !== 'main' || run.event !== gate.event || !passed(run) ||
      run.repository?.full_name !== REPO || run.head_repository?.full_name !== REPO) throw new Error('Cổng workflow chưa đạt đúng SHA main: ' + gate.file);
  const matches = jobs?.jobs?.filter(j => j.name === gate.job);
  const j = matches?.[0];
  if (matches?.length !== 1 || !id(j.id) || j.run_id !== run.id || j.run_attempt !== run.run_attempt ||
      j.head_sha !== source || !passed(j) || !Array.isArray(j.steps) ||
      !gate.steps.every(name => j.steps.filter(s => s.name === name && passed(s)).length === 1 &&
        j.steps.filter(s => s.name === name).length === 1)) throw new Error('Cổng job/bước kiểm thực tế chưa đạt: ' + gate.file);
  return { path, event:gate.event, workflowId:workflow.id, runId:run.id, runAttempt:run.run_attempt, jobId:j.id };
}

/** Chọn lần chạy mới nhất của đúng workflow, main, SHA và event; không dùng kết quả cũ khi lần mới chưa đạt. */
export function collectGateEvidence(source, repo, readApi = (path) => {
  try {
    return JSON.parse(execFileSync('gh',['api',path],{encoding:'utf8',maxBuffer:8_000_000,stdio:['ignore','pipe','pipe']}));
  } catch { throw new Error('Không đọc được bằng chứng CI chính thức. Dừng ký.'); }
}) {
  if (repo !== REPO || !exactCommit(source)) throw new Error('Cần đúng repo và SHA main.');
  const result = [];
  for (const gate of GATES) {
    const base = `repos/${repo}/actions`;
    const workflow = readApi(`${base}/workflows/${gate.file}`);
    if (!id(workflow?.id)) throw new Error('Không tìm thấy workflow bắt buộc: ' + gate.file);
    const list = readApi(`${base}/workflows/${workflow.id}/runs?head_sha=${source}&branch=main&event=${gate.event}&per_page=100`);
    const candidates = list?.workflow_runs;
    if (!Array.isArray(candidates)) throw new Error('Không có danh sách workflow.');
    const latest = candidates.filter(r => r?.head_sha === source && r.head_branch === 'main' && r.event === gate.event)
      .sort((a,b) => b.run_number - a.run_number)[0];
    if (!id(latest?.id)) throw new Error('Thiếu lần chạy exact main: ' + gate.file);
    const run = readApi(`${base}/runs/${latest.id}`);
    if (run?.id !== latest.id || run.run_attempt !== latest.run_attempt) throw new Error('Workflow đã đổi attempt, chạy kiểm lại.');
    const jobs = readApi(`${base}/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`);
    const verified = verifyGateRun({source,gate,workflow,run,jobs});
    const final = readApi(`${base}/runs/${run.id}`);
    if (final?.run_attempt !== run.run_attempt || !passed(final)) throw new Error('Workflow đã chạy lại trong lúc xác minh.');
    result.push(verified);
  }
  return { sourceCommit:source, repository:repo, checks:result };
}

export function validateGateEvidence(evidence, source) {
  if (!exactCommit(source) || evidence?.sourceCommit !== source || evidence.repository !== REPO ||
      !Array.isArray(evidence.checks) || evidence.checks.length !== GATES.length) throw new Error('Thiếu bằng chứng 4 cổng ký.');
  for (const gate of GATES) {
    const matches = evidence.checks.filter(c => c.path === '.github/workflows/' + gate.file && c.event === gate.event);
    const c = matches[0];
    if (matches.length !== 1 || ![c.workflowId,c.runId,c.runAttempt,c.jobId].every(id)) throw new Error('Sai bằng chứng cổng ký: ' + gate.file);
  }
  return evidence;
}

export function versionToBuild(version, allowZero = false) {
  if (typeof version !== 'string' || version.length > 24 || version !== version.trim()) throw new Error('Sai phiên bản RN.');
  const match = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(version);
  if (!match) throw new Error('Phiên bản RN phải có dạng x.y.z.');
  const [x, y, z] = match.slice(1).map(BigInt);
  const build = x * 1000000n + y * 1000n + z;
  if (y > 999n || z > 999n || build > MAX_BUILD || (!allowZero && build === 0n)) throw new Error('Phiên bản RN vượt giới hạn Android.');
  return Number(build);
}

export function validateCandidateVersion(version, live) {
  const build = versionToBuild(version);
  const names = live?.rn === undefined ? ['apk'] : ['apk', 'rn'];
  for (const name of names) {
    const channel = live?.[name];
    if (!channel || !Number.isSafeInteger(channel.latestBuild) || channel.latestBuild < 0 ||
        versionToBuild(channel.latestVersion, true) !== channel.latestBuild) {
      throw new Error('Manifest công khai có phiên bản Android không hợp lệ.');
    }
    if (build <= channel.latestBuild) throw new Error('APK ứng viên không mới hơn bản Android đang phát hành.');
  }
  return build;
}

export function verifyCertificate(output) {
  const certs = [...output.matchAll(/^Signer #(\d+) certificate SHA-256 digest: ([a-f0-9]{64})\r?$/gim)];
  if (!/^Verifies\r?$/m.test(output) ||
      !/^Verified using v2 scheme .*: true\r?$/m.test(output) ||
      !/^Number of signers: 1\r?$/m.test(output) ||
      certs.length !== 1 || certs[0][1] !== '1' || certs[0][2].toLowerCase() !== RELEASE_CERT_SHA256) {
    throw new Error('APK không có chữ ký phát hành tin cậy đúng bản cũ.');
  }
}

export function verifyBadging(output, version) {
  const build = versionToBuild(version);
  const pkg = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(output);
  if (!pkg || pkg[1] !== PACKAGE || pkg[2] !== String(build) || pkg[3] !== version) {
    throw new Error('Sai package, versionCode hoặc versionName của APK RN production.');
  }
  if (!/^sdkVersion:'24'\r?$/m.test(output) || !/^targetSdkVersion:'36'\r?$/m.test(output) ||
      /^application-debuggable\b/m.test(output)) {
    throw new Error('APK RN có min/target SDK sai hoặc debuggable.');
  }
  const native = /^native-code: (.+)$/m.exec(output);
  const abis = native ? [...native[1].matchAll(/'([^']+)'/g)].map(m => m[1]) : [];
  if (abis.length !== ABIS.length || !ABIS.every(abi => abis.includes(abi))) throw new Error('APK RN không có đủ ABI arm64-v8a và x86_64.');
  return { build, abis };
}

export function verifyManifestXml(output) {
  // aapt XML binary: TYPE_INT_BOOLEAN 0x12, false 0x0; không chấp nhận giá trị thiếu/khác.
  for (const attr of ['usesCleartextTraffic', 'allowBackup']) {
    const line = new RegExp('^\\s*A: android:' + attr + '\\(0x[0-9a-f]+\\)=\\(type 0x12\\)0x0\\r?$', 'mi');
    if (!line.test(output)) throw new Error('APK RN không tắt rõ ràng cleartext/backup.');
  }
  if (/^\s*A: android:debuggable\(0x[0-9a-f]+\)=\(type 0x12\)0x(?!0\r?$)[0-9a-f]+\r?$/mi.test(output)) {
    throw new Error('APK RN debuggable.');
  }
}

export function verifyResources(output) {
  // Chỉ kiểm tên resource + giá trị profile; tuyệt đối không in nội dung Firebase.
  const lines = output.split(/\r?\n/);
  const profiles = lines.flatMap((line, index) =>
    /^\s*resource 0x[0-9a-f]+ \S+:string\/cutit_release_profile:/i.test(line)
      ? [lines[index + 1]?.trim()] : []);
  if (profiles.length !== 1 || !/^\(string(?:8|16)\) "production"$/.test(profiles[0] ?? '')) {
    throw new Error('APK chưa có profile production rõ ràng (hoặc là migration fixture).');
  }
  if (!lines.some(line => /^\s*resource 0x[0-9a-f]+ \S+:string\/google_app_id:/i.test(line))) {
    throw new Error('APK RN thiếu cấu hình Firebase.');
  }
}

export function verifyArchive(output) {
  const entries = output.split(/\r?\n/).filter(v => v && !v.endsWith('/'));
  const names = new Set(entries);
  if (names.size !== entries.length ||
      entries.some(v => v.startsWith('/') || v.includes('\\') || v.split('/').includes('..'))) {
    throw new Error('APK có cấu trúc ZIP không hợp lệ.');
  }
  if (!names.has('assets/index.android.bundle') || !names.has('assets/exercise.container.bundle') ||
      names.has('assets/capacitor.config.json') || names.has('assets/public/index.html')) {
    throw new Error('APK không mang RN bundle/remote nhúng hoặc là gói Web Capacitor.');
  }
  for (const abi of ABIS) {
    if (!names.has(`lib/${abi}/libreactnative.so`) ||
        !(names.has(`lib/${abi}/libhermes.so`) || names.has(`lib/${abi}/libhermesvm.so`))) {
      throw new Error('APK RN thiếu thư viện native hoặc Hermes cho ABI bắt buộc.');
    }
  }
}

function execQuiet(tool, args) {
  try {
    return execFileSync(tool, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  } catch {
    // aapt dump resources có cấu hình Firebase; không chuyển stdout/stderr/error object ra log.
    throw new Error('Không kiểm được APK bằng ' + basename(tool) + '.');
  }
}

function toolPaths() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Cần ANDROID_HOME hoặc ANDROID_SDK_ROOT.');
  const exe = process.platform === 'win32' ? '.exe' : '';
  const bt = join(sdk, 'build-tools', process.env.BECUTIT_BUILD_TOOLS || '35.0.0');
  const jdk = name => process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', name + exe) : name + exe;
  const tools = { aapt: join(bt, 'aapt' + exe), zipalign: join(bt, 'zipalign' + exe), signer: join(bt, 'lib', 'apksigner.jar'), java: jdk('java'), jar: jdk('jar') };
  if (![tools.aapt, tools.zipalign, tools.signer].every(existsSync)) throw new Error('Thiếu Android Build Tools đã chọn.');
  return tools;
}

function verifyPayload(apk, version, tools) {
  const info = verifyBadging(execQuiet(tools.aapt, ['dump', 'badging', apk]), version);
  verifyManifestXml(execQuiet(tools.aapt, ['dump', 'xmltree', apk, 'AndroidManifest.xml']));
  verifyResources(execQuiet(tools.aapt, ['dump', '--values', 'resources', apk]));
  verifyArchive(execQuiet(tools.jar, ['tf', apk]));
  execQuiet(tools.zipalign, ['-c', '-P', '16', '4', apk]);
  return info;
}

/** Chốt trước khi job ký nạp khóa: production đúng ID/profile, không nhận APK đã ký sẵn. */
export function verifyUnsignedApk({ apkPath, version, tools = toolPaths() }) {
  const apk = resolve(apkPath);
  const bytes = statSync(apk).size;
  if (basename(apk) !== 'app-release-unsigned.apk' || bytes < 1 || bytes >= MAX_APK_BYTES) {
    throw new Error('Cần đúng artifact unsigned của Gradle.');
  }
  const result = verifyPayload(apk, version, tools);
  let alreadySigned;
  try {
    execFileSync(tools.java, ['-jar', tools.signer, 'verify', apk], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    alreadySigned = true;
  } catch (err) {
    // Chỉ chấp nhận lỗi xác thực APK chưa ký; lỗi chạy công cụ/Java/IO không phải bằng chứng unsigned.
    const detail = String(err.stdout ?? '') + '\n' + String(err.stderr ?? '');
    if (err.status !== 1 || !/DOES NOT VERIFY|No signers|Missing META-INF\/MANIFEST\.MF/i.test(detail)) {
      throw new Error('Không xác minh được trạng thái unsigned.');
    }
    alreadySigned = false;
  }
  if (alreadySigned || /(?:^|\n)META-INF\/[^\n]*(?:\.RSA|\.DSA|\.EC|\.SF)(?:\r?\n|$)/i.test(execQuiet(tools.jar, ['tf', apk]))) {
    throw new Error('Không ký lại APK đã có chữ ký.');
  }
  return result;
}

async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

export async function verifySignedApk({ apkPath, version, sourceCommit, tools = toolPaths() }) {
  const original = resolve(apkPath);
  if (typeof sourceCommit !== 'string' || sourceCommit.length !== 40 || !/^[0-9a-f]{40}$/.test(sourceCommit) ||
      !/\.apk$/i.test(original) || /unsigned/i.test(basename(original))) {
    throw new Error('Cần APK đã ký và commit nguồn 40 ký tự.');
  }
  const sizeBytes = statSync(original).size;
  if (sizeBytes < 1 || sizeBytes >= MAX_APK_BYTES) throw new Error('Kích thước APK không hợp lệ.');
  // Kiểm một snapshot, rồi xác minh byte/hash tệp gốc vẫn đúng snapshot đã qua tất cả các cổng.
  const dir = mkdtempSync(join(tmpdir(), 'cutit-rn-verify-'));
  const apk = join(dir, 'candidate.apk');
  try {
    copyFileSync(original, apk);
    if (statSync(apk).size !== sizeBytes) throw new Error('APK thay đổi khi sao chép.');
    verifyCertificate(execQuiet(tools.java, ['-jar', tools.signer, 'verify', '--verbose', '--print-certs', apk]));
    const { build, abis } = verifyPayload(apk, version, tools);
    const sha256 = await digest(apk);
    if (statSync(original).size !== sizeBytes || await digest(original) !== sha256) throw new Error('APK thay đổi trong lúc kiểm.');
    return { kind: 'rn-candidate', sourceCommit, applicationId: PACKAGE, version, build, minAndroid: '7.0', targetSdk: 36,
      abis, releaseProfile: 'production', signerSha256: RELEASE_CERT_SHA256, bytes: sizeBytes, sha256 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  const { values: a } = parseArgs({ options: {
    plan: { type: 'boolean' }, 'unsigned-check': { type: 'boolean' }, apk: { type: 'string' }, version: { type: 'string' },
    commit: { type: 'string' }, live: { type: 'string' }, out: { type: 'string' },
    gates: { type: 'boolean' }, repo: { type: 'string' }, 'gate-evidence': { type: 'string' }
  } });
  if (a.gates) {
    if (!a.commit || !a.repo || !a.out || a.apk || a.version || a.live || a.plan || a['unsigned-check'] || a['gate-evidence']) throw new Error('Cần --gates --commit --repo --out.');
    const evidence = collectGateEvidence(a.commit, a.repo);
    writeFileSync(a.out, JSON.stringify(evidence,null,2)+'\n');
    console.log('Đã kiểm đúng SHA main: CI, Android, iOS, fixture cài đè.');
  } else {
    if (!a.version || !a.live) throw new Error('Cần --version và --live manifest công khai.');
    const build = validateCandidateVersion(a.version, JSON.parse(readFileSync(a.live, 'utf8')));
    if (a.plan) {
      if (a.apk || a.out || a['unsigned-check']) throw new Error('--plan không ghi APK hay manifest.');
      console.log(build);
    } else if (a['unsigned-check']) {
      if (!a.apk || a.out || a.commit) throw new Error('--unsigned-check chỉ đọc artifact trước ký.');
      verifyUnsignedApk({ apkPath: a.apk, version: a.version });
      console.log('Đã kiểm artifact RN production unsigned trước ký.');
    } else {
      if (!a.apk || !a.commit || !a.out || !a['gate-evidence']) throw new Error('Cần --apk, --commit, --out và --gate-evidence.');
      const gates = validateGateEvidence(JSON.parse(readFileSync(a['gate-evidence'],'utf8')), a.commit);
      const candidate = await verifySignedApk({ apkPath: a.apk, version: a.version, sourceCommit: a.commit });
      writeFileSync(a.out, JSON.stringify({...candidate, gateEvidence:gates}, null, 2) + '\n');
      console.log('Đã kiểm APK RN ứng viên đã ký; chưa đăng phát hành.');
    }
  }
}
