import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import { ChatErrorCode } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../../db/client.js';
import { GatewayError } from '../../../pipeline/RequestPipeline.js';
import type { Q, Tx } from '../conversations.js';
import type { ChatEligibilityFn } from '../eligibility.js';

/** Hằng và hàm phụ dùng chung của nhóm học (nội bộ, ngoài `groups/` không import). */
const { conversations, conversationMembers, friendships, userBlocks } = schema;

export const DEFAULT_SOFT_CAP = 1000;
export const DAY = 86_400_000;
export const GATE_CHUNK = 25;

export const unavailable = () => new GatewayError(404, ChatErrorCode.peerUnavailable, 'Có người không thể thêm vào nhóm');
export const forbidden = (msg: string) => new GatewayError(403, ChatErrorCode.forbidden, msg);
export const notMember = () => new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc trò chuyện này');
export const badRequest = (msg: string) => new GatewayError(400, 'invalid_request', msg);
export const canManage = (role: string): boolean => role === 'owner' || role === 'admin';

export type MemberRow = typeof conversationMembers.$inferSelect;
export type ConvRow = typeof conversations.$inferSelect;

/** Khóa dòng cuộc trò chuyện, xác nhận là NHÓM và người gọi còn ở trong. Người ngoài → `not_a_member` (kể cả khi id là cuộc 1-1). */
export async function lockGroup(tx: Tx, userId: string, cid: string): Promise<{ conv: ConvRow; me: MemberRow }> {
  const [conv] = await tx.select().from(conversations).where(eq(conversations.id, cid)).for('update');
  if (!conv) throw notMember(); // không tồn tại ≡ không ở trong (không cho dò id)
  const [me] = await tx
    .select()
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
  if (!me) throw notMember();
  if (conv.kind !== 'group') throw new GatewayError(404, ChatErrorCode.conversationNotFound, 'Đây không phải nhóm');
  return { conv, me };
}

export async function countActive(q: Q, cid: string): Promise<number> {
  const [r] = await q
    .select({ n: sql<number>`count(*)::int` })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt)));
  return r?.n ?? 0;
}

export async function friendsAmong(q: Q, me: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await q
    .select({ a: friendships.userA, b: friendships.userB })
    .from(friendships)
    .where(or(and(eq(friendships.userA, me), inArray(friendships.userB, [...ids])), and(eq(friendships.userB, me), inArray(friendships.userA, [...ids]))));
  return new Set(rows.map((r) => (r.a === me ? r.b : r.a)));
}

/** Những người trong `ids` đã chặn `me` hoặc bị `me` chặn */
export async function blockedWith(q: Q, me: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await q
    .select({ blocker: userBlocks.blockerId, blocked: userBlocks.blockedId })
    .from(userBlocks)
    .where(or(and(eq(userBlocks.blockerId, me), inArray(userBlocks.blockedId, [...ids])), and(eq(userBlocks.blockedId, me), inArray(userBlocks.blockerId, [...ids]))));
  return new Set(rows.map((r) => (r.blocker === me ? r.blocked : r.blocker)));
}

/**
 * Thất bại "không thêm được người này" tính vào hạn mức: tối đa 20 lần/giờ/người (tạo nhóm + thêm thành viên cộng chung), quá thì `chat_rate`.
 * Bộ đếm trong bộ nhớ một instance (như ChatLimiter): chỉ chống dò/khuếch đại tải, không phải quota tính tiền.
 */
export const FAIL_PER_HOUR = 20;
export const HOUR = 3_600_000;
export const failures = new Map<string, number[]>();
export function assertNotThrottled(userId: string, now: Date): void {
  const recent = (failures.get(userId) ?? []).filter((x) => x > now.getTime() - HOUR);
  if (recent.length) failures.set(userId, recent);
  else failures.delete(userId);
  if (recent.length >= FAIL_PER_HOUR) throw new GatewayError(429, ChatErrorCode.chatRate, 'Thử thêm người quá nhiều lần, hãy thử lại sau', { retryAfterSec: 3600 });
}
export function failUnavailable(userId: string, now: Date): never {
  const list = failures.get(userId) ?? [];
  list.push(now.getTime());
  failures.set(userId, list);
  if (failures.size > 5000) for (const [k, v] of failures) if (!v.some((x) => x > now.getTime() - HOUR)) failures.delete(k);
  throw unavailable();
}

/**
 * Kiểm TRƯỚC khi chạm cổng điều kiện (ngoài giao dịch): hạn mức thất bại → MỘT truy vấn bạn bè + MỘT truy vấn chặn → chỉ khi mọi id đều là
 * bạn không chặn mới chạy cổng (từng đợt nhỏ) cho đúng những người đó. Id lạ (không phải bạn / không tồn tại) không tốn truy vấn cổng nào.
 */
export async function precheckCandidates(db: Db, gate: ChatEligibilityFn | undefined, me: string, ids: readonly string[], now: Date): Promise<void> {
  assertNotThrottled(me, now);
  const friends = await friendsAmong(db, me, ids);
  if (ids.some((u) => !friends.has(u))) failUnavailable(me, now);
  if ((await blockedWith(db, me, ids)).size) failUnavailable(me, now);
  if (!gate) return;
  for (let i = 0; i < ids.length; i += GATE_CHUNK) {
    const rs = await Promise.all(ids.slice(i, i + GATE_CHUNK).map((u) => gate(db, u)));
    if (rs.some((r) => !r.ok)) failUnavailable(me, now);
  }
}

/** Trong giao dịch: tất cả là bạn của `me` và không chặn hai chiều (kiểm lại SAU khi khóa, phòng vừa hủy kết bạn/chặn) */
export async function assertFriendsUnblocked(tx: Tx, me: string, ids: readonly string[]): Promise<void> {
  if (!ids.length) return;
  const friends = await friendsAmong(tx, me, ids);
  if (ids.some((u) => !friends.has(u))) throw unavailable();
  if ((await blockedWith(tx, me, ids)).size) throw unavailable();
}
