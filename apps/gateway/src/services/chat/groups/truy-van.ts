import { and, asc, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { CHAT_LIMITS, ChatErrorCode } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../../db/client.js';
import { GatewayError } from '../../../pipeline/RequestPipeline.js';
import {
  notMember,
  badRequest,
  type MemberRow,
  type ConvRow
} from './noi-bo.js';

const { conversations, conversationMembers, chatMessages, socialProfiles } = schema;

// ───────────────────────────── đọc: danh sách thành viên, "đã xem bởi" ─────────────────────────────

const encodeCursor = (a: string, b: string): string => Buffer.from(`${a}|${b}`).toString('base64url');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** `timestamptz::text` của Postgres (GIỮ micro giây; `Date`/ISO của JS chỉ có mili giây nên cursor lặp dòng) */
const PG_TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/;
function decodeCursor(c: string | undefined, kind: 'ts+id' | 'id'): { at?: string; id: string } | null {
  if (!c) return null;
  const bad = () => badRequest('Cursor không hợp lệ');
  const parts = Buffer.from(c, 'base64url').toString().split('|');
  if (kind === 'id') {
    if (parts.length !== 1 || !UUID_RE.test(parts[0])) throw bad();
    return { id: parts[0] };
  }
  if (parts.length !== 2 || !PG_TS_RE.test(parts[0]) || !UUID_RE.test(parts[1])) throw bad();
  const year = Number(parts[0].slice(0, 4));
  if (Number.isNaN(new Date(parts[0].replace(' ', 'T').replace(/([+-]\d{2})$/, '$1:00')).getTime()) || year < 2000 || year > 2200) throw bad();
  return { at: parts[0], id: parts[1] };
}

async function requireGroupMember(db: Db, userId: string, cid: string): Promise<{ conv: ConvRow; me: MemberRow }> {
  const [row] = await db
    .select({ conv: conversations, me: conversationMembers })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
  if (!row) throw notMember();
  if (row.conv.kind !== 'group') throw new GatewayError(404, ChatErrorCode.conversationNotFound, 'Đây không phải nhóm');
  return row;
}

/** Danh sách thành viên đang ở trong nhóm (cũ nhất trước), phân trang theo (joined_at, id) — dùng chỉ mục khóa chính (conversation_id, user_id). */
export async function listMembers(
  db: Db,
  userId: string,
  cid: string,
  opts: { cursor?: string; limit?: number } = {}
): Promise<{ members: Array<{ id: string; displayName: string; role: 'owner' | 'admin' | 'member'; joinedAt: string }>; nextCursor: string | null }> {
  await requireGroupMember(db, userId, cid);
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? CHAT_LIMITS.pageDefault) || CHAT_LIMITS.pageDefault, 1), CHAT_LIMITS.pageMax);
  const cur = decodeCursor(opts.cursor, 'ts+id');
  const rows = await db
    .select({ id: conversationMembers.userId, name: socialProfiles.displayName, role: conversationMembers.role, joinedAt: conversationMembers.joinedAt, joinedText: sql<string>`${conversationMembers.joinedAt}::text` })
    .from(conversationMembers)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, conversationMembers.userId))
    .where(
      and(
        eq(conversationMembers.conversationId, cid),
        isNull(conversationMembers.leftAt),
        cur ? sql`(${conversationMembers.joinedAt}, ${conversationMembers.userId}) > (${cur.at!}::timestamptz, ${cur.id}::uuid)` : undefined
      )
    )
    .orderBy(asc(conversationMembers.joinedAt), asc(conversationMembers.userId))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    members: page.map((r) => ({ id: r.id, displayName: r.name ?? '', role: r.role, joinedAt: r.joinedAt.toISOString() })),
    nextCursor: rows.length > limit && last ? encodeCursor(last.joinedText, last.id) : null
  };
}

/**
 * "Đã xem bởi N" cho nhóm lớn (tải lười, phân trang). Chỉ tính người đã đọc tới `seq` VÀ có quyền thấy tin đó (`joined_seq < seq`),
 * bật "đã xem" — và đối xứng: người xem tắt "đã xem" của mình thì không thấy của người khác (spec 5.7). Không tính chính người hỏi.
 */
export async function listReaders(
  db: Db,
  userId: string,
  cid: string,
  seq: number,
  opts: { cursor?: string; limit?: number } = {}
): Promise<{ count: number; readers: Array<{ id: string; displayName: string }>; nextCursor: string | null }> {
  const { me: requester } = await requireGroupMember(db, userId, cid);
  // tin có từ trước khi người hỏi vào nhóm: họ không có quyền thấy ⇒ không cho biết ai đã xem
  if (seq <= requester.joinedSeq) return { count: 0, readers: [], nextCursor: null };
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? CHAT_LIMITS.pageDefault) || CHAT_LIMITS.pageDefault, 1), CHAT_LIMITS.pageMax);
  const [mine] = await db.select({ v: sql<boolean>`coalesce(${socialProfiles.showReadReceipts}, true)` }).from(socialProfiles).where(eq(socialProfiles.userId, userId));
  if (mine && mine.v === false) return { count: 0, readers: [], nextCursor: null };
  const cur = decodeCursor(opts.cursor, 'id');
  // người gửi tin đó luôn có last_read_seq ≥ seq nhưng không phải "người đã xem"
  const [msg] = await db.select({ s: chatMessages.senderId }).from(chatMessages).where(and(eq(chatMessages.conversationId, cid), eq(chatMessages.seq, seq)));
  const base = and(
    msg?.s ? ne(conversationMembers.userId, msg.s) : undefined,
    eq(conversationMembers.conversationId, cid),
    isNull(conversationMembers.leftAt),
    ne(conversationMembers.userId, userId),
    sql`${conversationMembers.lastReadSeq} >= ${seq}`,
    sql`${conversationMembers.joinedSeq} < ${seq}`,
    sql`coalesce(${socialProfiles.showReadReceipts}, true)`
  );
  const [c] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(conversationMembers)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, conversationMembers.userId))
    .where(base);
  const rows = await db
    .select({ id: conversationMembers.userId, name: socialProfiles.displayName })
    .from(conversationMembers)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, conversationMembers.userId))
    .where(and(base, cur ? gt(conversationMembers.userId, cur.id) : undefined))
    .orderBy(asc(conversationMembers.userId))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  return {
    count: c?.n ?? 0,
    readers: page.map((r) => ({ id: r.id, displayName: r.name ?? '' })),
    nextCursor: rows.length > limit && page.length ? Buffer.from(page[page.length - 1].id).toString('base64url') : null
  };
}
