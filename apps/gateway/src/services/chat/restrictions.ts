import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';
import { WsCloseCode } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import type { RealtimeHub } from '../realtime/RealtimeHub.js';
import { invalidateChatEligibility } from '../social/eligibility.js';
import type { Tx } from './conversations.js';

const { chatRestrictions } = schema;

/**
 * Khóa chat (dự án 4, Task 17). Chỉ chặn chat/gọi/nhóm/lời mời bằng handle (cổng `chatEligibility` đọc bảng này); học tập KHÔNG bị ảnh hưởng.
 * `until` NULL = vĩnh viễn; hết hạn thì cổng tự bỏ qua (không cần job), `lifted_at` là gỡ thủ công.
 */
export interface RestrictArgs {
  userId: string;
  reason: string;
  until: Date | null;
  reportId?: string | null;
  /** NULL = CLI */
  createdBy: string | null;
  now: Date;
}

/** Ghi một khóa (gọi TRONG transaction của thao tác quản trị). Trả id khóa. */
export async function restrictUser(tx: Tx | Db, a: RestrictArgs): Promise<string> {
  const [row] = await tx
    .insert(chatRestrictions)
    .values({ userId: a.userId, reason: a.reason.slice(0, 500), until: a.until, reportId: a.reportId ?? null, createdBy: a.createdBy, createdAt: a.now })
    .returning({ id: chatRestrictions.id });
  return row.id;
}

/** Gỡ mọi khóa chưa gỡ (kể cả đã hết hạn); trả số dòng đã gỡ. */
export async function liftRestrictions(tx: Tx | Db, userId: string, now: Date): Promise<number> {
  const rows = await tx
    .update(chatRestrictions)
    .set({ liftedAt: now })
    .where(and(eq(chatRestrictions.userId, userId), isNull(chatRestrictions.liftedAt)))
    .returning({ id: chatRestrictions.id });
  return rows.length;
}

export interface ActiveRestriction {
  until: Date | null;
  reason: string;
  createdAt: Date;
}

/**
 * Khóa chat đang hiệu lực (ưu tiên khóa vĩnh viễn rồi hạn xa nhất, mới nhất nếu bằng).
 * Cùng điều kiện với `hasActiveRestriction`: chưa gỡ (`lifted_at IS NULL`) và chưa hết hạn.
 */
export async function getActiveRestriction(db: Db | Tx, userId: string, now: Date): Promise<ActiveRestriction | null> {
  const [r] = await db
    .select({ until: chatRestrictions.until, reason: chatRestrictions.reason, createdAt: chatRestrictions.createdAt })
    .from(chatRestrictions)
    .where(and(eq(chatRestrictions.userId, userId), isNull(chatRestrictions.liftedAt), or(isNull(chatRestrictions.until), gt(chatRestrictions.until, now))))
    .orderBy(sql`${chatRestrictions.until} is null desc`, desc(chatRestrictions.until), desc(chatRestrictions.createdAt))
    .limit(1);
  return r ?? null;
}

export async function hasActiveRestriction(db: Db | Tx, userId: string, now: Date): Promise<boolean> {
  const [r] = await db
    .select({ id: chatRestrictions.id })
    .from(chatRestrictions)
    .where(and(eq(chatRestrictions.userId, userId), isNull(chatRestrictions.liftedAt), or(isNull(chatRestrictions.until), gt(chatRestrictions.until, now))))
    .limit(1);
  return Boolean(r);
}

/**
 * Hiệu lực NGAY sau khi commit: bỏ cache điều kiện (60 giây) và đóng mọi kết nối WS của người đó bằng 4403.
 * `hub` vắng (CLI chạy ngoài Gateway): chỉ còn cache hết hạn trong ≤ 60 giây ở tiến trình Gateway.
 */
export function enforceRestrictionNow(userId: string, hub?: Pick<RealtimeHub, 'closeUser'> | null): void {
  invalidateChatEligibility(userId);
  hub?.closeUser(userId, WsCloseCode.forbidden, 'chat_restricted');
}

export function invalidateAfterLift(userId: string): void {
  invalidateChatEligibility(userId);
}
