import { and, eq, isNotNull, notExists, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { EVENT_BOARD_LIMIT } from '@vietlearning/contracts/api/private-event';
import { schema, type Db } from '../../db/client.js';

const { conversations, conversationMembers: members, privateEvents: events, privateEventEntries: entries,
  privateEventPreviews: previews, staffRoles, users, userBlocks: blocks } = schema;

// Người dùng truyền vào có thể là chuỗi (tham số) hoặc cột; ép ::uuid cho chuỗi.
const castId = (value: string | SQLWrapper): SQLWrapper =>
  typeof value === 'string' ? sql`${value}::uuid` : value;

/**
 * Một mảnh SQL duy nhất xét hai người (hoặc một người với chính họ) có cùng một nhóm hợp lệ với sự kiện.
 * Nhóm hợp lệ: kind='group', 2–20 thành viên chưa rời, cả hai còn trong nhóm, vào không muộn hơn lúc phát hành.
 * Chỉ dùng trong truy vấn có bảng private_events ở ngoài (cột sự kiện lấy từ truy vấn ngoài).
 */
export function sharesEligibleGroup(viewer: string | SQLWrapper, target: string | SQLWrapper): SQL {
  const v = castId(viewer);
  const t = castId(target);
  return sql`EXISTS (
    SELECT 1 FROM ${conversations} c
    JOIN ${members} a ON a.conversation_id = c.id
    JOIN ${members} b ON b.conversation_id = c.id
    WHERE c.kind = 'group'
      AND (${events.groupId} IS NULL OR c.id = ${events.groupId})
      AND a.user_id = ${v}
      AND a.left_at IS NULL
      AND a.joined_at <= ${events.publishedAt}
      AND b.user_id = ${t}
      AND b.left_at IS NULL
      AND b.joined_at <= ${events.publishedAt}
      AND (SELECT count(*) FROM ${members} r WHERE r.conversation_id = c.id AND r.left_at IS NULL) BETWEEN 2 AND 20
  )`;
}

// Sắp hạng trên toàn bộ rows (một lượt), rồi cắt tối đa 100 dòng và luôn giữ dòng của người xem.
export function rankBoard<T extends { score: number; alias: string }>(
  rows: readonly T[],
  isMine: (row: T) => boolean
): (T & { rank: number })[] {
  const sorted = [...rows].sort((a, b) => b.score - a.score || a.alias.localeCompare(b.alias));
  let rank = 1;
  let prevScore: number | undefined;
  const ranked = sorted.map((row, index) => {
    if (row.score !== prevScore) {
      rank = index + 1;
      prevScore = row.score;
    }
    return { ...row, rank };
  });
  if (ranked.length <= EVENT_BOARD_LIMIT) return ranked;
  const mineIndex = ranked.findIndex(isMine);
  if (mineIndex < EVENT_BOARD_LIMIT) return ranked.slice(0, EVENT_BOARD_LIMIT);
  return [...ranked.slice(0, EVENT_BOARD_LIMIT - 1), ranked[mineIndex]!];
}

/**
 * Điều kiện chung cho một dòng người học được lên bảng điểm của sự kiện:
 * điểm hợp lệ, không rút lui, không phải người soạn, chưa xem đáp án, không có vai trò quản trị,
 * không chặn hai chiều và có chung nhóm hợp lệ với người xem.
 * Truy vấn ngoài phải có private_events, private_event_entries (entries), users; người gọi tự chọn
 * chatEligibilityFields và lọc classifyChatUser(...).ok.
 */
export function boardEntry(db: Db, viewer: string): SQL {
  return and(
    isNotNull(entries.score),
    eq(entries.withdrawn, false),
    sql`${events.createdBy} IS DISTINCT FROM ${users.id}`,
    sharesEligibleGroup(viewer, entries.userId),
    // Nhân sự được migration 0025 chuyển sang admin_accounts giữ nguyên id nên chặn theo id.
    notExists(db.select({ x: sql`1` }).from(previews)
      .where(and(eq(previews.eventId, events.id), eq(previews.adminId, users.id)))),
    // Nhân sự được migration 0025 chuyển sang admin_accounts giữ nguyên id nên chặn theo id.
    notExists(db.select({ x: sql`1` }).from(staffRoles)
      .where(eq(staffRoles.adminId, users.id))),
    notExists(db.select({ x: sql`1` }).from(blocks).where(or(
      and(eq(blocks.blockerId, viewer), eq(blocks.blockedId, users.id)),
      and(eq(blocks.blockedId, viewer), eq(blocks.blockerId, users.id))
    )))
  )!;
}
