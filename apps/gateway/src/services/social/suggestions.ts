import { and, desc, eq, sql } from 'drizzle-orm';
import { CHAT_LIMITS, FriendErrorCode, type FriendRequestCreateResponse, type OutgoingFriendRequest } from '@vietlearning/contracts/api';
import { FRIEND_SUGGESTIONS_MAX, SUGGESTION_GONE, type FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { hmacHex } from '../auth/otp.js';
import { chatEligibleSql } from './eligibility.js';
import { mutualCtes, rowsOf, toMutual, type Mutual, type MutualRow } from './mutual.js';
import { createSuggestedRequest, type RequestEnv } from './requests.js';

/**
 * Gợi ý kết bạn. Người được gợi ý phải có đường nối thật với người xem: có bạn chung, hoặc đang cùng một nhóm học.
 * Xếp theo số bạn chung, rồi số nhóm chung (phép đếm thường, không phải thuật toán tự viết của mục 3 AGENTS.md).
 *
 * KHÔNG gợi ý: người lạ; người đã là bạn; hai bên chặn nhau; đã có lời mời (chờ, từ chối hoặc từng chấp nhận) giữa hai
 * người; một trong hai đã bỏ qua, chặn hay hủy kết bạn người kia; người tắt "tìm thấy" hoặc tắt gợi ý; người không qua cổng chat.
 * Cầu nối cũng phải qua cổng chat và bật gợi ý (`mutual.ts`), nên danh sách bạn của người đã tắt không lộ qua "bạn chung".
 * Trả về chỉ tên hiển thị + lý do; `id` là mã mờ gắn với NGƯỜI XEM, không phải id người dùng.
 */
type Candidate = Mutual & { userId: string; displayName: string; sharedGroup: string | null };

/** Mời hay bỏ qua thì tìm rộng hơn danh sách đang hiện: thứ hạng có thể vừa đổi sau khi màn đã tải */
const LOOKUP_MAX = 500;

const gone = () => new GatewayError(404, SUGGESTION_GONE, 'Gợi ý này không còn nữa');
const opaqueId = (key: string, viewer: string, userId: string) => hmacHex(key, `friend-suggestion:${viewer}:${userId}`).slice(0, 32);

async function candidates(db: Db, me: string, now: Date, limit: number, pendingTargets?: readonly string[]): Promise<Candidate[]> {
  const pendingLabels = Boolean(pendingTargets?.length);
  const res = await db.execute(sql`
    with ${mutualCtes(me, now)}, grouped as (
      select other.user_id as id, count(*)::int as n,
        (array_agg(c.title order by c.last_message_at desc nulls last, c.id))[1] as title
      from conversation_members mine
      join conversations c on c.id = mine.conversation_id and c.kind = 'group'
      join conversation_members other on other.conversation_id = c.id and other.left_at is null and other.user_id <> mine.user_id
      where mine.user_id = ${me}::uuid and mine.left_at is null
      group by 1
    )
    select p.user_id as "userId", p.display_name as "displayName", coalesce(m.n, 0) as "mutualFriends", m.name1, m.name2, g.title as "sharedGroup"
    from mutual m
    full join grouped g on g.id = m.id
    join social_profiles p on p.user_id = coalesce(m.id, g.id)
    where p.user_id <> ${me}::uuid
      and p.discoverable and p.suggestible
      and not exists (select 1 from friend where friend.id = p.user_id)
      and not exists (
        select 1 from user_blocks b
        where (b.blocker_id = ${me}::uuid and b.blocked_id = p.user_id) or (b.blocker_id = p.user_id and b.blocked_id = ${me}::uuid)
      )
      and not exists (
        select 1 from friend_requests r
        where r.status <> 'canceled'
          and ((r.from_user_id = ${me}::uuid and r.to_user_id = p.user_id) or (r.from_user_id = p.user_id and r.to_user_id = ${me}::uuid))
          ${pendingLabels ? sql`and not (r.status = 'pending' and r.from_user_id = ${me}::uuid)` : sql``}
      )
      ${pendingTargets?.length ? sql`and p.user_id in (${sql.join(pendingTargets.map(id => sql`${id}::uuid`), sql`, `)}) and exists (
        select 1 from friend_requests r where r.from_user_id = ${me}::uuid
          and r.to_user_id = p.user_id and r.status = 'pending'
      )` : sql``}
      and not exists (
        select 1 from friend_suggestion_dismissals d
        where (d.user_id = ${me}::uuid and d.dismissed_id = p.user_id) or (d.user_id = p.user_id and d.dismissed_id = ${me}::uuid)
      )
      and ${chatEligibleSql(sql`p.user_id`, now)}
    order by coalesce(m.n, 0) desc, coalesce(g.n, 0) desc, p.user_id
    limit ${limit}
  `);
  return rowsOf<MutualRow & { userId: string; displayName: string; sharedGroup: string | null }>(res).map((r) => ({
    userId: r.userId, displayName: r.displayName, ...toMutual(r), sharedGroup: r.sharedGroup
  }));
}

export async function listSuggestions(db: Db, me: string, key: string, now: Date): Promise<FriendSuggestion[]> {
  return (await candidates(db, me, now, FRIEND_SUGGESTIONS_MAX)).map(({ userId, ...shown }) => ({ id: opaqueId(key, me, userId), ...shown }));
}

/** Đọc lời mời của chính tôi để có thể hủy từ máy khác. Không mở rộng danh sách gợi ý:
 * chỉ cấp nhãn nếu cặp vẫn qua MỌI điều kiện gợi ý hiện tại (ngoại trừ chính lời mời đang chờ).
 * Lời mời bằng handle hoặc đối tượng đổi quyền riêng tư vẫn có thể hủy bằng mã của mình, không nhận tên mới. */
export async function listOutgoingRequests(db: Db, me: string, key: string, now: Date,
  suggestionsEnabled: boolean, before?: string): Promise<{ outgoing: OutgoingFriendRequest[]; outgoingNext?: string }> {
  const { friendRequests: r } = schema;
  if (before) {
    // Chủ của con trỏ vẫn đúng nếu người nhận vừa trả lời; con trỏ người khác và không có đều 404 như nhau.
    const [own] = await db.select({ id: r.id }).from(r).where(and(eq(r.id, before), eq(r.fromUserId, me)));
    if (!own) throw new GatewayError(404, FriendErrorCode.requestNotFound, 'Không tìm thấy lời mời');
  }
  const fetched = await db.select({ requestId: r.id, createdAt: r.createdAt, to: r.toUserId }).from(r)
    .where(and(eq(r.fromUserId, me), eq(r.status, 'pending'), before ? sql`(${r.createdAt}, ${r.id}) < (
      select c.created_at, c.id from friend_requests c where c.id = ${before}::uuid and c.from_user_id = ${me}::uuid
    )` : undefined))
    .orderBy(desc(r.createdAt), desc(r.id)).limit(CHAT_LIMITS.pageMax + 1);
  const rows = fetched.slice(0, CHAT_LIMITS.pageMax);
  const labels = rows.length && suggestionsEnabled
    ? new Map((await candidates(db, me, now, CHAT_LIMITS.pageMax, rows.map(row => row.to))).map(c => [c.userId, c.displayName]))
    : new Map<string, string>();
  return {
    outgoing: rows.map(row => {
      const displayName = labels.get(row.to);
      return { requestId: row.requestId, createdAt: row.createdAt.toISOString(),
        ...(displayName !== undefined ? { displayName, suggestionId: opaqueId(key, me, row.to) } : {}) };
    }),
    ...(fetched.length > rows.length ? { outgoingNext: rows[rows.length - 1].requestId } : {})
  };
}

/** Tìm lại trong danh sách HIỆN TẠI: ai vừa chặn, tắt gợi ý hay đã được mời thì mã cũ hết tác dụng */
async function resolve(db: Db, me: string, id: string, key: string, now: Date): Promise<string> {
  const userId = await suggestionOwner(db, me, id, key, now);
  if (!userId) throw gone();
  return userId;
}

/** Chủ của ảnh cạnh một gợi ý. Gợi ý không còn thì không có ảnh. */
export async function suggestionOwner(db: Db, me: string, id: string, key: string, now: Date): Promise<string | null> {
  return (await candidates(db, me, now, LOOKUP_MAX)).find((c) => opaqueId(key, me, c.userId) === id)?.userId ?? null;
}

/** Id lời mời đang chờ mà mình đã gửi cho người ở gợi ý này */
async function alreadyInvited(db: Db, me: string, id: string, key: string): Promise<string | undefined> {
  const { friendRequests: r } = schema;
  const sent = await db.select({ id: r.id, to: r.toUserId }).from(r).where(and(eq(r.fromUserId, me), eq(r.status, 'pending')));
  return sent.find((s) => opaqueId(key, me, s.to) === id)?.id;
}

export async function inviteSuggestion(db: Db, me: string, id: string, key: string, env: RequestEnv): Promise<FriendRequestCreateResponse> {
  // Lần trước đã gửi nhưng máy không nhận được câu trả lời (mạng yếu): bấm lại thì báo đã gửi, không báo "không còn"
  const requestId = await alreadyInvited(db, me, id, key);
  if (requestId) return { status: 'pending', requestId };
  const target = await resolve(db, me, id, key, env.now);
  try {
    return await createSuggestedRequest(db, me, target, env);
  } catch (err) {
    // vừa bị chặn, vừa thành bạn, hay người nhận đầy lời mời: cùng một câu "không còn"
    const code = err instanceof GatewayError ? err.code : undefined;
    if (code === FriendErrorCode.handleNotFound || code === FriendErrorCode.alreadyFriends) throw gone();
    throw err;
  }
}

export async function dismissSuggestion(db: Db, me: string, id: string, key: string, now: Date): Promise<void> {
  const target = await resolve(db, me, id, key, now);
  await db.insert(schema.friendSuggestionDismissals).values({ userId: me, dismissedId: target, createdAt: now }).onConflictDoNothing();
}
