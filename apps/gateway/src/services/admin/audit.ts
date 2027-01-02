import { and, desc, eq, gte, inArray, lt, or, sql } from 'drizzle-orm';
import type { AuditAction } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { shortUserAgent } from '../audit/audit.js';
import { labelOf } from '../content/workflow.js';

/**
 * Nhật ký quản trị `admin_audit_log` (spec §5.5): CHỈ THÊM (trigger ở DB chặn sửa/xóa), ghi trong CÙNG transaction với thao tác
 * => thao tác lỗi/hoàn tác thì không có dòng nhật ký, và không ghi được nhật ký thì thao tác cũng không xảy ra.
 * KHÔNG dùng `audit.record` (bắn-rồi-quên) cho việc này. KHÔNG đưa mật khẩu, mã, token, bí mật vào `meta`.
 */
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export interface AdminAuditEntry {
  /** null khi `actorKind='cli'` (ràng buộc ở DB) hoặc lần đăng nhập sai không xác định được người */
  actorUserId: string | null;
  actorKind: 'user' | 'cli';
  action: AuditAction;
  targetType: string;
  targetId?: string | null;
  meta?: Record<string, unknown>;
  ipHash?: string | null;
  userAgent?: string | null;
}

/** Thêm một dòng nhật ký bằng kết nối/transaction đang có (nơi gọi tự bảo đảm cùng transaction với thao tác) */
export async function insertAdminAudit(tx: Tx | Db, entry: AdminAuditEntry): Promise<void> {
  await tx.insert(schema.adminAuditLog).values({
    actorUserId: entry.actorKind === 'cli' ? null : entry.actorUserId,
    actorKind: entry.actorKind,
    action: entry.action,
    targetType: entry.targetType,
    targetId: entry.targetId ?? null,
    meta: entry.meta ?? {},
    ipHash: entry.ipHash ?? null,
    userAgent: shortUserAgent(entry.userAgent ?? undefined)
  });
}

/**
 * Chạy `fn` trong một transaction và ghi nhật ký ở CUỐI cùng transaction đó.
 * `fn` ném lỗi => rollback, 0 dòng nhật ký. Ghi nhật ký lỗi => rollback luôn cả `fn`.
 * Chỉ dùng `tx` bên trong `fn` (PGlite chỉ một kết nối: đụng `db` ngoài transaction sẽ treo).
 */
export async function withAdminAudit<T>(db: Db, entry: AdminAuditEntry, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    const result = await fn(tx);
    await insertAdminAudit(tx, entry);
    return result;
  });
}

export const AUDIT_PAGE_DEFAULT = 50;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTENT_ENTRY_TARGET_TYPES = new Set([
  'course', 'unit', 'word', 'sentence', 'letter', 'rime', 'syllable', 'media',
  'situation', 'story', 'dialogue', 'roleplay_scenario', 'culture_card',
  'honorific_pair', 'dialect_entry', 'app_page', 'placement_question',
  'tone_set', 'pitch_reference'
]);
const likeText = (s: string): string => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const cleanLabel = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const flat = value.replace(/\s+/g, ' ').trim();
  if (!flat) return null;
  return flat.length > 200 ? `${flat.slice(0, 199)}…` : flat;
};

export interface AdminAuditFilter {
  action?: string;
  /** Lọc người làm: 'cli' (không phân biệt hoa thường), tên đăng nhập quản trị (chứa), hoặc đầu mã admin (hex 4–36 ký tự). */
  actor?: string;
  /** mốc bắt đầu (bao gồm) */
  from?: Date;
  /** mốc kết thúc (không bao gồm) */
  toBefore?: Date;
}

