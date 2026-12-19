/**
 * Kiểm chính tệp APK trước khi báo build release thành công hoặc tạo manifest.
 * Không đọc keystore. SHA-256 của chứng chỉ phải do chủ phát hành cung cấp độc lập.
 * Tài liệu SDK: https://developer.android.com/tools/apksigner
 */
import childProcess from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { readAppVersion } from './version.mjs';

const exe = process.platform === 'win32' ? '.exe' : '';
function jdk(tool) {
  return process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', tool + exe) : tool + exe;
}

function buildTools() {
  const sdk = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT;
  if (!sdk) throw new Error('Cần ANDROID_HOME hoặc ANDROID_SDK_ROOT để kiểm APK.');
  const dir = join(sdk, 'build-tools');
  // Ghim phiên bản khi phát hành tự động: bản mới hơn có thể in chứng chỉ theo dạng khác
  const pinned = process.env.BECUTIT_BUILD_TOOLS?.trim();
  const versions = pinned ? [pinned] : readdirSync(dir).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  for (const version of versions) {
    const aapt = join(dir, version, 'aapt' + exe);
    // SDK Android: lib/apksigner.jar. Gói Debian: ngay cạnh aapt.
    const signer = ['lib', ''].map((sub) => join(dir, version, sub, 'apksigner.jar')).find((file) => existsSync(file));
    if (existsSync(aapt) && signer) return { aapt, signer };
  }
  throw new Error('Thiếu Android Build Tools có cả aapt và apksigner.jar.');
}

function run(file, args, cwd) {
  try {
    return childProcess.execFileSync(file, args, {
      cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000, windowsHide: true
    });
  } catch {
    throw new Error('Không kiểm được APK bằng ' + basename(file) + ' (JDK/Android SDK hoặc tệp APK lỗi).');
  }
}

function verifySigner(output, pin) {
  const certs = [...output.matchAll(/^Signer #(\d+) certificate SHA-256 digest: ([a-f0-9]{64})\r?$/gim)];
  if (!/^Verifies\r?$/m.test(output) || !/^Number of signers: 1\r?$/m.test(output) ||
      certs.length !== 1 || certs[0][1] !== '1' || certs[0][2].toLowerCase() !== pin) {
    // Vân tay chứng chỉ là thông tin công khai; in ra để biết sai khóa hay sai dạng đầu ra
    const seen = output.split(/\r?\n/).filter((l) => /^Verifies|^Number of signers|certificate SHA-256/i.test(l)).join(' | ');
    throw new Error('Không xác minh được đúng một chứng chỉ ký phát hành đã chỉ định. Đọc được: ' + (seen || '(không có)'));
  }
  const dn = /^Signer #1 certificate DN: (.+)$/m.exec(output);
  if (!dn || /CN\s*=\s*Android Debug\b/i.test(dn[1])) throw new Error('Chứng chỉ debug hoặc thiếu thông tin chứng chỉ.');
}

function verifyBadging(output, flavor) {
  const { version, build } = readAppVersion();
  const pkg = /^package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'/m.exec(output);
  if (!pkg || pkg[1] !== 'vn.edu.uit.becutit' || pkg[2] !== String(build) || pkg[3] !== version) {
    throw new Error('Sai applicationId, versionCode hoặc versionName trong APK.');
  }
  if (!/^application:/m.test(output) || /^application-debuggable\b/m.test(output)) {
    throw new Error('APK debuggable hoặc thiếu thông tin ứng dụng.');
  }
  const permissions = [...output.matchAll(/^uses-permission: name='([^']+)'/gm)].map((m) => m[1]);
  if (!permissions.includes('android.permission.INTERNET') ||
      permissions.includes('android.permission.REQUEST_INSTALL_PACKAGES') !== (flavor === 'apk')) {
    throw new Error('Quyền trong APK không đúng flavor ' + flavor + '.');
  }
}

function verifyWebView(apk, dir, flavor) {
  const asset = 'assets/capacitor.config.json';
  run(jdk('jar'), ['--extract', '--file', apk, asset], dir);
  const config = JSON.parse(readFileSync(join(dir, asset), 'utf8'));
  if (config.android?.allowMixedContent !== false || config.android?.webContentsDebuggingEnabled !== false) {
    throw new Error('APK phải tắt rõ ràng debug WebView và mixed content.');
  }
  const hosts = config.plugins?.ApkUpdater?.allowedHosts;
  if (flavor === 'apk' && (!Array.isArray(hosts) || !hosts.length || hosts.some((h) => typeof h !== 'string' || !h.trim()))) {
    throw new Error('APK cài tay thiếu danh sách host cập nhật.');
  }
}

export function verifyApkRelease(apkPath, flavor) {
  if (flavor !== 'apk' && flavor !== 'play') throw new Error('Cần flavor apk hoặc play.');
  if (/unsigned/i.test(basename(apkPath))) throw new Error('APK chưa ký; không thể phát hành.');
  const expected = process.env.BECUTIT_RELEASE_CERT_SHA256?.trim() ?? '';
  if (!/^(?:[0-9a-f]{64}|(?:[0-9a-f]{2}:){31}[0-9a-f]{2})$/i.test(expected)) {
    throw new Error('Cần BECUTIT_RELEASE_CERT_SHA256: SHA-256 chứng chỉ phát hành tin cậy (không phải SHA-256 tệp APK).');
  }
  const { aapt, signer } = buildTools();
  // Kiểm và băm cùng một bản sao, không dùng tệp metadata/badging bên ngoài làm bằng chứng.
  const dir = mkdtempSync(join(tmpdir(), 'becutit-release-'));
  try {
    const apk = join(dir, 'release.apk');
    copyFileSync(apkPath, apk);
    // Dùng JAR của apksigner trên cả Windows, không đưa đường dẫn qua cmd.exe hoặc .bat.
    const output = run(jdk('java'), ['-jar', signer, 'verify', '--verbose', '--print-certs', apk], dir);
    verifySigner(output, expected.replaceAll(':', '').toLowerCase());
    verifyBadging(run(aapt, ['dump', 'badging', apk], dir), flavor);
    verifyWebView(apk, dir, flavor);
    const bytes = readFileSync(apk);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (!bytes.length || sha256 !== createHash('sha256').update(readFileSync(apkPath)).digest('hex')) {
      throw new Error('Tệp APK rỗng hoặc đã thay đổi trong lúc kiểm.');
    }
    return { bytes: bytes.length, sha256 };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
