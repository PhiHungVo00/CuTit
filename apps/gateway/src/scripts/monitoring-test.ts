import { loadConfig } from '../config.js';
import { createDbProvider } from '../db/client.js';
import { createErrorReporter } from '../services/monitoring/errorReporter.js';
import { QuotaWatch, watchedDisks } from '../services/monitoring/quotaWatch.js';

/**
 * Thử đường báo lỗi và cảnh báo hạn mức trên máy chủ thật: `node dist/scripts/monitoring-test.js`.
 * Gửi một lỗi thử (có dữ liệu cá nhân GIẢ để thấy bộ lọc hoạt động) rồi đọc hạn mức một lần và in ra.
 * Chạy cùng thư mục và cùng tệp cấu hình với Gateway. Mở DB như lúc Gateway khởi động, không ghi dữ liệu. Muốn thấy cảnh báo hạn mức: thêm QUOTA_ALERT_PCT=0.01.
 */
const config = loadConfig();
const reporter = createErrorReporter(config);
if (!reporter.enabled) {
  console.error('Chưa đặt SENTRY_DSN: không có gì để thử.');
  process.exit(1);
}
reporter.capture(new Error('Lỗi thử từ máy chủ: thu.nghiem@example.com nhắn "nội dung riêng" từ 203.0.113.7'), { where: 'monitoring-test' });
const db = createDbProvider(config);
const log = { info: () => undefined, warn: (o: object, msg: string) => console.warn(msg, 'err' in o ? String(o.err) : JSON.stringify(o)) };
const watch = new QuotaWatch({ config: { ...config, diskPaths: watchedDisks(config) }, db, reporter, log, now: () => new Date() });
for (const r of await watch.check()) console.log(`${r.metric} (${r.period}): ${((r.used / r.limit) * 100).toFixed(2)}%`);
await reporter.flush(5000);
await db.close();
console.log('Đã gửi. Mở Sentry, project becutit-gateway, để xem.');
process.exit(0);
