import { and, eq, exists, gt, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { ChatErrorCode, type ChatIneligibleReasonSchema } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';

/**
 * Dự án 4 (spec 5.1) — CỬA DUY NHẤT: ai dùng được chat / gọi / nhóm / lời mời bằng handle.
 * Mọi route, WebSocket `hello`, gọi, nhóm đều gọi hàm này; không nơi nào tự kiểm lại điều kiện.
 * HTTP nhớ kết quả 60 giây; khi đổi điều kiện (đặt handle, khóa chat…) gọi
 * `invalidateChatEligibility(userId)` để có hiệu lực ngay (chỉ đúng trong MỘT tiến trình Gateway — bản đầu một instance).
 */
type ChatIneligibleReason = Exclude<z.infer<typeof ChatIneligibleReasonSchema>, 'minor' | 'age_unknown'>;
export type ChatEligibility = { ok: true } | { ok: false; reason: ChatIneligibleReason };

export const ELIGIBILITY_TTL_MS = 60_000;
const CACHE_MAX = 20_000;

const cache = new Map<string, { until: number; value: ChatEligibility }>();

export function invalidateChatEligibility(userId: string): void {
  cache.delete(userId);
}
/** Chỉ cho test */
export function clearChatEligibilityCache(): void {
  cache.clear();
}

/** Cùng một cửa cho một tài khoản và cả bảng điểm; EXISTS không nhân bản người có nhiều lệnh khóa. */
export function chatEligibilityFields(db: Db, now: Date) {
  const { users, socialProfiles, chatRestrictions: restrictions } = schema;
  return {
    isGuest: users.isGuest, deleteAt: users.deleteAt, handle: socialProfiles.handle,
    // tài khoản bị khóa thì cũng không chat, gọi, nhận lời mời được
    restricted: or(isNotNull(users.lockedAt), exists(db.select({ id: restrictions.id }).from(restrictions).where(and(
      eq(restrictions.userId, users.id), isNull(restrictions.liftedAt),
      or(isNull(restrictions.until), gt(restrictions.until, now))
    ))))!.mapWith(Boolean)
  };
}

/**
 * Cùng luật với `classifyChatUser`, viết thành điều kiện SQL để lọc danh sách TRƯỚC khi cắt `limit` (gợi ý kết bạn).
 * Đổi luật thì đổi cả hai; `friend-suggestions.test.mjs` so từng lý do.
 */
export function chatEligibleSql(userId: SQL, now: Date): SQL {
  return sql`exists (
    select 1 from users eu
    join social_profiles ep on ep.user_id = eu.id and ep.handle is not null
    where eu.id = ${userId} and not eu.is_guest and eu.delete_at is null and eu.locked_at is null
      and not exists (
        select 1 from chat_restrictions er
        where er.user_id = eu.id and er.lifted_at is null and (er.until is null or er.until > ${now.toISOString()}::timestamptz)
      )
  )`;
}

export function classifyChatUser(u?: {
  isGuest: boolean; deleteAt: Date | null; handle: string | null; restricted: boolean
}): ChatEligibility {
  if (!u || u.deleteAt) return { ok: false, reason: 'pending_deletion' };
  if (u.isGuest) return { ok: false, reason: 'guest' };
  if (!u.handle) return { ok: false, reason: 'no_handle' };
  if (u.restricted) return { ok: false, reason: 'restricted' };
  return { ok: true };
}

/** Không qua cache, kể cả khi đọc lại trong một giao dịch thay đổi quyền chia sẻ điểm. */
export async function freshChatEligibility(db: Db, userId: string, now: Date): Promise<ChatEligibility> {
  const { users, socialProfiles } = schema;
  const [u] = await db.select(chatEligibilityFields(db, now)).from(users)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, users.id)).where(eq(users.id, userId));
  return classifyChatUser(u);
}

export async function chatEligibility(db: Db, userId: string, now: Date = new Date()): Promise<ChatEligibility> {
  const hit = cache.get(userId);
  if (hit && hit.until > now.getTime()) return hit.value;
  const value = await freshChatEligibility(db, userId, now);
  if (cache.size >= CACHE_MAX) {
    for (const [k, v] of cache) if (v.until <= now.getTime()) cache.delete(k);
    if (cache.size >= CACHE_MAX) cache.clear();
  }
  cache.set(userId, { until: now.getTime() + ELIGIBILITY_TTL_MS, value });
  return value;
}

/** Lý do => mã lỗi HTTP máy đọc được (người gọi tự biết mình thuộc nhóm nào, không lộ gì về người khác) */
const REASON_HTTP: Record<ChatIneligibleReason, { status: number; code: string }> = {
  guest: { status: 403, code: ChatErrorCode.forbidden },
  pending_deletion: { status: 403, code: 'account_pending_deletion' },
  no_handle: { status: 409, code: ChatErrorCode.handleRequired },
  restricted: { status: 403, code: ChatErrorCode.chatRestricted }
};

/** Ném GatewayError tương ứng nếu chưa đủ điều kiện; dùng ở đầu mọi route chat/bạn bè bằng handle */
export function eligibilityError(reason: ChatIneligibleReason): GatewayError {
  const { status, code } = REASON_HTTP[reason];
  return new GatewayError(status, code, undefined, { reason });
}

export async function requireChatEligible(db: Db, userId: string, now: Date = new Date(), allow: ChatIneligibleReason[] = []): Promise<void> {
  const e = await chatEligibility(db, userId, now);
  if (!e.ok && !allow.includes(e.reason)) {
    throw eligibilityError(e.reason);
  }
}
