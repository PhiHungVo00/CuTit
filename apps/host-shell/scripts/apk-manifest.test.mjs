import { test } from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { verifyApkRelease } from './verify-apk-release.mjs';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join, basename } from 'node:path';
import { createHash } from 'node:crypto';
import { buildApkManifest, writeApkManifest } from './apk-manifest.mjs';
import { readAppVersion } from './version.mjs';

// Chỉ giả lập đầu ra Android SDK/JDK. Không dùng keystore, SDK hay ký thật trong unit test.
const pin = 'ab'.repeat(32);
const { version, build } = readAppVersion();
const okSigner = [
  'Verifies', 'Number of signers: 1', 'Signer #1 certificate DN: CN=Test release',
  'Signer #1 certificate SHA-256 digest: ' + pin
].join('\r\n');
const okAapt = [
  "package: name='vn.edu.uit.becutit' versionCode='" + build + "' versionName='" + version + "'",
  "uses-permission: name='android.permission.INTERNET'",
  "uses-permission: name='android.permission.REQUEST_INSTALL_PACKAGES'",
  "application: label='Bé Cu Tít' icon='res/test.png'"
].join('\r\n');
function fixture(t, { signer = okSigner, badging = okAapt, config, missing, onJar } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'apk kiểm '));
  const bt = join(dir, 'build-tools', '35.0.0');
  const sdk = process.env.ANDROID_HOME;
  const cert = process.env.BECUTIT_RELEASE_CERT_SHA256;
  t.after(() => {
    if (sdk === undefined) delete process.env.ANDROID_HOME; else process.env.ANDROID_HOME = sdk;
    if (cert === undefined) delete process.env.BECUTIT_RELEASE_CERT_SHA256; else process.env.BECUTIT_RELEASE_CERT_SHA256 = cert;
    rmSync(dir, { recursive: true, force: true });
  });
  process.env.ANDROID_HOME = dir;
  process.env.BECUTIT_RELEASE_CERT_SHA256 = pin.match(/../g).join(':').toUpperCase();
  mkdirSync(join(bt, 'lib'), { recursive: true });
  if (missing !== 'aapt') writeFileSync(join(bt, process.platform === 'win32' ? 'aapt.exe' : 'aapt'), '');
  if (missing !== 'apksigner') writeFileSync(join(bt, 'lib', 'apksigner.jar'), '');
  const calls = [];
  t.mock.method(childProcess, 'execFileSync', (cmd, args, options) => {
    const tool = basename(cmd).replace(/\.exe$/, '');
    calls.push(tool);
    assert.notEqual(options.shell, true);
    if (tool === 'java') {
      assert.deepEqual(args.slice(0, -1), ['-jar', join(bt, 'lib', 'apksigner.jar'), 'verify', '--verbose', '--print-certs']);
      if (signer instanceof Error) throw signer;
      return signer;
    }
    if (tool === 'aapt') {
      assert.deepEqual(args.slice(0, -1), ['dump', 'badging']);
      if (badging instanceof Error) throw badging;
      return badging;
    }
    assert.equal(tool, 'jar');
    onJar?.();
    assert.deepEqual([args[0], args[1], args.at(-1)], ['--extract', '--file', 'assets/capacitor.config.json']);
    if (config instanceof Error) throw config;
    mkdirSync(join(options.cwd, 'assets'));
    writeFileSync(join(options.cwd, 'assets/capacitor.config.json'), JSON.stringify(config ?? {
      android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
      plugins: { ApkUpdater: { allowedHosts: ['x.test'] } }
    }));
    return '';
  });
  const apkPath = join(dir, 'app-release.apk');
  writeFileSync(apkPath, 'pretend-apk-bytes');
  const out = join(dir, 'apk-release.json');
  const options = { apkPath, url: 'https://x.test/becutit.apk', version, minAndroid: '6.0', out, release: true };
  return { options, calls };
}

test('đúng chữ ký, tên gói, bản, flavor, cấu hình: ghi đủ năm trường; nhận pin SHA-256 có dấu hai chấm', (t) => {
  const { options, calls } = fixture(t);
  const result = writeApkManifest(options);
  assert.deepEqual(result, {
    version, url: options.url, bytes: 17, sha256: createHash('sha256').update('pretend-apk-bytes').digest('hex'), minAndroid: '6.0'
  });
  assert.deepEqual(JSON.parse(readFileSync(options.out, 'utf8')), result);
  assert.deepEqual(calls, ['java', 'aapt', 'jar']);
});

test('bản debug không ghi tệp và không gọi công cụ', (t) => {
  const { options, calls } = fixture(t);
  assert.equal(writeApkManifest({ ...options, release: false }), null);
  assert.equal(existsSync(options.out), false);
  assert.deepEqual(calls, []);
});

test('không chấp nhận nhãn chưa ký, kể cả với đường dẫn gọi tay', (t) => {
  const { options } = fixture(t);
  assert.throws(() => writeApkManifest({ ...options, apkPath: 'app-release-unsigned.apk' }), /chưa ký/);
  assert.equal(existsSync(options.out), false);
});

