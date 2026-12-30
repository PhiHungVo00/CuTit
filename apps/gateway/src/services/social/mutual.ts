import { sql, type SQL } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import { chatEligibleSql } from './eligibility.js';

/**
 * Bạn chung. Chỉ đếm và nêu tên những người bạn của `me` đang bật "Gợi ý mình cho người khác" và qua cổng chat: khách
 * và người chưa có tên bạn bè chưa tới được công tắc nên không được dùng làm cầu nối.
 * Tên nêu ra luôn là bạn của người xem, nên người xem không biết thêm một cái tên lạ nào.
 */
export const mutualCtes = (me: string, now: Date): SQL => sql`
  friend as (
    select case when f.user_a = ${me}::uuid then f.user_b else f.user_a end as id
    from friendships f
    where f.user_a = ${me}::uuid or f.user_b = ${me}::uuid
  ), bridge as (
    select friend.id, p.display_name as name
    from friend
    join social_profiles p on p.user_id = friend.id and p.suggestible
    where ${chatEligibleSql(sql`friend.id`, now)}
  ), mutual as (
    select case when f.user_a = bridge.id then f.user_b else f.user_a end as id, count(*)::int as n,
      (array_agg(bridge.name order by bridge.name, bridge.id))[1] as name1,
      (array_agg(bridge.name order by bridge.name, bridge.id))[2] as name2
    from bridge
    join friendships f on f.user_a = bridge.id or f.user_b = bridge.id
    group by 1
  )`;

export interface Mutual {
  mutualFriends: number;
  /** tối đa hai tên, xếp theo tên */
  mutualNames: string[];
}
export type MutualRow = { mutualFriends: number; name1: string | null; name2: string | null };
export const toMutual = (r: MutualRow): Mutual => ({ mutualFriends: r.mutualFriends, mutualNames: [r.name1, r.name2].filter((n): n is string => !!n) });

/** postgres-js trả mảng, PGlite trả { rows } */
export const rowsOf = <T>(res: unknown): T[] => (Array.isArray(res) ? res : (res as { rows: T[] }).rows);

/** Bạn chung của `me` với từng người đã có mặt trên màn của `me` (vd. người vừa gửi lời mời). Không có thì vắng trong Map. */
export async function mutualWith(db: Db, me: string, others: string[], now: Date): Promise<Map<string, Mutual>> {
  if (!others.length) return new Map();
  const ids = sql.join(others.map((id) => sql`${id}::uuid`), sql`, `);
  const res = await db.execute(sql`
    with ${mutualCtes(me, now)}
    select id as "userId", n as "mutualFriends", name1, name2 from mutual where id in (${ids})
  `);
  return new Map(rowsOf<MutualRow & { userId: string }>(res).map((r) => [r.userId, toMutual(r)]));
}
