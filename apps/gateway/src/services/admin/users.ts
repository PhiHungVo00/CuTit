import { and, count, desc, eq, exists, gt, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { AdminUserDetailSchema, AdminUsersResponseSchema, type AdminUserDetail, type AdminUsersQuerySchema, type AdminUsersResponse, type UserStatus } from '@vietlearning/contracts/api';
import type { z } from 'zod';
import { schema, type Db } from '../../db/client.js';
import { encodeCursor } from '../../lib/cursor.js';
import { respond } from '../../lib/validate.js';
import { adminProfileNotices } from '../account/profileNotices.js';
import { USERNAME_RESERVE_MS } from '../auth/lifecycle.js';
import { getActiveRestriction } from '../chat/restrictions.js';
import type { Tx } from './audit.js';

/**
 * Tài khoản NGƯỜI HỌC cho trang quản trị (S4.2). Chỉ trả định danh công khai trong app và số đếm: không tin nhắn, bài làm,
 * bản ghi âm; email chỉ ở dạng che (`identities.display`).
 */
const { users, socialProfiles, identities, refreshTokens } = schema;

/** Ký tự đại diện của LIKE trong chuỗi người dùng gõ phải được hiểu là chữ thường ('_' hợp lệ trong tên đăng nhập) */
const likeText = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const statusOf = (u: { deleteAt: Date | null; lockedAt: Date | null }): UserStatus => (u.lockedAt ? 'locked' : u.deleteAt ? 'pending_deletion' : 'active');

const itemFields = {
  id: users.id,
  isGuest: users.isGuest,
  createdAt: users.createdAt,
  deleteAt: users.deleteAt,
  lockedAt: users.lockedAt,
  username: identities.subject,
  handle: socialProfiles.handle,
  displayName: socialProfiles.displayName,
  // viết rõ tên bảng: trong câu chọn, drizzle bỏ tên bảng của cột nội suy
  lastActiveAt: sql<string | null>`(select max(coalesce(rt.last_used_at, rt.created_at)) from refresh_tokens rt where rt.user_id = "users"."id")`
};
type ItemRow = { id: string; isGuest: boolean; createdAt: Date; deleteAt: Date | null; lockedAt: Date | null; username: string | null; handle: string | null; displayName: string | null; lastActiveAt: string | null };

const toItem = (r: ItemRow & { chatRestricted?: boolean }) => ({
  id: r.id,
  kind: r.isGuest ? ('guest' as const) : ('account' as const),
  status: statusOf(r),
  username: r.username,
  handle: r.handle,
  displayName: r.displayName,
  createdAt: r.createdAt.toISOString(),
  lastActiveAt: r.lastActiveAt ? new Date(r.lastActiveAt).toISOString() : null,
  chatRestricted: Boolean(r.chatRestricted)
});

const passwordIdentity = and(eq(identities.userId, users.id), eq(identities.provider, 'password'));

export async function listUsers(db: Db, q: z.output<typeof AdminUsersQuerySchema>, cursor: { t: string; i: string } | null, now = new Date()): Promise<AdminUsersResponse> {
  let match: SQL | undefined;
  if (q.q) {
    const text = likeText(q.q);
    const contains = `%${text}%`;
    match = or(
      sql`${identities.subject} ilike ${contains}`,
      sql`${socialProfiles.handle} ilike ${contains}`,
      sql`${socialProfiles.displayName} ilike ${contains}`,
      // mã rút gọn 8 ký tự hiện ở góp ý/báo cáo, hoặc cả mã
      /^[0-9a-f-]{4,36}$/i.test(q.q) ? sql`${users.id}::text like ${q.q.toLowerCase() + '%'}` : undefined,
      q.q.includes('@')
        ? exists(
            db
              .select({ one: sql`1` })
              .from(sql`identities e`)
              .where(sql`e.user_id = ${users.id} and e.provider = 'email' and e.subject = ${q.q.toLowerCase()}`)
          )
        : undefined
    );
  }
  const status =
    q.status === 'locked'
      ? isNotNull(users.lockedAt)
      : q.status === 'pending_deletion'
        ? and(isNull(users.lockedAt), isNotNull(users.deleteAt))
        : q.status === 'active'
          ? and(isNull(users.lockedAt), isNull(users.deleteAt))
          : undefined;
  const restricted = sql<boolean>`exists (select 1 from chat_restrictions cr where cr.user_id = "users"."id" and cr.lifted_at is null and (cr.until is null or cr.until > ${now.toISOString()}::timestamptz))`;
  const rows = await db
    .select({ ...itemFields, chatRestricted: restricted, createdAtText: sql<string>`${users.createdAt}::text` })
    .from(users)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, users.id))
    .leftJoin(identities, passwordIdentity)
    .where(
      and(
        match,
        status,
        q.kind ? eq(users.isGuest, q.kind === 'guest') : undefined,
        q.chatRestricted === 'true' ? restricted : q.chatRestricted === 'false' ? sql`not (${restricted})` : undefined,
        cursor ? sql`(${users.createdAt}, ${users.id}) < (${cursor.t}::timestamptz, ${cursor.i}::uuid)` : undefined
      )
    )
    .orderBy(desc(users.createdAt), desc(users.id))
    .limit(q.limit + 1);
  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return respond(AdminUsersResponseSchema, {
    items: page.map(toItem),
    nextCursor: rows.length > q.limit && last ? encodeCursor(last.createdAtText, last.id) : null
  });
}