for (const [reason, changes] of [
  ['APK đổi tên nhưng apksigner báo lỗi', { signer: new Error('exit 1') }],
  ['lệnh verify không in kết quả', { signer: '' }],
  ['sai SHA-256 chứng chỉ', { signer: okSigner.replace(pin, 'cd'.repeat(32)) }],
  ['chỉ có SHA-256 của public key', { signer: okSigner.replace('certificate SHA-256', 'public key SHA-256') }],
  ['khóa Android Debug', { signer: okSigner.replace('CN=Test release', 'CN=Android Debug,O=Android,C=US') }],
  ['hai chứng chỉ ký', { signer: okSigner.replace('signers: 1', 'signers: 2') }],
  ['thiếu apksigner', { missing: 'apksigner' }],
  ['thiếu aapt', { missing: 'aapt' }],
  ['aapt lỗi', { badging: new Error('exit 1') }],
  ['aapt trả thiếu dữ liệu', { badging: '' }],
  ['debuggable dù ký chung', { badging: okAapt + '\r\napplication-debuggable' }],
  ['sai tên gói', { badging: okAapt.replace('vn.edu.uit.becutit', 'vn.edu.uit.test') }],
  ['sai versionCode', { badging: okAapt.replace("versionCode='" + build, "versionCode='1") }],
  ['sai versionName', { badging: okAapt.replace("versionName='" + version, "versionName='0.0.1") }],
  ['bản Play không ghi vào trang tải APK', { badging: okAapt.replace('REQUEST_INSTALL_PACKAGES', 'CAMERA') }],
  ['thiếu tệp Capacitor trong APK', { config: new Error('file not found') }],
  ['bật debug WebView', { config: { android: { allowMixedContent: false, webContentsDebuggingEnabled: true } } }],
  ['mixed content', { config: { android: { allowMixedContent: true, webContentsDebuggingEnabled: false } } }],
  ['thiếu danh sách host cập nhật', { config: { android: { allowMixedContent: false, webContentsDebuggingEnabled: false } } }]
]) {
  test(reason + ': không sinh mới, không ghi đè manifest tốt', (t) => {
    const { options } = fixture(t, changes);
    assert.throws(() => writeApkManifest(options));
    assert.equal(existsSync(options.out), false);
    writeFileSync(options.out, 'bản cũ');
    assert.throws(() => writeApkManifest(options));
    assert.equal(readFileSync(options.out, 'utf8'), 'bản cũ');
  });
}

test('thiếu hoặc sai dạng pin: dừng trước khi gọi SDK', (t) => {
  const { options, calls } = fixture(t);
  for (const value of ['', '00', 'ab'.repeat(20), 'gg'.repeat(32)]) {
    process.env.BECUTIT_RELEASE_CERT_SHA256 = value;
    assert.throws(() => buildApkManifest(options), /BECUTIT_RELEASE_CERT_SHA256/);
  }
  assert.deepEqual(calls, []);
});

test('không cho khai phiên bản khác bản đóng gói', (t) => {
  const { options } = fixture(t);
  assert.throws(() => buildApkManifest({ ...options, version: '0.1.0' }), /version/);
});

test('URL phải là HTTPS hợp lệ hoặc đường dẫn gốc cùng miền', (t) => {
  const { options } = fixture(t);
  for (const url of ['ftp://x', 'http://x', 'https://', '//x.test/a.apk', '/\\x.test/a.apk', 'https://a:b@x.test/a.apk']) {
    assert.throws(() => buildApkManifest({ ...options, url }), /url/);
  }
  assert.equal(buildApkManifest({ ...options, url: '/download/a.apk' }).url, '/download/a.apk');
});

test('Play không có quyền cài: chỉ kiểm được khi chọn đúng flavor', (t) => {
  const { options } = fixture(t, { badging: okAapt.replace('REQUEST_INSTALL_PACKAGES', 'CAMERA') });
  assert.equal(verifyApkRelease(options.apkPath, 'play').bytes, 17);
  assert.throws(() => verifyApkRelease(options.apkPath, 'apk'), /flavor/);
  assert.throws(() => verifyApkRelease(options.apkPath, 'other'), /flavor/);
  assert.equal(existsSync(options.out), false);
});

test('APK cài tay không được nhận là bản Play, chấp nhận pin hex thường', (t) => {
  const { options } = fixture(t);
  process.env.BECUTIT_RELEASE_CERT_SHA256 = pin;
  assert.throws(() => verifyApkRelease(options.apkPath, 'play'), /flavor/);
  assert.equal(verifyApkRelease(options.apkPath, 'apk').bytes, 17);
});

test('tệp gốc thay đổi trong khi kiểm: không xuất manifest', (t) => {
  const { options } = fixture(t, { onJar: () => writeFileSync(options.apkPath, 'đã đổi') });
  assert.throws(() => writeApkManifest(options), /đã thay đổi/);
  assert.equal(existsSync(options.out), false);
});

test('CLI không nhận cờ bỏ kiểm, thiếu pin, hoặc ghi từ --verify-only', (t) => {
  const { options } = fixture(t);
  const script = fileURLToPath(new URL('./apk-manifest.mjs', import.meta.url));
  const args = [script, '--apk', options.apkPath, '--url', options.url, '--out', options.out];
  for (const [extra, reason] of [
    [['--allow-unsigned-local'], /Unknown option/],
    [['--verify-only'], /không ghi manifest/],
    [[], /BECUTIT_RELEASE_CERT_SHA256/]
  ]) {
    const result = childProcess.spawnSync(process.execPath, [...args, ...extra], {
      env: { ...process.env, BECUTIT_RELEASE_CERT_SHA256: '' }, encoding: 'utf8', timeout: 10_000
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, reason);
    assert.equal(existsSync(options.out), false);
  }
});
