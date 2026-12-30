import { and, count, desc, eq, sql } from 'drizzle-orm';
import {
  CHAT_LIMITS,
  FriendErrorCode,
  type FriendRequest,
  type FriendRequestCreateResponse
} from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { uniqueViolation } from '../auth/accounts.js';
import type { RateCounters } from '../auth/rateCounter.js';
import type { RealtimeBus } from '../realtime/RealtimeBus.js';
import { isBlockedEitherWay, lockUsers } from './blocks.js';
import { chatEligibility, requireChatEligible } from './eligibility.js';
import { createFriendship } from './friends.js';
import { mutualWith } from './mutual.js';

/**
 * Dự án 4 (spec 5.2) — lời mời kết bạn bằng handle. Quy tắc quan trọng nhất: KHÔNG dò người dùng.
 * Mọi lý do "không thấy" (không tồn tại, không `discoverable`, bị chặn, chờ xóa, dưới 18, khách, bị khóa chat, chính mình,
 * người nhận đã đủ 50 lời mời chờ) đều trả CÙNG MỘT lỗi 404 `handle_not_found` với thân y hệt.
 */
const { friendRequests, friendships, socialProfiles, users } = schema;

export const MAX_PENDING_PER_RECIPIENT = 50;
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const notFound = () => new GatewayError(404, FriendErrorCode.handleNotFound, 'Không tìm thấy tên này');
const requestNotFound = () => new GatewayError(404, FriendErrorCode.requestNotFound, 'Không tìm thấy lời mời');

export interface RequestEnv {
  now: Date;
  bus?: RealtimeBus;
  /** Bộ đếm dùng chung DB (auth_challenges) cho "tra cứu sai/giờ" */
  counters: RateCounters;
}

const badLookupKey = (userId: string) => `friend-bad-lookup:${userId}`;
const dayKey = (userId: string) => `friend-req-day:${userId}`;
const limited = (msg: string) => new GatewayError(429, FriendErrorCode.requestLimit, msg);

/**
 * Hai giới hạn là bộ đếm NGUYÊN TỬ (`RateCounters.hit` = INSERT … ON CONFLICT DO UPDATE … RETURNING): tăng TRƯỚC khi làm
 * việc và kiểm số trả về, nên các yêu cầu song song không cùng thấy "số cũ" (rà kien-truc PR #60). Lượt đã đếm được hoàn
 * (`unhit`) khi hóa ra không tốn hạn mức: không gửi được lời mời mới (tên không có, đã là bạn, trùng lời mời chờ, lời
 * mời chéo thành bạn) hoặc tra cứu đúng. Yêu cầu bị từ chối vì quá hạn mức thì KHÔNG hoàn.
 */
export async function createFriendRequest(db: Db, fromId: string, handle: string, env: RequestEnv): Promise<FriendRequestCreateResponse> {
  const { now, counters } = env;
  await requireChatEligible(db, fromId, now);

  const perDay = await counters.hit(db, dayKey(fromId), DAY_MS, now);
  if (perDay > CHAT_LIMITS.friendRequestsPerDay) throw limited('Hôm nay bạn đã gửi quá nhiều lời mời');
  const lookups = await counters.hit(db, badLookupKey(fromId), HOUR_MS, now);
  if (lookups > CHAT_LIMITS.badHandleLookupsPerHour) {
    await counters.unhit(db, dayKey(fromId));
    throw limited('Bạn đã thử quá nhiều tên sai, hãy thử lại sau');
  }

  try {
    const out = await sendTo(db, fromId, handle, now, env.bus);
    await counters.unhit(db, badLookupKey(fromId)); // tra cứu đúng không tính là "sai"
    if (!out.created) await counters.unhit(db, dayKey(fromId)); // không có lời mời mới => không tốn hạn mức ngày
    return out.reply;
  } catch (err) {
    await counters.unhit(db, dayKey(fromId));
    // chỉ "không thấy" mới tính là tra sai; lỗi khác (đã là bạn…) hoàn cả hai
    if (!(err instanceof GatewayError && err.code === FriendErrorCode.handleNotFound)) await counters.unhit(db, badLookupKey(fromId));
    throw err;
  }
}

/** `requestId` chỉ có khi lời mời của MÌNH đang chờ: để hủy ngay sau khi bấm nhầm */
type Sent = { created: boolean; reply: FriendRequestCreateResponse };

async function sendTo(db: Db, fromId: string, handle: string, now: Date, bus?: RealtimeBus): Promise<Sent> {
  const [target] = await db
    .select({ id: socialProfiles.userId, discoverable: socialProfiles.discoverable })
    .from(socialProfiles)
    .where(sql`lower(${socialProfiles.handle}) = ${handle.toLowerCase()}`);
  if (!target || target.id === fromId || !target.discoverable) throw notFound();
  // người nhận phải đủ điều kiện chat: không phải khách, không chờ xóa, đủ 18, có handle, không bị khóa chat
  if (!(await chatEligibility(db, target.id, now)).ok) throw notFound();
  if (await isBlockedEitherWay(db, fromId, target.id)) throw notFound();

  return sendToUser(db, fromId, target.id, now, bus);
}

