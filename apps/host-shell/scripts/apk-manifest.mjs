/**
 * Ghi apps/landing/apk-release.json chỉ sau khi kiểm bản phát hành ĐÃ KÝ, flavor apk.
 * node scripts/apk-manifest.mjs --apk <apk> --url <https://…> --out <apk-release.json> [--min-android 6.0]
 * node scripts/apk-manifest.mjs --apk <apk> --verify-only --flavor play|apk
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { readAppVersion } from './version.mjs';
import { verifyApkRelease } from './verify-apk-release.mjs';

export function buildApkManifest({ apkPath, url, version, minAndroid }) {
  if (typeof url !== 'string' || !/^(?:https:\/\/[^/]|\/(?!\/))/.test(url) || /[\\\s]/.test(url) ||
      !URL.canParse(url, 'https://landing.invalid/')) throw new Error('url phải là https:// hoặc đường dẫn gốc "/…".');
  const parsed = new URL(url, 'https://landing.invalid/');
  if (parsed.username || parsed.password) throw new Error('url không được có thông tin đăng nhập.');
  if (version !== readAppVersion().version) throw new Error('version khác package.json.');
  const { bytes, sha256 } = verifyApkRelease(apkPath, 'apk');
  return { version, url, bytes, sha256, minAndroid };
}

export function writeApkManifest({ apkPath, url, version, minAndroid, out, release }) {
  if (!release) return null;
  const manifest = buildApkManifest({ apkPath, url, version, minAndroid });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(manifest, null, 2) + '\n');
  return manifest;
}

// Node cũ không hỗ trợ import.meta.main không được phép thoát 0 mà bỏ qua kiểm tra.
if (import.meta.main === undefined) throw new Error('Cần Node.js 24.2+ để kiểm APK.');
if (import.meta.main) {
  const { values: a } = parseArgs({ options: {
    apk: { type: 'string' }, url: { type: 'string' }, out: { type: 'string' }, 'min-android': { type: 'string' },
    'verify-only': { type: 'boolean' }, flavor: { type: 'string', default: 'apk' }
  } });
  if (!a.apk) throw new Error('Cần --apk.');
  if (a['verify-only']) {
    if (a.out || a.url) throw new Error('--verify-only không ghi manifest.');
    verifyApkRelease(a.apk, a.flavor);
    console.log('APK phát hành đã kiểm chữ ký và cấu hình.');
  } else {
    if (!a.url || !a.out || a.flavor !== 'apk') throw new Error('Cần --url, --out và flavor apk.');
    writeApkManifest({ apkPath: a.apk, url: a.url, version: readAppVersion().version, minAndroid: a['min-android'] ?? '6.0', out: a.out, release: true });
    console.log('Đã kiểm APK và ghi ' + a.out);
  }
}
