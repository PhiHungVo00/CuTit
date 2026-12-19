/**
 * Chạy trên máy ảo Gateway (systemd timer): chép app-versions.json đã đăng về tệp Gateway đọc (APP_VERSIONS_FILE).
 * GitHub không cần chìa khóa vào máy ảo. Dữ liệu tải về sai hoặc lùi phiên bản thì giữ tệp cũ và thoát lỗi.
 *   node dong-bo-phien-ban.mjs <https://…/app-versions.json> <tệp đích>
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

const int = (n) => Number.isSafeInteger(n) && n >= 0;

/** Trả lý do từ chối, hoặc null nếu dùng được */
export function rejectReason(next, current, host) {
  for (const k of ['web', 'play', 'apk']) {
    const c = next?.[k];
    if (!c || !int(c.latestBuild) || !int(c.minBuild) || c.minBuild > c.latestBuild || !/^\d+\.\d+\.\d+$/.test(c.latestVersion)) return `kênh ${k} sai`;
    if (current && c.latestBuild < current[k].latestBuild) return `kênh ${k} lùi phiên bản`;
    // Ép cập nhật chỉ do người làm trên máy chủ, không nhận từ xa
    if (c.minBuild !== (current?.[k].minBuild ?? 0)) return `kênh ${k} đổi minBuild`;
  }
  const f = next.apk.apkFile;
  if (!f) return 'thiếu apkFile';
  if (!URL.canParse(f.url) || new URL(f.url).protocol !== 'https:' || new URL(f.url).hostname !== host) return 'apkFile sai host';
  if (!/^[a-f0-9]{64}$/.test(f.sha256) || !int(f.sizeBytes) || f.sizeBytes < 1 || f.sizeBytes > 200_000_000) return 'apkFile sai mã băm hoặc kích thước';
  return null;
}

if (import.meta.main) {
  const [url, file] = process.argv.slice(2);
  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: 'no-store', redirect: 'error' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const next = JSON.parse(await res.text());
  const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  const reason = rejectReason(next, current, new URL(url).hostname);
  if (reason) throw new Error(`Giữ tệp cũ: ${reason}`);
  const text = JSON.stringify(next, null, 2) + '\n';
  if (!current || text !== readFileSync(file, 'utf8')) {
    writeFileSync(file + '.moi', text, { mode: 0o644 });
    renameSync(file + '.moi', file);
    console.log(`Đã cập nhật lên ${next.apk.latestVersion}`);
  }
}