/**
 * Gửi lời mời cho một người ĐÃ qua mọi điều kiện (tên tìm được, hoặc gợi ý). Chặn và trùng lời mời vẫn kiểm lại trong khóa.
 * Dùng chung cho lời mời bằng tên và bằng gợi ý để hai đường không lệch luật nhau.
 */
async function sendToUser(db: Db, fromId: string, toId: string, now: Date, bus?: RealtimeBus): Promise<Sent> {
  const result = await db.transaction(async (tx): Promise<Sent> => {
    // Khóa cặp theo thứ tự id: hai lời mời chéo A→B / B→A đồng thời không bỏ lỡ nhau; chặn đồng thời cũng xếp hàng
    await lockUsers(tx, fromId, toId);
    if (await isBlockedEitherWay(tx, fromId, toId)) throw notFound();

    // Lời mời chéo: bên kia đã mời mình => ghép thành bạn ngay
    const [reverse] = await tx
      .select({ id: friendRequests.id })
      .from(friendRequests)
      .where(and(eq(friendRequests.fromUserId, toId), eq(friendRequests.toUserId, fromId), eq(friendRequests.status, 'pending')));
    if (reverse) {
      await tx.update(friendRequests).set({ status: 'accepted', resolvedAt: now }).where(eq(friendRequests.id, reverse.id));
      await createFriendship(tx, fromId, toId, now);
      return { created: false, reply: { status: 'accepted' } };
    }

    // Đã là bạn: người gửi vốn biết điều này nên không lộ gì thêm
    const [a, b] = fromId < toId ? [fromId, toId] : [toId, fromId];
    const [friend] = await tx.select({ id: friendships.id }).from(friendships).where(and(eq(friendships.userA, a), eq(friendships.userB, b)));
    if (friend) throw new GatewayError(409, FriendErrorCode.alreadyFriends, 'Hai bạn đã là bạn');

    // Đã mời rồi và còn chờ: trả lại lời mời cũ, không tạo thêm (không tốn hạn mức)
    const [dup] = await tx
      .select({ id: friendRequests.id })
      .from(friendRequests)
      .where(and(eq(friendRequests.fromUserId, fromId), eq(friendRequests.toUserId, toId), eq(friendRequests.status, 'pending')));
    if (dup) return { created: false, reply: { status: 'pending', requestId: dup.id } };

    // Người nhận bị dồn lời mời: cùng lỗi "không thấy" (không lộ rằng người đó có/được nhiều lời mời)
    const [{ n: pending }] = await tx
      .select({ n: count() })
      .from(friendRequests)
      .where(and(eq(friendRequests.toUserId, toId), eq(friendRequests.status, 'pending')));
    if (pending >= MAX_PENDING_PER_RECIPIENT) throw notFound();

    try {
      const [made] = await tx.insert(friendRequests).values({ fromUserId: fromId, toUserId: toId, createdAt: now }).returning({ id: friendRequests.id });
      return { created: true, reply: { status: 'pending', requestId: made.id } };
    } catch (err) {
      if (!uniqueViolation(err)) throw err; // đã có lời mời chờ (đua): coi như trả lại lời mời cũ
      return { created: false, reply: { status: 'pending' } };
    }
  });
  if (result.reply.status === 'accepted') bus?.invalidateForeground([fromId, toId], { t: 'friend', change: 'accepted' });
  else if (result.created) bus?.invalidateForeground([fromId, toId], { t: 'friend', change: 'request' });
  return result;
}

/** Mời một người lấy từ Gợi ý kết bạn. Cùng hạn mức 20 lời mời/ngày với đường nhập tên. */
export async function createSuggestedRequest(db: Db, fromId: string, toId: string, env: RequestEnv): Promise<FriendRequestCreateResponse> {
  const { now, counters } = env;
  if ((await counters.hit(db, dayKey(fromId), DAY_MS, now)) > CHAT_LIMITS.friendRequestsPerDay) throw limited('Hôm nay bạn đã gửi quá nhiều lời mời');
  try {
    const out = await sendToUser(db, fromId, toId, now, env.bus);
    if (!out.created) await counters.unhit(db, dayKey(fromId));
    return out.reply;
  } catch (err) {
    await counters.unhit(db, dayKey(fromId));
    throw err;
  }
}

/** Lời mời đang chờ gửi tới tôi: chỉ thấy tên hiển thị người gửi và bạn chung (không userId), bỏ người đang chờ xóa */
export async function listIncomingRequests(db: Db, userId: string, now: Date): Promise<FriendRequest[]> {
  // Lời mời cũ còn chờ dù hai người đã kết bạn bằng mã mời
  const notFriendsYet = sql`not exists (
    select 1 from ${friendships} f
    where f.user_a = least(${friendRequests.fromUserId}, ${friendRequests.toUserId}) and f.user_b = greatest(${friendRequests.fromUserId}, ${friendRequests.toUserId})
  )`;
  const rows = await db
    .select({ id: friendRequests.id, from: friendRequests.fromUserId, displayName: socialProfiles.displayName, createdAt: friendRequests.createdAt })
    .from(friendRequests)
    .innerJoin(socialProfiles, eq(socialProfiles.userId, friendRequests.fromUserId))
    .innerJoin(users, eq(users.id, friendRequests.fromUserId))
    .where(and(eq(friendRequests.toUserId, userId), eq(friendRequests.status, 'pending'), sql`${users.deleteAt} is null`, notFriendsYet))
    .orderBy(desc(friendRequests.createdAt))
    .limit(CHAT_LIMITS.pageMax);
  const mutual = await mutualWith(db, userId, rows.map((r) => r.from), now);
  return rows.map((r) => ({ id: r.id, from: { displayName: r.displayName }, createdAt: r.createdAt.toISOString(), ...mutual.get(r.from) }));
}