/** Đọc nhật ký mới nhất lên đầu (cho test và Task 5) */
export async function listAdminAudit(db: Db, limit = AUDIT_PAGE_DEFAULT, beforeId?: number, filter: AdminAuditFilter = {}) {
  const t = schema.adminAuditLog;
  const trimmedActor = filter.actor?.trim();
  const actorCond = trimmedActor
    ? (() => {
        const lower = trimmedActor.toLowerCase();
        const contains = `%${likeText(lower)}%`;
        return or(
          lower === 'cli' ? eq(t.actorKind, 'cli') : undefined,
          sql`exists (select 1 from ${schema.adminAccounts} aa where aa.id = ${t.actorUserId} and aa.username ilike ${contains} escape '\\')`,
          /^[0-9a-f-]{4,36}$/i.test(trimmedActor) ? sql`${t.actorUserId}::text like ${lower + '%'}` : undefined
        );
      })()
    : undefined;
  const conds = [
    beforeId ? lt(t.id, beforeId) : undefined,
    filter.action ? eq(t.action, filter.action) : undefined,
    actorCond,
    filter.from ? gte(t.createdAt, filter.from) : undefined,
    filter.toBefore ? lt(t.createdAt, filter.toBefore) : undefined
  ].filter((c): c is NonNullable<typeof c> => Boolean(c));
  return db
    .select()
    .from(t)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(t.id))
    .limit(limit);
}

/**
 * Tra theo lô tên đăng nhập người làm (`admin_accounts`) và nhãn ngắn đối tượng (khi có).
 * Không bao giờ đọc email, nội dung góp ý, báo cáo chat hay tên tệp nhập gốc.
 */
function showsLearnerName(action: string): boolean {
  return action !== 'user.create' && action !== 'user.delete';
}

