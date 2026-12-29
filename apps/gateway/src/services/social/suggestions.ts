import { eq, inArray, sql } from 'drizzle-orm';
import { FriendErrorCode, type FriendRequestCreateResponse } from '@vietlearning/contracts/api';
import { FRIEND_SUGGESTIONS_MAX, SUGGESTION_GONE, type FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { hmacHex } from '../auth/otp.js';
import { chatEligibilityFields, classifyChatUser } from './eligibility.js';
import { createSuggestedRequest, type RequestEnv } from './requests.js';

/**
 * Gợi ý kết bạn. Người được gợi ý phải có đường nối thật với người xem: có bạn chung, hoặc đang cùng một nhóm học.
 * Xếp theo số bạn chung, rồi số nhóm chung (phép đếm thường, không phải thuật toán tự viết của mục 3 AGENTS.md).
 *
 * KHÔNG gợi ý: người lạ; người đã là bạn; hai bên chặn nhau; đã có lời mời (chờ, từ chối hoặc từng chấp nhận) giữa hai
 * người; người mình đã bỏ qua hay từng hủy kết bạn; người tắt "tìm thấy" hoặc tắt gợi ý; người không qua cổng chat.
 * Người tắt gợi ý cũng không làm cầu nối, nên danh sách bạn của họ không lộ qua số "bạn chung".
 * Trả về chỉ tên hiển thị + lý do; `id` là mã mờ gắn với NGƯỜI XEM, không phải id người dùng.
 */
type Candidate = { userId: string; displayName: string; mutualFriends: number; sharedGroup: string | null };

/** Lấy dư một ít vì cổng chat lọc thêm ở bước sau */
const POOL = FRIEND_SUGGESTIONS_MAX * 3;

const gone = () => new GatewayError(404, SUGGESTION_GONE, 'Gợi ý này không còn nữa');
const opaqueId = (key: string, viewer: string, userId: string) => hmacHex(key, `friend-suggestion:${viewer}:${userId}`).slice(0, 32);

async function candidates(db: Db, me: string, now: Date): Promise<Candidate[]> {
  const res = (await db.execute(sql`
    with friend as (
      select case when f.user_a = ${me}::uuid then f.user_b else f.user_a end as id
      from friendships f
      where f.user_a = ${me}::uuid or f.user_b = ${me}::uuid
    ), bridge as (
      select friend.id
      from friend
      join users u on u.id = friend.id and u.delete_at is null and u.locked_at is null
      join social_profiles p on p.user_id = friend.id and p.suggestible
    ), mutual as (
      select case when f.user_a = bridge.id then f.user_b else f.user_a end as id, count(*)::int as n
      from bridge
      join friendships f on f.user_a = bridge.id or f.user_b = bridge.id
      group by 1
    ), grouped as (
      select other.user_id as id, count(*)::int as n,
        (array_agg(c.title order by c.last_message_at desc nulls last, c.id))[1] as title
      from conversation_members mine
      join conversations c on c.id = mine.conversation_id and c.kind = 'group'
      join conversation_members other on other.conversation_id = c.id and other.left_at is null and other.user_id <> mine.user_id
      where mine.user_id = ${me}::uuid and mine.left_at is null
      group by 1
    )
    select p.user_id as "userId", p.display_name as "displayName", coalesce(m.n, 0) as "mutualFriends", g.title as "sharedGroup"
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
      )
      and not exists (select 1 from friend_suggestion_dismissals d where d.user_id = ${me}::uuid and d.dismissed_id = p.user_id)
    order by coalesce(m.n, 0) desc, coalesce(g.n, 0) desc, p.user_id
    limit ${POOL}
  `)) as unknown as Candidate[] | { rows: Candidate[] };
  const pool = Array.isArray(res) ? res : res.rows; // postgres-js trả mảng, PGlite trả { rows }
  if (!pool.length) return [];

  // Cửa điều kiện duy nhất (eligibility.ts): khách, chưa đặt tên, bị khóa, chờ xóa đều rớt ở đây
  const { users, socialProfiles } = schema;
  const states = await db
    .select({ id: users.id, ...chatEligibilityFields(db, now) })
    .from(users)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, users.id))
    .where(inArray(users.id, pool.map((c) => c.userId)));
  const ok = new Set(states.filter((s) => classifyChatUser(s).ok).map((s) => s.id));
  return pool.filter((c) => ok.has(c.userId)).slice(0, FRIEND_SUGGESTIONS_MAX);
}

export async function listSuggestions(db: Db, me: string, key: string, now: Date): Promise<FriendSuggestion[]> {
  return (await candidates(db, me, now)).map(({ userId, ...shown }) => ({ id: opaqueId(key, me, userId), ...shown }));
}

/** Tìm lại trong danh sách HIỆN TẠI: ai vừa chặn, tắt gợi ý hay đã được mời thì mã cũ hết tác dụng */
async function resolve(db: Db, me: string, id: string, key: string, now: Date): Promise<string> {
  const hit = (await candidates(db, me, now)).find((c) => opaqueId(key, me, c.userId) === id);
  if (!hit) throw gone();
  return hit.userId;
}

export async function inviteSuggestion(db: Db, me: string, id: string, key: string, env: RequestEnv): Promise<FriendRequestCreateResponse> {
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