/** Người đang mời tôi: để đọc ảnh cạnh lời mời. Đã trả lời, đã hủy hay không phải của tôi => null */
export async function requestSender(db: Db, userId: string, requestId: string): Promise<string | null> {
  const [r] = await db
    .select({ from: friendRequests.fromUserId })
    .from(friendRequests)
    .innerJoin(users, eq(users.id, friendRequests.fromUserId))
    .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toUserId, userId), eq(friendRequests.status, 'pending'), sql`${users.deleteAt} is null`));
  return r && !(await isBlockedEitherWay(db, userId, r.from)) ? r.from : null;
}

/** Rút lại lời mời TÔI đã gửi. Lượt mời trong ngày không được hoàn, để gửi rồi hủy liên tục không né được hạn mức. */
export async function cancelRequest(db: Db, userId: string, requestId: string, now: Date, bus?: RealtimeBus): Promise<void> {
  const done = await db
    .update(friendRequests)
    .set({ status: 'canceled', resolvedAt: now })
    .where(and(eq(friendRequests.id, requestId), eq(friendRequests.fromUserId, userId), eq(friendRequests.status, 'pending')))
    .returning({ to: friendRequests.toUserId });
  if (!done.length) throw requestNotFound();
  bus?.invalidateForeground([userId, done[0].to], { t: 'friend', change: 'request' });
}

/**
 * Trả lời lời mời GỬI TỚI TÔI. Không phải của tôi / không tồn tại / đã xử lý => cùng `request_not_found`.
 * Chấp nhận => tạo quan hệ bạn bè (nếu người gửi còn đủ điều kiện và không chặn nhau) và trả `friendshipId`.
 */
export async function respondRequest(
  db: Db,
  userId: string,
  requestId: string,
  action: 'accept' | 'decline',
  now: Date = new Date(),
  bus?: RealtimeBus
): Promise<{ friendshipId: string } | { declined: true }> {
  const [req] = await db
    .select({ from: friendRequests.fromUserId })
    .from(friendRequests)
    .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toUserId, userId), eq(friendRequests.status, 'pending')));
  if (!req) throw requestNotFound();
  if (action === 'decline') {
    // chỉ chuyển trạng thái khi còn pending (hai lệnh đồng thời: lệnh sau không làm gì thêm)
    const claimed = await db
      .update(friendRequests)
      .set({ status: 'declined', resolvedAt: now })
      .where(and(eq(friendRequests.id, requestId), eq(friendRequests.status, 'pending')))
      .returning({ id: friendRequests.id });
    if (claimed.length) bus?.invalidateForeground([userId, req.from], { t: 'friend', change: 'request' });
    return { declined: true };
  }
  const senderOk = (await chatEligibility(db, req.from, now)).ok;
  if (!senderOk) {
    // người gửi không còn đủ điều kiện: lời mời không còn ý nghĩa, đóng lại để khỏi nằm mãi trong hộp thư
    const canceled = await db.update(friendRequests).set({ status: 'canceled', resolvedAt: now }).where(and(eq(friendRequests.id, requestId), eq(friendRequests.status, 'pending'))).returning({ id: friendRequests.id });
    if (canceled.length) bus?.invalidateForeground([userId], { t: 'friend', change: 'request' });
    throw requestNotFound();
  }
  const result = await db.transaction(async (tx) => {
    await lockUsers(tx, userId, req.from);
    const claimed = await tx
      .update(friendRequests)
      .set({ status: 'accepted', resolvedAt: now })
      .where(and(eq(friendRequests.id, requestId), eq(friendRequests.toUserId, userId), eq(friendRequests.status, 'pending')))
      .returning({ id: friendRequests.id });
    if (!claimed.length) throw requestNotFound();
    if (await isBlockedEitherWay(tx, userId, req.from)) {
      // đã chặn nhau (lời mời bị hủy bởi lệnh chặn): rollback và báo như không tìm thấy
      throw requestNotFound();
    }
    // lời mời ngược của chính tôi tới người đó (nếu có) cũng xong
    await tx
      .update(friendRequests)
      .set({ status: 'accepted', resolvedAt: now })
      .where(and(eq(friendRequests.fromUserId, userId), eq(friendRequests.toUserId, req.from), eq(friendRequests.status, 'pending')));
    const f = await createFriendship(tx, userId, req.from, now);
    return { friendshipId: f.id };
  });
  bus?.invalidateForeground([userId, req.from], { t: 'friend', change: 'accepted' });
  return result;
}
