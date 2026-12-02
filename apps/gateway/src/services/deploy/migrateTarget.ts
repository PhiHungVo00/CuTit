/**
 * Phần THUẦN của script migrate lên Postgres thật (Neon): đọc chuỗi nối mà KHÔNG in, kiểm đích, đếm migration.
 * Kế hoạch: docs/superpowers/plans/2026-12-02-trien-khai-do-an.md (Task 1). Không có I/O mạng/đĩa ở đây.
 */
import { isPooledHost } from '../backup/backup.js';

/** Giá trị của `KEY=...` trong nội dung tệp kiểu dotenv (bỏ ngoặc kép, bỏ `export `, bỏ dòng chú thích). Không thấy => undefined */
export function readEnvKey(text: string, key: string): string | undefined {
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!m || m[1] !== key) continue;
    let v = m[2].trim();
    const quoted = v.length >= 2 && (v[0] === '"' || v[0] === "'") && v[v.length - 1] === v[0];
    if (quoted) v = v.slice(1, -1);
    return v === '' ? undefined : v;
  }
  return undefined;
}

export interface MigrationTarget {
  /** Chuỗi nối TRỰC TIẾP (đã bỏ `-pooler`), luôn có sslmode=require. KHÔNG được in. */
  url: string;
  host: string;
  database: string;
  pooledInput: boolean;
}

/** Từ chối đích không phải Postgres từ xa (tránh chạy nhầm vào DB cục bộ hoặc chuỗi lạ). */
export function resolveMigrationTarget(url: string): MigrationTarget {
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    throw new Error('Chuỗi kết nối không hợp lệ');
  }
  if (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:') {
    throw new Error('Chuỗi kết nối phải bắt đầu bằng postgres:// hoặc postgresql://');
  }
  const host = u.hostname.toLowerCase();
  if (!host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost')) {
    throw new Error('Đích là máy cục bộ: script này chỉ chạy lên Postgres từ xa (Neon)');
  }
  const database = decodeURIComponent(u.pathname.replace(/^\//, ''));
  if (!database) throw new Error('Chuỗi kết nối thiếu tên database');
  const pooledInput = isPooledHost(u.toString());
  if (pooledInput) u.hostname = u.hostname.replace(/-pooler(?=\.|$)/i, '');
  u.searchParams.set('sslmode', 'require');
  return { url: u.toString(), host: u.hostname, database, pooledInput };
}

/** Số migration có trong `drizzle/meta/_journal.json` */
export function expectedMigrationCount(journalJson: string): number {
  const j = JSON.parse(journalJson) as { entries?: unknown };
  if (!Array.isArray(j.entries)) throw new Error('_journal.json không có entries');
  return j.entries.length;
}