export async function loadUserDetail(db: Db | Tx, id: string, now: Date): Promise<AdminUserDetail | null> {
  const [r] = await db
    .select({ ...itemFields, level: users.level, lockedReason: users.lockedReason })
    .from(users)
    .leftJoin(socialProfiles, eq(socialProfiles.userId, users.id))
    .leftJoin(identities, passwordIdentity)
    .where(eq(users.id, id));
  if (!r) return null;
  const ids = await db
    .select({ provider: identities.provider, display: identities.display, createdAt: identities.createdAt, lastUsedAt: identities.lastUsedAt })
    .from(identities)
    .where(eq(identities.userId, id))
    .orderBy(identities.createdAt);
  const liveSession = and(eq(refreshTokens.userId, id), isNull(refreshTokens.revokedAt), gt(refreshTokens.expiresAt, now));
  const [live] = await db.select({ n: count() }).from(refreshTokens).where(liveSession);
  // Token xoay vòng mỗi lần làm mới nên created_at của token còn sống là lần dùng gần nhất của phiên
  const lastUsedAt = sql<string>`max(${refreshTokens.createdAt})`;
  const apps = await db
    .select({ channel: refreshTokens.appChannel, build: refreshTokens.appBuild, lastUsedAt })
    .from(refreshTokens)
    .where(liveSession)
    .groupBy(refreshTokens.appChannel, refreshTokens.appBuild)
    .orderBy(desc(lastUsedAt))
    .limit(8);
  const [xp] = await db.select({ n: sql<string>`coalesce(sum(${schema.xpEvents.amount}), 0)` }).from(schema.xpEvents).where(eq(schema.xpEvents.userId, id));
  const [lessons] = await db.select({ n: count() }).from(schema.lessonProgress).where(and(eq(schema.lessonProgress.userId, id), eq(schema.lessonProgress.status, 'completed')));
  const [days] = await db.select({ n: count() }).from(schema.dailyActivity).where(eq(schema.dailyActivity.userId, id));
  const [friends] = await db.select({ n: count() }).from(schema.friendships).where(or(eq(schema.friendships.userA, id), eq(schema.friendships.userB, id)));
  const [feedback] = await db.select({ n: count() }).from(schema.feedbackReports).where(eq(schema.feedbackReports.userId, id));
  const [reports] = await db.select({ n: count() }).from(schema.chatReports).where(eq(schema.chatReports.reportedUserId, id));
  const restriction = await getActiveRestriction(db, id, now);
  return respond(AdminUserDetailSchema, {
    ...toItem(r),
    deleteAt: r.deleteAt ? r.deleteAt.toISOString() : null,
    lock: r.lockedAt ? { at: r.lockedAt.toISOString(), reason: r.lockedReason ?? '' } : null,
    identities: ids.map((i) => ({ provider: i.provider, display: i.display, createdAt: i.createdAt.toISOString(), lastUsedAt: i.lastUsedAt ? i.lastUsedAt.toISOString() : null })),
    level: r.level,
    activeSessions: live!.n,
    xp: Number(xp!.n),
    lessonsCompleted: lessons!.n,
    activeDays: days!.n,
    friends: friends!.n,
    feedbackCount: feedback!.n,
    reportsAgainst: reports!.n,
    chatRestricted: Boolean(restriction),
    chatRestriction: restriction
      ? {
          until: restriction.until ? restriction.until.toISOString() : null,
          reason: restriction.reason,
          createdAt: restriction.createdAt.toISOString()
        }
      : null,
    apps: apps.map((a) => ({ channel: a.channel ?? ('unknown' as const), build: a.build, lastUsedAt: new Date(a.lastUsedAt).toISOString() })),
    profileNotices: await adminProfileNotices(db, id)
  });
}

