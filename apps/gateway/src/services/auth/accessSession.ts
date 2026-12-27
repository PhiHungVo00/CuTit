import { and, eq, gt, isNull } from 'drizzle-orm';
import { schema, type Db } from '../../db/client.js';

const SESSION_CACHE_MS = 5_000;
const MAX_CACHED_USERS = 4_096;
const MAX_CACHED_FAMILIES_PER_USER = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

interface AccessSession {
  userId: string;
  family: string;
}

/** Đọc định danh phiên từ payload đã xác thực chữ ký. */
export function accessSession(payload: { sub?: unknown; typ?: unknown; fam?: unknown }): AccessSession | null {
  const { sub, typ, fam } = payload;
  if (typ !== 'access' || typeof sub !== 'string' || !UUID.test(sub) || typeof fam !== 'string' || !UUID.test(fam)) return null;
  return { userId: sub.toLowerCase(), family: fam.toLowerCase() };
}

/** Dùng chung cho HTTP, đăng ký và WebSocket. */
export async function liveFamily(db: Db, { userId, family }: AccessSession, now: Date): Promise<Date | null> {
  const r = schema.refreshTokens;
  const [row] = await db.select({ expiresAt: r.expiresAt }).from(r)
    .where(and(eq(r.userId, userId), eq(r.familyId, family), isNull(r.revokedAt), gt(r.expiresAt, now)))
    .limit(1);
  return row?.expiresAt ?? null;
}

// Chỉ nhớ kết quả còn hiệu lực, theo DB và tài khoản.
const cache = new WeakMap<Db, Map<string, Map<string, number>>>();

export function forgetAccessSessions(db: Db, userId: string): void {
  cache.get(db)?.delete(userId);
}

export async function cachedLiveFamily(db: Db, session: AccessSession, now: Date): Promise<boolean> {
  let users = cache.get(db);
  if (!users) {
    users = new Map();
    cache.set(db, users);
  }
  const { userId, family } = session;
  const time = now.getTime();
  for (;;) {
    let families = users.get(userId);
    if (!families) {
      if (users.size >= MAX_CACHED_USERS) users.delete(users.keys().next().value!);
      families = new Map();
      users.set(userId, families);
    }
    if ((families.get(family) ?? 0) > time) return true;
    const expiresAt = await liveFamily(db, session, now);
    if (!expiresAt) return false;
    // Giao dịch có thể vừa hoàn tất trong lúc truy vấn đang đọc.
    if (users.get(userId) !== families) continue;
    if (families.size >= MAX_CACHED_FAMILIES_PER_USER) families.delete(families.keys().next().value!);
    families.set(family, Math.min(time + SESSION_CACHE_MS, expiresAt.getTime()));
    return true;
  }
}
