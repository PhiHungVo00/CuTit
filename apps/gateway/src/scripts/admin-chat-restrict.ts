import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { loadConfig } from '../config.js';
import { createDbProvider, schema, type Db } from '../db/client.js';
import { redactDbErrorText } from '../lib/dbErrorRedact.js';
import { withAdminAudit } from '../services/admin/audit.js';
import { liftRestrictions, restrictUser } from '../services/chat/restrictions.js';

/**
 * CLI khóa/gỡ khóa chat (dự án 4, Task 17) — cho trường hợp không qua báo cáo (spam hàng loạt...).
 *   pnpm --filter @vietlearning/gateway admin:chat-restrict restrict --user-id <uuid> --reason "<lý do>" [--days <N>]   (bỏ --days = vĩnh viễn)
 *   pnpm --filter @vietlearning/gateway admin:chat-restrict lift --user-id <uuid>
 * Ghi `admin_audit_log` (tác nhân `cli`) trong CÙNG transaction. Chạy ngoài Gateway nên KHÔNG đóng được WebSocket đang mở:
 * cache điều kiện chat của Gateway hết hạn trong ≤ 60 giây rồi khóa có hiệu lực (khóa qua trang quản trị thì có hiệu lực ngay).
 * PGlite (dev): dừng Gateway trước khi chạy.
 */
export interface ChatRestrictCliContext {
  db: Db;
  now?: () => Date;
  out?: (line: string) => void;
}
export interface ChatRestrictCliResult {
  code: number;
  message: string;
}

const Args = z.object({
  userId: z.string().uuid(),
  reason: z.string().trim().min(1).max(500).optional(),
  days: z.coerce.number().int().min(1).max(3650).optional()
});
const USAGE = 'Cách dùng: admin-chat-restrict restrict --user-id <uuid> --reason "<lý do>" [--days N] | lift --user-id <uuid>';

function parseFlags(argv: string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) flags[a.slice(2)] = argv[++i];
  }
  return flags;
}

export async function runChatRestrictCli(argv: string[], ctx: ChatRestrictCliContext): Promise<ChatRestrictCliResult> {
  const [command, ...rest] = argv;
  const flags = parseFlags(rest);
  const parsed = Args.safeParse({ userId: flags['user-id'], reason: flags.reason, days: flags.days });
  if ((command !== 'restrict' && command !== 'lift') || !parsed.success) return { code: 2, message: USAGE };
  const { userId, reason, days } = parsed.data;
  if (command === 'restrict' && !reason) return { code: 2, message: `Thiếu --reason. ${USAGE}` };
  const now = (ctx.now ?? (() => new Date()))();
  const [user] = await ctx.db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId));
  if (!user) return { code: 1, message: 'Không tìm thấy người dùng với mã này.' };

  if (command === 'restrict') {
    const until = days ? new Date(now.getTime() + days * 86_400_000) : null;
    await withAdminAudit(
      ctx.db,
      { actorUserId: null, actorKind: 'cli', action: 'chat.restrict', targetType: 'user', targetId: userId, meta: { until: until ? until.toISOString() : null } },
      (tx) => restrictUser(tx, { userId, reason: reason!, until, createdBy: null, now })
    );
    return { code: 0, message: until ? `Đã khóa chat đến ${until.toISOString()}.` : 'Đã khóa chat vĩnh viễn.' };
  }
  let lifted = 0;
  await withAdminAudit(ctx.db, { actorUserId: null, actorKind: 'cli', action: 'chat.lift', targetType: 'user', targetId: userId }, async (tx) => {
    lifted = await liftRestrictions(tx, userId, now);
  });
  return { code: 0, message: `Đã gỡ ${lifted} khóa chat.` };
}

async function main(): Promise<void> {
  const config = loadConfig();
  const provider = createDbProvider(config);
  try {
    const r = await runChatRestrictCli(process.argv.slice(2), { db: await provider.get() });
    console.log(r.message);
    process.exitCode = r.code;
  } catch (err) {
    console.error('Lỗi:', redactDbErrorText(err));
    process.exitCode = 1;
  } finally {
    await provider.close();
  }
}

// chạy trực tiếp (tsx / node), không chạy khi test import
const self = fileURLToPath(import.meta.url);
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(self)) void main();