export type LockChange = 'changed' | 'unchanged' | 'not_found';

/** Khóa (gọi TRONG transaction có nhật ký). Đã khóa rồi => giữ nguyên lần khóa đầu, không ghi đè lý do. */
export async function lockUser(tx: Tx, id: string, by: string, reason: string, now: Date): Promise<LockChange> {
  const [u] = await tx.select({ lockedAt: users.lockedAt }).from(users).where(eq(users.id, id)).for('update');
  if (!u) return 'not_found';
  if (u.lockedAt) return 'unchanged';
  await tx.update(users).set({ lockedAt: now, lockedReason: reason, lockedBy: by }).where(eq(users.id, id));
  return 'changed';
}

export async function unlockUser(tx: Tx, id: string): Promise<LockChange> {
  const [u] = await tx.select({ lockedAt: users.lockedAt }).from(users).where(eq(users.id, id)).for('update');
  if (!u) return 'not_found';
  if (!u.lockedAt) return 'unchanged';
  await tx.update(users).set({ lockedAt: null, lockedReason: null, lockedBy: null }).where(eq(users.id, id));
  return 'changed';
}

/** Tên thay thế khi chủ app gỡ tên hiển thị không phù hợp: tên bạn bè nếu có. Người học đặt lại được ở Hồ sơ. */
export async function resetDisplayName(tx: Tx, id: string, now: Date): Promise<LockChange> {
  const [p] = await tx
    .select({ displayName: socialProfiles.displayName, handle: socialProfiles.handle })
    .from(socialProfiles)
    .where(eq(socialProfiles.userId, id))
    .for('update');
  if (!p) return 'not_found';
  const next = p.handle ?? 'Người học';
  if (p.displayName === next) return 'unchanged';
  await tx.update(socialProfiles).set({ displayName: next, updatedAt: now }).where(eq(socialProfiles.userId, id));
  return 'changed';
}

/** Bỏ tên bạn bè, giữ chỗ tên cũ trong 30 ngày (reserved_usernames) và xóa thời điểm đổi để người học đặt tên mới ngay. */
export async function resetHandle(tx: Tx, id: string, now: Date): Promise<LockChange> {
  const [p] = await tx
    .select({ handle: socialProfiles.handle })
    .from(socialProfiles)
    .where(eq(socialProfiles.userId, id))
    .for('update');
  if (!p?.handle) return 'unchanged';
  await tx
    .update(socialProfiles)
    .set({ handle: null, handleChangedAt: null, updatedAt: now })
    .where(eq(socialProfiles.userId, id));
  const until = new Date(now.getTime() + USERNAME_RESERVE_MS);
  await tx
    .insert(schema.reservedUsernames)
    .values({ username: p.handle.toLowerCase(), until })
    .onConflictDoUpdate({
      target: schema.reservedUsernames.username,
      set: { until: sql`greatest(${schema.reservedUsernames.until}, ${until.toISOString()}::timestamptz)` }
    });
  return 'changed';
}
