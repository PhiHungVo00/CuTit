import { randomBytes } from 'node:crypto';
import { loadConfig } from '../dist/config.js';
import { buildApp } from '../dist/app.js';
import { createDbProvider } from '../dist/db/client.js';

export const ORIGIN = 'http://localhost:3000';

/**
 * App với cấu hình mặc định (AUTH_REQUIRED bật, PGlite memory).
 * GUEST_QUOTA_FACTOR=1: các test hạn mức cũ viết khi khách có hạn mức như tài khoản; hạn mức ½ của khách được kiểm riêng
 * ở auth-guest-quota.test.mjs (đặt lại 0.5).
 */
export const makeApp = (env = {}, opts = {}) =>
  buildApp(loadConfig({ NODE_ENV: 'test', CORS_ORIGIN: ORIGIN, GUEST_QUOTA_FACTOR: '1', ...env }), { logger: false, ...opts });

/** Tạo tài khoản khách, trả về header Authorization + body (token, recoveryCode, userId). */
export async function guest(app) {
  const res = await app.inject({ method: 'POST', url: '/v1/auth/guest' });
  if (res.statusCode !== 200) throw new Error(`guest ${res.statusCode}: ${res.body}`);
  const body = res.json();
  return { body, headers: { authorization: `Bearer ${body.accessToken}` } };
}

/**
 * Kho DB cho test, cùng một nghĩa trên cả hai đường: MỖI lần gọi là một DB trống, đã chạy migration.
 *  - Mặc định: PGlite `memory://`.
 *  - Có TEST_DATABASE_URL (Postgres thật): tạo một database MỚI tên `t_<ngẫu nhiên>` trên máy chủ đó; `close()` đóng pool
 *    rồi xóa database (`with (force)` cắt luôn kết nối còn sót khi test hỏng giữa chừng).
 * Lý do: nhiều test đếm/đọc toàn bảng (chat_attachments, feedback_reports, blob_deletions, cuộc gọi đang mở…). Dùng chung
 * một database giữa các tệp/các test thì dòng của test trước làm sai số đếm của test sau (24 ca đỏ khi chạy cả bộ trên Postgres).
 * Test cần HAI app trên CÙNG một DB thì gọi hàm này một lần rồi truyền cùng provider cho cả hai.
 */
export function testDbProvider() {
  const PG = process.env.TEST_DATABASE_URL;
  if (!PG) return createDbProvider({ PGLITE_DIR: 'memory://' });
  const name = `t_${randomBytes(6).toString('hex')}`;
  let admin = null;
  let inner = null;
  const ready = (async () => {
    const { default: postgres } = await import('postgres');
    admin = postgres(PG, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${name}`);
    const url = new URL(PG);
    url.pathname = `/${name}`;
    inner = createDbProvider({ DATABASE_URL: url.toString(), PGLITE_DIR: 'memory://' });
  })();
  ready.catch(() => {}); // lỗi được ném lại ở get()
  return {
    get: async () => {
      await ready;
      return inner.get();
    },
    close: async () => {
      await ready.catch(() => {});
      await inner?.close();
      if (admin) {
        await admin.unsafe(`drop database if exists ${name} with (force)`).catch(() => {});
        await admin.end();
      }
    }
  };
}
