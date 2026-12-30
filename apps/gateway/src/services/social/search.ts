import { eq, sql, type SQL } from 'drizzle-orm';
import { FriendErrorCode, type FriendRequestCreateResponse } from '@vietlearning/contracts/api';
import { FRIEND_SEARCH_MAX_RESULTS, SEARCH_GONE, type FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { hmacHex } from '../auth/otp.js';
import { chatEligibleSql } from './eligibility.js';
import { mutualCtes, rowsOf, toMutual, type MutualRow } from './mutual.js';
import { createSuggestedRequest, type RequestEnv } from './requests.js';

/**
 * Một ô tìm bạn. Ai hiện ra: bạn bè và người đang có lời mời qua lại; người có bạn chung hoặc cùng nhóm học (và đang bật
 * gợi ý); người tự bật `findableByName`; người lạ không tìm được bằng @tên ở đây (đi đường mời có đếm số lần tra sai).
 * Không bao giờ: chính mình, người tắt `discoverable`, hai bên chặn nhau, người không qua cổng chat.
 */
const { socialProfiles } = schema;

// Bỏ dấu ngay trong SQL (PGlite không có `unaccent`): tách NFD, bỏ dấu kết hợp, ghép lại (tiếng Hàn, Nhật giữ nguyên chữ).
// JS làm đúng như SQL, nếu lệch thì gõ nguyên tên có dấu cũng không ra.
const MARKS = '[\\u0300-\\u036f]';
const fold = (s: string) =>
  s.normalize('NFD').replace(new RegExp(MARKS, 'g'), '').normalize('NFC').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
const likeLiteral = (s: string) => s.replace(/[\\%_]/g, '\\$&');

type Row = MutualRow & {
  userId: string; displayName: string; sharedGroup: string | null;
  friendshipId: string | null; sentId: string | null; receivedId: string | null;
};

async function matches(db: Db, me: string, q: string, now: Date): Promise<Row[]> {
  const handle = q.replace(/^@/, '').toLowerCase();
  const name = q.startsWith('@') ? '' : likeLiteral(fold(q));
  const folded: SQL = sql`lower(translate(normalize(regexp_replace(normalize(p.display_name, NFD), ${MARKS}, '', 'g'), NFC), 'đĐ', 'dd'))`;
  // khớp đầu BẤT KỲ chữ nào trong tên: "hung" ra "Võ Phi Hùng"
  const nameHit: SQL = name ? sql`(${folded} like ${name + '%'} or ${folded} like ${'% ' + name + '%'})` : sql`false`;
  const handleHit: SQL = sql`coalesce(lower(p.handle) = ${handle}, false)`;
  const res = await db.execute(sql`
    with ${mutualCtes(me, now)}, grouped as (
      select other.user_id as id, (array_agg(c.title order by c.last_message_at desc nulls last, c.id))[1] as title
      from conversation_members mine
      join conversations c on c.id = mine.conversation_id and c.kind = 'group'
      join conversation_members other on other.conversation_id = c.id and other.left_at is null and other.user_id <> mine.user_id
      where mine.user_id = ${me}::uuid and mine.left_at is null
      group by 1
    ), found as (
      select p.user_id as "userId", p.display_name as "displayName", coalesce(m.n, 0) as "mutualFriends", m.name1, m.name2,
        g.title as "sharedGroup", p.suggestible, p.find_link, p.named, p.exact, p.starts,
        exists (select 1 from friend_suggestion_dismissals d
          where (d.user_id = ${me}::uuid and d.dismissed_id = p.user_id) or (d.user_id = p.user_id and d.dismissed_id = ${me}::uuid)) as dismissed,
        (select f.id from friendships f
          where f.user_a = least(p.user_id, ${me}::uuid) and f.user_b = greatest(p.user_id, ${me}::uuid)) as "friendshipId",
        (select r.id from friend_requests r where r.status = 'pending' and r.from_user_id = ${me}::uuid and r.to_user_id = p.user_id limit 1) as "sentId",
        (select r.id from friend_requests r where r.status = 'pending' and r.from_user_id = p.user_id and r.to_user_id = ${me}::uuid limit 1) as "receivedId"
      from (
        select p.user_id, p.display_name, p.suggestible, p.findable_by_name as find_link,
          ${nameHit} as named, ${handleHit} as exact, ${name ? sql`${folded} like ${name + '%'}` : sql`false`} as starts
        from social_profiles p
        where p.user_id <> ${me}::uuid and p.discoverable and (${nameHit} or ${handleHit})
      ) p
      left join mutual m on m.id = p.user_id
      left join grouped g on g.id = p.user_id
      where not exists (
          select 1 from user_blocks b
          where (b.blocker_id = ${me}::uuid and b.blocked_id = p.user_id) or (b.blocker_id = p.user_id and b.blocked_id = ${me}::uuid)
        )
        and ${chatEligibleSql(sql`p.user_id`, now)}
    )
    select "userId", "displayName", "mutualFriends", name1, name2, "sharedGroup", "friendshipId", "sentId", "receivedId"
    from found
    -- @tên chỉ ra người đã là bạn hoặc đang có lời mời: tìm @tên người lạ phải đi đường mời (có đếm số lần tra sai)
    where "friendshipId" is not null or "sentId" is not null or "receivedId" is not null
      or (named and (find_link or (suggestible and not dismissed and ("mutualFriends" > 0 or "sharedGroup" is not null))))
    order by exact desc, ("friendshipId" is not null) desc, ("receivedId" is not null) desc, ("sentId" is not null) desc,
      "mutualFriends" desc, ("sharedGroup" is not null) desc, starts desc, "displayName", "userId"
    limit ${FRIEND_SEARCH_MAX_RESULTS}
  `);
  return rowsOf<Row>(res);
}

const opaqueId = (key: string, viewer: string, userId: string) => hmacHex(key, `friend-search:${viewer}:${userId}`).slice(0, 32);

export async function searchPeople(db: Db, me: string, q: string, key: string, now: Date): Promise<FriendSearchResult[]> {
  return (await matches(db, me, q, now)).map((r) => ({
    id: opaqueId(key, me, r.userId),
    displayName: r.displayName,
    ...(r.friendshipId
      ? { relation: 'friend' as const, refId: r.friendshipId }
      : r.receivedId
        ? { relation: 'received' as const, refId: r.receivedId }
        : r.sentId
          ? { relation: 'sent' as const, refId: r.sentId }
          : { relation: 'none' as const, refId: null }),
    ...toMutual(r),
    sharedGroup: r.sharedGroup
  }));
}

/** Chạy lại đúng câu tìm: ai vừa chặn hay tắt tìm theo tên thì mã cũ hết tác dụng */
export async function inviteFound(db: Db, me: string, q: string, id: string, key: string, env: RequestEnv): Promise<FriendRequestCreateResponse> {
  const hit = (await matches(db, me, q, env.now)).find((r) => opaqueId(key, me, r.userId) === id);
  if (!hit) throw new GatewayError(404, SEARCH_GONE, 'Không còn tìm thấy người này');
  try {
    return await createSuggestedRequest(db, me, hit.userId, env);
  } catch (e) {
    if (e instanceof GatewayError && e.code === FriendErrorCode.handleNotFound) throw new GatewayError(404, SEARCH_GONE, 'Không còn tìm thấy người này');
    throw e;
  }
}

export async function findableByName(db: Db, me: string): Promise<boolean> {
  const [p] = await db.select({ on: socialProfiles.findableByName }).from(socialProfiles).where(eq(socialProfiles.userId, me));
  return p?.on ?? false;
}

/** `false` khi người dùng chưa đặt tên hiển thị (chưa có hồ sơ bạn bè) */
export async function setFindableByName(db: Db, me: string, on: boolean, now: Date): Promise<boolean> {
  const done = await db.update(socialProfiles).set({ findableByName: on, updatedAt: now })
    .where(eq(socialProfiles.userId, me)).returning({ u: socialProfiles.userId });
  return done.length > 0;
}
