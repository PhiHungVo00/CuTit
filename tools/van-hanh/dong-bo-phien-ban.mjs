/**
 * Chạy trên máy ảo Gateway (systemd timer): chép app-versions.json đã đăng về tệp Gateway đọc (APP_VERSIONS_FILE).
 * GitHub không cần chìa khóa vào máy ảo. Dữ liệu tải về sai hoặc lùi phiên bản thì giữ tệp cũ và thoát lỗi.
 *   node dong-bo-phien-ban.mjs <https://…/app-versions.json> <tệp đích>
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const int = (n) => Number.isSafeInteger(n) && n >= 0;

/** Giữ khóa rn cục bộ nếu tệp từ xa chưa có rn */
export function mergeNextVersions(next, current) {
  if (next && next.rn === undefined && current?.rn !== undefined) {
    return { ...next, rn: current.rn };
  }
  return next;
}

/** Kiểm một tệp apkFile (url https đúng host, mã băm sha256, kích thước) */
function apkFileError(f, host, prefix = '') {
  if (!URL.canParse(f.url) || new URL(f.url).protocol !== 'https:' || new URL(f.url).hostname !== host) return `${prefix}apkFile sai host`;
  if (!/^[a-f0-9]{64}$/.test(f.sha256) || !int(f.sizeBytes) || f.sizeBytes < 1 || f.sizeBytes > 200_000_000) return `${prefix}apkFile sai mã băm hoặc kích thước`;
  return null;
}

/** Chế độ sau cutover: cặp kênh apk/rn cùng đúng RN, cài tay từ trang tải HTTPS duy nhất. */
function pairedRn(v, host) {
  const a = v?.apk, r = v?.rn;
  if (!a || !r || a.apkFile !== null || r.apkFile !== null ||
      host !== 'becutit.me' || a.downloadUrl !== 'https://becutit.me/tai-apk' || r.downloadUrl !== a.downloadUrl ||
      a.latestBuild !== r.latestBuild || a.latestVersion !== r.latestVersion) return false;
  const m = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(a.latestVersion);
  if (!m) return false;
  const [x, y, z] = m.slice(1).map(Number), build = x * 1000000 + y * 1000 + z;
  return y <= 999 && z <= 999 && int(build) && build > 0 && build <= 2100000000 && build === a.latestBuild;
}

/** Trả lý do từ chối, hoặc null nếu dùng được */
export function rejectReason(next, current, host) {
  for (const k of ['web', 'play', 'apk']) {
    const c = next?.[k];
    if (!c || !int(c.latestBuild) || !int(c.minBuild) || c.minBuild > c.latestBuild || !/^\d+\.\d+\.\d+$/.test(c.latestVersion)) return `kênh ${k} sai`;
    if (current && c.latestBuild < current[k].latestBuild) return `kênh ${k} lùi phiên bản`;
    // Ép cập nhật chỉ do người làm trên máy chủ, không nhận từ xa
    if (c.minBuild !== (current?.[k].minBuild ?? 0)) return `kênh ${k} đổi minBuild`;
  }
  if (next?.rn !== undefined) {
    const c = next.rn;
    if (!c || !int(c.latestBuild) || !int(c.minBuild) || c.minBuild > c.latestBuild || !/^\d+\.\d+\.\d+$/.test(c.latestVersion)) return 'kênh rn sai';
    if (current?.rn && c.latestBuild < current.rn.latestBuild) return 'kênh rn lùi phiên bản';
    if (c.minBuild !== (current?.rn?.minBuild ?? 0)) return 'kênh rn đổi minBuild';
    if (c.apkFile) {
      const rnErr = apkFileError(c.apkFile, host, 'rn.');
      if (rnErr) return rnErr;
    }
  }
  const pair = pairedRn(next, host), wasPair = pairedRn(current, host);
  if (wasPair && !pair) return 'không được quay lại APK cũ sau cutover RN';
  if (pair) {
    if (current && !wasPair && next.apk.latestBuild <= Math.max(current.apk.latestBuild, current.rn?.latestBuild ?? 0))
      return 'RN cutover cần số build mới hơn';
    return null;
  }
  const f = next.apk.apkFile;
  if (!f) return 'thiếu apkFile';
  return apkFileError(f, host);
}

if (import.meta.main) {
  const [url, file] = process.argv.slice(2);
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store', redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const next = JSON.parse(await res.text());
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const reason = rejectReason(next, current, new URL(url).hostname);
  if (reason) throw new Error(`Giữ tệp cũ: ${reason}`);
  const text = JSON.stringify(mergeNextVersions(next, current), null, 2) + '\n';
  if (!current || text !== readFileSync(file, 'utf8')) {
    writeFileSync(file + '.moi', text, { mode: 0o644 });
    renameSync(file + '.moi', file);
    console.log(`Đã cập nhật lên ${next.apk.latestVersion}`);
  }
}
