/**
 * Chạy migration (apps/gateway/drizzle) lên Neon bằng chuỗi nối NEON_DATABASE_URL, KHÔNG in chuỗi đó.
 *   pnpm --filter @vietlearning/gateway db:migrate:neon              (áp migration rồi kiểm)
 *   pnpm --filter @vietlearning/gateway db:migrate:neon -- --check   (chỉ ĐỌC: đếm migration đã áp, không sửa gì)
 * Nguồn chuỗi nối: biến môi trường NEON_DATABASE_URL; không có thì khóa NEON_DATABASE_URL trong
 * ~/.becutit/deploy.env (đổi bằng BECUTIT_DEPLOY_ENV_FILE). Chỉ đọc đúng khóa đó. Luôn dùng host trực tiếp (bỏ -pooler).
 * Gateway cũng tự migrate lúc mở DB (src/db/client.ts), nhưng chạy script TRƯỚC khi đổi bản Gateway để lỗi lộ ra sớm.
 * Kế hoạch: docs/superpowers/plans/2026-12-02-trien-khai-do-an.md (Task 1, Task 5).
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { dbErrorCode, redactDbErrorText } from '../src/lib/dbErrorRedact.js';
import { expectedMigrationCount, readEnvKey, resolveMigrationTarget } from '../src/services/deploy/migrateTarget.js';

const here = dirname(fileURLToPath(import.meta.url));
const migrationsFolder = join(here, '..', 'drizzle');
const checkOnly = process.argv.includes('--check');

function loadUrl(): string {
  const fromEnv = process.env.NEON_DATABASE_URL?.trim();
  if (fromEnv) return fromEnv;
  const file = process.env.BECUTIT_DEPLOY_ENV_FILE ?? join(homedir(), '.becutit', 'deploy.env');
  if (existsSync(file)) {
    const v = readEnvKey(readFileSync(file, 'utf8'), 'NEON_DATABASE_URL');
    if (v) return v;
  }
  throw new Error('Thiếu NEON_DATABASE_URL (biến môi trường hoặc ~/.becutit/deploy.env)');
}

async function main() {
  const target = resolveMigrationTarget(loadUrl());
  const expected = expectedMigrationCount(readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'));
  const note = target.pooledInput ? ' (đã đổi host -pooler sang host trực tiếp)' : '';
  console.log(`Đích: host=${target.host} db=${target.database}${note}; journal có ${expected} migration`);
  const sql = postgres(target.url, { max: 1, onnotice: () => {}, connect_timeout: 30 });
  try {
    if (!checkOnly) {
      await migrate(drizzle(sql), { migrationsFolder });
      console.log('Đã áp migration.');
    }
    let applied = 0;
    try {
      const rows = await sql`select count(*)::int as n from drizzle.__drizzle_migrations`;
      applied = Number(rows[0]?.n ?? 0);
    } catch {
      applied = 0; // bảng theo dõi chưa có = DB trống
    }
    const tables = await sql`select count(*)::int as n from information_schema.tables where table_schema = 'public'`;
    console.log(`Migration đã áp: ${applied}/${expected}; số bảng public: ${tables[0]?.n}`);
    if (applied !== expected) {
      console.error(checkOnly ? 'CHƯA đủ migration (chạy lại không kèm --check).' : 'Số migration không khớp journal.');
      process.exitCode = 1;
    }
  } finally {
    await sql.end({ timeout: 5 });
  }
}

main().catch((err: unknown) => {
  // Thông báo lỗi có thể chứa chuỗi nối hoặc tham số truy vấn: lọc trước khi in
  const name = err instanceof Error ? err.name : 'Error';
  const code = dbErrorCode(err);
  const msg = redactDbErrorText(err);
  const safe = /postgres(ql)?:\/\/|password/i.test(msg) ? '(ẩn nội dung vì có thể chứa chuỗi nối)' : msg;
  console.error(`Lỗi: ${name}${code ? ` (${code})` : ''} — ${safe}`);
  process.exit(1);
});