export async function enrichAdminAuditRows<T extends { id: number; actorUserId: string | null; action: string; targetType: string; targetId: string | null }>(
  db: Db,
  rows: T[]
): Promise<Array<T & { actorUsername: string | null; targetName: string | null }>> {
  if (!rows.length) return [];
  const adminIds = new Set<string>();
  const userIds = new Set<string>();
  const eventIds = new Set<string>();
  const broadcastIds = new Set<string>();
  const audioIds = new Set<string>();
  const contentIds = new Set<string>();

  for (const r of rows) {
    if (r.actorUserId && UUID_RE.test(r.actorUserId)) adminIds.add(r.actorUserId);
    if (!r.targetId) continue;
    if (r.targetType === 'admin_account' && UUID_RE.test(r.targetId)) adminIds.add(r.targetId);
    else if (r.targetType === 'user' && showsLearnerName(r.action) && UUID_RE.test(r.targetId)) userIds.add(r.targetId);
    else if (r.targetType === 'private_event' && UUID_RE.test(r.targetId)) eventIds.add(r.targetId);
    else if (r.targetType === 'push_broadcast' && UUID_RE.test(r.targetId)) broadcastIds.add(r.targetId);
    else if (r.targetType === 'content_audio' && UUID_RE.test(r.targetId)) audioIds.add(r.targetId);
    else if (CONTENT_ENTRY_TARGET_TYPES.has(r.targetType)) contentIds.add(r.targetId);
  }

  const [adminRows, userIdentRows, userProfileRows, eventRows, broadcastRows, audioRows, contentRows] = await Promise.all([
    adminIds.size
      ? db.select({ id: schema.adminAccounts.id, username: schema.adminAccounts.username })
          .from(schema.adminAccounts)
          .where(inArray(schema.adminAccounts.id, [...adminIds]))
      : [],
    userIds.size
      ? db.select({ userId: schema.identities.userId, subject: schema.identities.subject })
          .from(schema.identities)
          .where(and(eq(schema.identities.provider, 'password'), inArray(schema.identities.userId, [...userIds])))
      : [],
    userIds.size
      ? db.select({ userId: schema.socialProfiles.userId, handle: schema.socialProfiles.handle, displayName: schema.socialProfiles.displayName })
          .from(schema.socialProfiles)
          .where(inArray(schema.socialProfiles.userId, [...userIds]))
      : [],
    eventIds.size
      ? db.select({ id: schema.privateEvents.id, title: schema.privateEvents.title })
          .from(schema.privateEvents)
          .where(inArray(schema.privateEvents.id, [...eventIds]))
      : [],
    broadcastIds.size
      ? db.select({ id: schema.pushBroadcasts.id, titleVi: schema.pushBroadcasts.titleVi })
          .from(schema.pushBroadcasts)
          .where(inArray(schema.pushBroadcasts.id, [...broadcastIds]))
      : [],
    audioIds.size
      ? db.select({ id: schema.contentAudio.id, text: schema.contentAudio.text, dialect: schema.contentAudio.dialect })
          .from(schema.contentAudio)
          .where(inArray(schema.contentAudio.id, [...audioIds]))
      : [],
    contentIds.size
      ? db.select({ id: schema.contentEntries.id, doc: schema.contentEntries.doc, rev: schema.contentEntries.rev })
          .from(schema.contentEntries)
          .where(inArray(schema.contentEntries.id, [...contentIds]))
          .orderBy(desc(schema.contentEntries.rev))
      : []
  ]);

  const adminMap = new Map<string, string | null>(adminRows.map((r) => [r.id, cleanLabel(r.username)]));
  const deletedActorIds = [...new Set(
    rows
      .map((r) => r.actorUserId)
      .filter((id): id is string => Boolean(id && UUID_RE.test(id) && !adminMap.has(id)))
  )];
  const deletedActorMap = new Map<string, string>();
  if (deletedActorIds.length) {
    const deletedRows = await db
      .select({ targetId: schema.adminAuditLog.targetId, meta: schema.adminAuditLog.meta })
      .from(schema.adminAuditLog)
      .where(and(
        eq(schema.adminAuditLog.action, 'account.delete'),
        eq(schema.adminAuditLog.targetType, 'admin_account'),
        inArray(schema.adminAuditLog.targetId, deletedActorIds)
      ))
      .orderBy(desc(schema.adminAuditLog.id));
    for (const r of deletedRows) {
      if (!r.targetId || deletedActorMap.has(r.targetId)) continue;
      const rawName = r.meta && typeof r.meta === 'object' && 'username' in r.meta && typeof r.meta.username === 'string'
        ? r.meta.username
        : null;
      const label = cleanLabel(rawName);
      if (label) deletedActorMap.set(r.targetId, label);
    }
  }
  const userNameMap = new Map<string, string | null>();
  for (const r of userProfileRows) {
    userNameMap.set(r.userId, cleanLabel(r.handle) ?? cleanLabel(r.displayName));
  }
  for (const r of userIdentRows) {
    // Ưu tiên tên đăng nhập mật khẩu (không bao giờ lấy email)
    const name = cleanLabel(r.subject);
    if (name) userNameMap.set(r.userId, name);
  }
  const eventMap = new Map<string, string | null>(eventRows.map((r) => [r.id, cleanLabel(r.title)]));
  const broadcastMap = new Map<string, string | null>(broadcastRows.map((r) => [r.id, cleanLabel(r.titleVi)]));
  const audioMap = new Map<string, string | null>(audioRows.map((r) => [r.id, cleanLabel(`${r.text} (${r.dialect})`)]));
  const contentMap = new Map<string, string | null>();
  for (const r of contentRows) {
    if (contentMap.has(r.id)) continue;
    const label = cleanLabel(labelOf(r.id, r.doc));
    if (label && label !== r.id) contentMap.set(r.id, label);
  }

  return rows.map((r) => {
    const actorUsername = r.actorUserId ? (adminMap.get(r.actorUserId) ?? deletedActorMap.get(r.actorUserId) ?? null) : null;
    let targetName: string | null = null;
    if (r.targetId) {
      if (r.targetType === 'admin_account') targetName = adminMap.get(r.targetId) ?? null;
      else if (r.targetType === 'user' && showsLearnerName(r.action)) targetName = userNameMap.get(r.targetId) ?? null;
      else if (r.targetType === 'private_event') targetName = eventMap.get(r.targetId) ?? null;
      else if (r.targetType === 'push_broadcast') targetName = broadcastMap.get(r.targetId) ?? null;
      else if (r.targetType === 'content_audio') targetName = audioMap.get(r.targetId) ?? null;
      else if (CONTENT_ENTRY_TARGET_TYPES.has(r.targetType)) targetName = contentMap.get(r.targetId) ?? null;
    }
    return { ...r, actorUsername, targetName };
  });
}
