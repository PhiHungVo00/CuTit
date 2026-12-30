import { existsSync, readFileSync } from 'node:fs';

/** Thông tin bản APK ký phát hành (do bước phát hành ghi vào apps/landing/apk-release.json) */
export type ApkRelease = { version: string; url: string; bytes: number; sha256: string; minAndroid: string };

/**
 * Đọc apk-release.json lúc build. Thiếu tệp, JSON hỏng hoặc thiếu/sai trường => null kèm cảnh báo
 * (build KHÔNG vỡ; trang hiện "Sắp có"). Chỉ chạy trong Node lúc build, không vào gói trình duyệt.
 */
export function readApkRelease(path: string): ApkRelease | null {
  if (!existsSync(path)) {
    console.warn(`[landing] Không có ${path}: nút Tải APK sẽ hiện "Sắp có".`);
    return null;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    console.warn(`[landing] ${path} không phải JSON hợp lệ: nút Tải APK sẽ hiện "Sắp có".`);
    return null;
  }
  const o = raw as Record<string, unknown> | null;
  const text = (k: string) => (typeof o?.[k] === 'string' && (o[k] as string).trim() !== '' ? (o[k] as string) : null);
  const version = text('version');
  const url = text('url');
  const minAndroid = text('minAndroid');
  const sha256 = text('sha256');
  const bytes = o?.bytes;
  const ok =
    version && url && minAndroid && sha256 && /^[0-9a-f]{64}$/i.test(sha256) && typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0;
  if (!ok) {
    console.warn(`[landing] ${path} thiếu hoặc sai trường (version, url, bytes, sha256, minAndroid): nút Tải APK sẽ hiện "Sắp có".`);
    return null;
  }
  return { version, url, bytes, sha256: sha256.toLowerCase(), minAndroid };
}

/** Cỡ tệp hiển thị theo MB, 1 chữ số thập phân (1 MB = 1024*1024 byte) */
export function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Sau cutover: cả hai receipt phải đúng. Không chuyển sang "Sắp có" hoặc APK cũ khi cấu hình RN lỗi. */
export function readRnApkPair(rnPath: string, legacyPath: string): { apk: ApkRelease; legacyApk: ApkRelease } {
  const r = JSON.parse(readFileSync(rnPath, 'utf8'));
  const l = JSON.parse(readFileSync(legacyPath, 'utf8'));
  const code = (v: unknown) => {
    if (typeof v !== 'string') return 0;
    const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(v);
    if (!m) return 0;
    const [x, y, z] = m.slice(1).map(Number), b = x*1000000+y*1000+z;
    return y <= 999 && z <= 999 && Number.isSafeInteger(b) && b > 0 && b <= 2100000000 ? b : 0;
  };
  const rv = code(r?.version), lv = code(l?.version);
  const apk = readApkRelease(rnPath), legacyApk = readApkRelease(legacyPath);
  if (!apk || !legacyApk || !rv || !lv || lv >= rv || r.build !== rv ||
      r.kind !== 'rn-release' || r.applicationId !== 'vn.edu.uit.becutit' || r.releaseProfile !== 'production' ||
      r.targetSdk !== 36 || r.signerSha256 !== 'a4bb2dff036097982f9f7d83bae524c2ea457cd40c41aa45d16eb23dd4e9776d' ||
      !/^[a-f0-9]{40}$/.test(r.sourceCommit ?? '') ||
      !Array.isArray(r.abis) || r.abis.length !== 2 || !r.abis.includes('arm64-v8a') || !r.abis.includes('x86_64') ||
      apk.url !== `https://github.com/PhiHungVo00/CuTit/releases/download/rn-v${apk.version}/becutit-rn-${apk.version}.apk` ||
      legacyApk.url !== `https://becutit.me/apk/becutit-${legacyApk.version}.apk` ||
      apk.minAndroid !== '7.0' || legacyApk.minAndroid !== '6.0' ||
      !Number.isSafeInteger(apk.bytes) || apk.bytes > 2147483647 ||
      !Number.isSafeInteger(legacyApk.bytes) || legacyApk.bytes > 25*1024*1024 ||
      !/^[a-f0-9]{64}$/.test(r.sha256) || !/^[a-f0-9]{64}$/.test(l.sha256))
    throw new Error('[landing] Receipt RN/Android 6 không hợp lệ; dừng phát hành.');
  return { apk, legacyApk };
}

/** APK native (React Native) bản thử: đăng thủ công thành GitHub prerelease, không thuộc đường phát hành chính. */
export const NATIVE_PREVIEW_URL = 'https://github.com/PhiHungVo00/CuTit/releases/download/rn-thu-20261230/becutit-native-thu-20261230.apk';
