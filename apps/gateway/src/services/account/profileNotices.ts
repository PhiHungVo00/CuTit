import { and, count, desc, eq, isNull } from 'drizzle-orm';
import type { AdminProfileNotice, ProfileNotice, ProfileNoticeReason, ProfileNoticeTarget } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import type { Tx } from '../admin/audit.js';

const { profileNotices: notices } = schema;
const TARGETS: ProfileNoticeTarget[] = ['avatar', 'name'];

/** Người học đã đổi ảnh/tên (hoặc có lời nhắc mới thay cái cũ): đóng các lời nhắc còn mở của mục đó */
export async function resolveProfileNotices(db: Db | Tx, userId: string, target: ProfileNoticeTarget, now: Date): Promise<void> {
  await db.update(notices).set({ doneAt: now }).where(and(eq(notices.userId, userId), eq(notices.target, target), isNull(notices.doneAt)));
}

/** Mỗi mục chỉ giữ một lời nhắc mới nhất: bảng không phình theo số lần nhắc, nhật ký quản trị vẫn đủ lịch sử */
export async function addProfileNotice(tx: Tx, userId: string, n: { target: ProfileNoticeTarget; kind: 'change' | 'removed'; reason: ProfileNoticeReason }, now: Date): Promise<void> {
  await tx.delete(notices).where(and(eq(notices.userId, userId), eq(notices.target, n.target)));
  await tx.insert(notices).values({ userId, ...n, createdAt: now });
}

const waiting = (userId: string) => and(eq(notices.userId, userId), isNull(notices.seenAt), isNull(notices.doneAt));

export async function waitingProfileNotices(db: Db, userId: string): Promise<ProfileNotice[]> {
  const rows = await db.select().from(notices).where(waiting(userId)).orderBy(desc(notices.createdAt)).limit(TARGETS.length);
  return rows.map((r) => ({ id: r.id, target: r.target, kind: r.kind, reason: r.reason, createdAt: r.createdAt.toISOString() }));
}

export async function countWaitingProfileNotices(db: Db, userId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(notices).where(waiting(userId));
  return r?.n ?? 0;
}

/** false = không có hoặc của người khác (cùng kết quả, không lộ sự tồn tại) */
export async function dismissProfileNotice(db: Db, userId: string, id: string, now: Date): Promise<boolean> {
  const rows = await db.update(notices).set({ seenAt: now }).where(and(eq(notices.id, id), waiting(userId))).returning({ id: notices.id });
  if (rows.length) return true;
  const [old] = await db.select({ id: notices.id }).from(notices).where(and(eq(notices.id, id), eq(notices.userId, userId)));
  return Boolean(old);
}

export async function adminProfileNotices(db: Db | Tx, userId: string): Promise<AdminProfileNotice[]> {
  const rows = await db.select().from(notices).where(eq(notices.userId, userId)).orderBy(desc(notices.createdAt)).limit(TARGETS.length);
  return rows.map((r) => ({
    target: r.target, kind: r.kind, reason: r.reason, createdAt: r.createdAt.toISOString(),
    seenAt: r.seenAt?.toISOString() ?? null, doneAt: r.doneAt?.toISOString() ?? null
  }));
}
