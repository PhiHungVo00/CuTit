import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import {
  AdminChatReportDetailSchema,
  CHAT_LIMITS,
  CHAT_RETENTION,
  ChatErrorCode,
  ChatReportQueueResponseSchema,
  QUEUE_PAGE,
  ReportTargetInfoSchema,
  type AdminChatReportDetail,
  type ChatReportQueueResponse,
  type ReportCreate,
  type ReportTargetInfo,
  type ReportTargetType
} from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { insertAdminAudit, withAdminAudit, type AdminAuditEntry } from '../admin/audit.js';
import { findAvatar } from '../blob/avatar.js';
import type { BlobStore } from '../blob/BlobStore.js';
import type { Tx } from './conversations.js';
import { hasActiveRestriction, restrictUser } from './restrictions.js';

const {
  chatReports, chatMessages, chatAttachments, conversations, conversationMembers, userBlocks, blobDeletions,
  friendships, friendRequests, socialProfiles, users, calls, callParticipants
} = schema;

const moderatableMessage = (id: string, cid: string) => and(
  eq(chatMessages.id, id),
  eq(chatMessages.conversationId, cid),
  ne(chatMessages.kind, 'system'),
  or(isNull(chatMessages.deletedKind), eq(chatMessages.deletedKind, 'recalled'))
);

export async function deleteReportedMessage(db: Db, reportId: string, actor: Omit<AdminAuditEntry, 'action' | 'targetType' | 'targetId'>, now: Date): Promise<string | null> {
  return db.transaction(async (tx) => {
    const [report] = await tx.select({ cid: chatReports.conversationId, mid: chatReports.messageId, type: chatReports.targetType })
      .from(chatReports).where(eq(chatReports.id, reportId));
    if (!report) throw new GatewayError(404, 'not_found', 'Không có báo cáo này');
    if (report.type !== 'message' || !report.mid || !report.cid) return null;
    await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, report.cid)).for('update');
    const [message] = await tx.update(chatMessages).set({ body: null, deletedKind: 'moderated', deletedAt: now })
      .where(moderatableMessage(report.mid, report.cid))
      .returning({ id: chatMessages.id, attachmentId: chatMessages.attachmentId });
    if (!message) return null;
    if (message.attachmentId) await purgeModeratedAttachments(tx, [message.attachmentId], now);
    await insertAdminAudit(tx, { ...actor, action: 'chat.message_delete', targetType: 'chat_report', targetId: reportId });
    return message.id;
  });
}

async function purgeModeratedAttachments(tx: Tx, ids: string[], now: Date) {
  const moderated = tx.select({ id: chatMessages.attachmentId }).from(chatMessages).where(eq(chatMessages.deletedKind, 'moderated'));
  const files = await tx.update(chatAttachments).set({ purgedAt: now })
    .where(and(inArray(chatAttachments.id, ids), inArray(chatAttachments.id, moderated), eq(chatAttachments.pinnedByReport, false), isNull(chatAttachments.purgedAt)))
    .returning({ key: chatAttachments.blobKey });
  if (files.length) await tx.insert(blobDeletions).values(files.map(({ key }) => ({ blobKey: key, reason: 'chat_message_moderated' }))).onConflictDoNothing();
}

/**
 * Dự án 4, Task 17 — báo cáo tin/người dùng trong chat.
 * Chủ app CHỈ thấy `snapshot` (≤ 30 tin chụp lúc báo cáo, chỉ phần người báo cáo có quyền xem); không có đường duyệt cuộc trò chuyện.
 * Bằng chứng độc lập với thu hồi: snapshot giữ chữ; tệp được ghim (`pinned_by_report`) nên job dọn không xóa.
 * Ghim bằng chứng KHÓA hàng `conversations` (FOR UPDATE) — cùng khóa mà giải tán nhóm/thu hồi theo nhóm giữ — nên không đua với việc xóa nhóm.
 */
const DAY = 86_400_000;
const BEFORE = 15;
const AFTER = CHAT_LIMITS.snapshotMax - BEFORE - 1;

interface StoredItem {
  seq: number;
  senderId: string | null;
  target: boolean;
  kind: 'text' | 'image' | 'voice' | 'system';
  body: string | null;
  createdAt: string;
  deleted: boolean;
  attachment: { id: string; media: 'image' | 'voice'; contentType: string; durationMs: number | null } | null;
}

const notFoundMsg = () => new GatewayError(404, ChatErrorCode.messageNotFound, 'Không tìm thấy tin nhắn');

type VisibleRow = {
  m: typeof chatMessages.$inferSelect;
  att: typeof chatAttachments.$inferSelect | null;
};

function toStored(r: VisibleRow, target: boolean): StoredItem {
  const { m, att } = r;
  // Tin thu hồi/xóa tài khoản TRƯỚC khi báo cáo: người báo cáo cũng không thấy nội dung => không chụp
  const hidden = m.deletedAt !== null || m.senderId === null || m.kind === 'system';
  return {
    seq: m.seq,
    senderId: m.senderId,
    target,
    kind: m.kind,
    body: hidden ? null : m.body,
    createdAt: m.createdAt.toISOString(),
    deleted: m.deletedAt !== null || (m.senderId === null && m.kind !== 'system'),
    attachment: !hidden && att ? { id: att.id, media: att.media, contentType: att.contentType, durationMs: att.durationMs } : null
  };
}

async function assertReportQuota(tx: Tx, userId: string, now: Date, reportsPerDay: number): Promise<void> {
  // tuần tự hóa các báo cáo của CÙNG một người để hạn mức 10/ngày không bị vượt khi gửi song song
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`chat_report:${userId}`}))`);
  const [recent] = await tx
    .select({ n: count() })
    .from(chatReports)
    .where(and(eq(chatReports.reporterId, userId), gt(chatReports.createdAt, new Date(now.getTime() - DAY))));
  if (Number(recent?.n ?? 0) >= reportsPerDay) {
    throw new GatewayError(429, ChatErrorCode.reportLimit, 'Hôm nay bạn đã gửi quá nhiều báo cáo', { retryAfterSec: 3600 });
  }
}

export interface CreateReportOpts {
  blob?: Pick<BlobStore, 'exists'>;
  limits?: { CHAT_REPORTS_PER_DAY: number; CHAT_REPORT_NOTE_MAX: number };
}

export async function createReport(db: Db, userId: string, input: ReportCreate, now = new Date(), opts: CreateReportOpts = {}): Promise<{ id: string }> {
  const reportsPerDay = opts.limits?.CHAT_REPORTS_PER_DAY ?? CHAT_LIMITS.reportsPerDay;
  const noteMax = opts.limits?.CHAT_REPORT_NOTE_MAX ?? CHAT_LIMITS.reportNoteMax;
  if ((input.note?.length ?? 0) > noteMax) throw new GatewayError(400, 'invalid_request', `Ghi chú tối đa ${noteMax} ký tự`);
  const targetType: ReportTargetType = input.targetType ?? 'message';
  if (input.reportedUserId === userId) throw new GatewayError(400, 'invalid_request', 'Không thể tự báo cáo chính mình');

  if (targetType === 'profile') {
    const profileInput = input as Extract<ReportCreate, { targetType: 'profile' }>;
    return db.transaction(async (tx) => {
      await assertReportQuota(tx, userId, now, reportsPerDay);
      const [targetUser] = await tx
        .select({ id: users.id, deleteAt: users.deleteAt })
        .from(users)
        .where(eq(users.id, profileInput.reportedUserId));
      if (!targetUser || targetUser.deleteAt) {
        throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này');
      }
      const [userA, userB] = [userId, profileInput.reportedUserId].sort();
      const [friendRow] = await tx
        .select({ id: friendships.id })
        .from(friendships)
        .where(and(eq(friendships.userA, userA), eq(friendships.userB, userB)));
      const [reqRow] = await tx
        .select({ id: friendRequests.id })
        .from(friendRequests)
        .where(
          and(
            ne(friendRequests.status, 'canceled'),
            or(
              and(eq(friendRequests.fromUserId, userId), eq(friendRequests.toUserId, profileInput.reportedUserId)),
              and(eq(friendRequests.fromUserId, profileInput.reportedUserId), eq(friendRequests.toUserId, userId))
            )
          )
        )
        .limit(1);
      let sharedConv = false;
      if (profileInput.conversationId) {
        const [meMem] = await tx
          .select({ u: conversationMembers.userId })
          .from(conversationMembers)
          .where(and(eq(conversationMembers.conversationId, profileInput.conversationId), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
        if (!meMem) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc trò chuyện này');
        const [otherMem] = await tx
          .select({ u: conversationMembers.userId })
          .from(conversationMembers)
          .where(and(eq(conversationMembers.conversationId, profileInput.conversationId), eq(conversationMembers.userId, profileInput.reportedUserId)));
        if (!otherMem) throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này trong cuộc trò chuyện');
        sharedConv = true;
      } else if (!friendRow && !reqRow) {
        const otherCm = alias(conversationMembers, 'other_cm');
        const [shared] = await tx
          .select({ ok: conversationMembers.conversationId })
          .from(conversationMembers)
          .innerJoin(
            otherCm,
            and(
              eq(otherCm.conversationId, conversationMembers.conversationId),
              eq(otherCm.userId, profileInput.reportedUserId)
            )
          )
          .where(and(eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)))
          .limit(1);
        sharedConv = Boolean(shared);
      }
      if (!friendRow && !reqRow && !sharedConv) {
        throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này');
      }
      const [profile] = await tx
        .select({ displayName: socialProfiles.displayName, handle: socialProfiles.handle })
        .from(socialProfiles)
        .where(eq(socialProfiles.userId, profileInput.reportedUserId));
      const hasAvatar = opts.blob ? Boolean(await findAvatar(opts.blob, profileInput.reportedUserId)) : false;
      const targetInfo: ReportTargetInfo = {
        kind: 'profile',
        field: profileInput.targetField ?? null,
        displayName: profile?.displayName ?? null,
        handle: profileInput.targetField === 'handle' || Boolean(friendRow) ? (profile?.handle ?? null) : null,
        hasAvatar
      };
      const [row] = await tx
        .insert(chatReports)
        .values({
          targetType: 'profile',
          targetField: profileInput.targetField ?? null,
          reporterId: userId,
          reportedUserId: profileInput.reportedUserId,
          conversationId: profileInput.conversationId ?? null,
          messageId: null,
          callId: null,
          reason: profileInput.reason,
          note: profileInput.note ? profileInput.note : null,
          snapshot: [],
          targetInfo,
          createdAt: now
        })
        .returning({ id: chatReports.id });
      return { id: row.id };
    });
  }

  if (targetType === 'group') {
    const groupInput = input as Extract<ReportCreate, { targetType: 'group' }>;
    return db.transaction(async (tx) => {
      await assertReportQuota(tx, userId, now, reportsPerDay);
      const [conv] = await tx.select().from(conversations).where(eq(conversations.id, groupInput.conversationId)).for('update');
      if (!conv || conv.kind !== 'group') throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong nhóm này');
      const [me] = await tx
        .select({ u: conversationMembers.userId })
        .from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
      if (!me) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong nhóm này');
      if (groupInput.reportedUserId) {
        const [target] = await tx
          .select({ u: conversationMembers.userId })
          .from(conversationMembers)
          .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, groupInput.reportedUserId)));
        if (!target) throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này trong nhóm');
      }
      const [members] = await tx
        .select({ n: count() })
        .from(conversationMembers)
        .where(and(eq(conversationMembers.conversationId, conv.id), isNull(conversationMembers.leftAt)));
      const targetInfo: ReportTargetInfo = {
        kind: 'group',
        title: conv.title,
        memberCount: Number(members?.n ?? 0)
      };
      const [row] = await tx
        .insert(chatReports)
        .values({
          targetType: 'group',
          targetField: null,
          reporterId: userId,
          reportedUserId: groupInput.reportedUserId ?? null,
          conversationId: conv.id,
          messageId: null,
          callId: null,
          reason: groupInput.reason,
          note: groupInput.note ? groupInput.note : null,
          snapshot: [],
          targetInfo,
          createdAt: now
        })
        .returning({ id: chatReports.id });
      return { id: row.id };
    });
  }

  if (targetType === 'call') {
    const callInput = input as Extract<ReportCreate, { targetType: 'call' }>;
    return db.transaction(async (tx) => {
      await assertReportQuota(tx, userId, now, reportsPerDay);
      const [call] = await tx.select().from(calls).where(eq(calls.id, callInput.callId));
      if (!call) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc gọi này');
      const [mePart] = await tx
        .select({ u: callParticipants.userId })
        .from(callParticipants)
        .where(and(eq(callParticipants.callId, call.id), eq(callParticipants.userId, userId)));
      if (!mePart) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc gọi này');
      if (callInput.reportedUserId) {
        const [target] = await tx
          .select({ u: callParticipants.userId })
          .from(callParticipants)
          .where(and(eq(callParticipants.callId, call.id), eq(callParticipants.userId, callInput.reportedUserId)));
        if (!target) throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này trong cuộc gọi');
      }
      const people = await tx.select({ u: callParticipants.userId }).from(callParticipants).where(eq(callParticipants.callId, call.id));
      // Cuộc gọi hai người: người bị báo cáo là người còn lại, kể cả khi máy khách không biết id (để quản trị còn xử lý được).
      const others = people.filter((p) => p.u !== userId);
      const reportedUserId = callInput.reportedUserId ?? (people.length === 2 && others.length === 1 ? others[0].u : null);
      const targetInfo: ReportTargetInfo = {
        kind: 'call',
        callKind: call.kind,
        startedAt: call.startedAt.toISOString(),
        endedAt: call.endedAt ? call.endedAt.toISOString() : null,
        endReason: call.endReason,
        participantCount: people.length
      };
      const [row] = await tx
        .insert(chatReports)
        .values({
          targetType: 'call',
          targetField: null,
          reporterId: userId,
          reportedUserId,
          conversationId: call.conversationId,
          messageId: null,
          callId: call.id,
          reason: callInput.reason,
          note: callInput.note ? callInput.note : null,
          snapshot: [],
          targetInfo,
          createdAt: now
        })
        .returning({ id: chatReports.id });
      return { id: row.id };
    });
  }

  const msgInput = input as Extract<ReportCreate, { conversationId: string; reportedUserId: string; targetType?: 'message' }>;
  return db.transaction(async (tx) => {
    await assertReportQuota(tx, userId, now, reportsPerDay);
    // KHÓA hàng cuộc trò chuyện trước mọi thứ khác (chống đua với giải tán/thu hồi)
    const [conv] = await tx.select().from(conversations).where(eq(conversations.id, msgInput.conversationId)).for('update');
    if (!conv) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc trò chuyện này');
    const [me] = await tx
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
    if (!me) throw new GatewayError(403, ChatErrorCode.notAMember, 'Bạn không ở trong cuộc trò chuyện này');
    const [target] = await tx
      .select({ u: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, conv.id), eq(conversationMembers.userId, msgInput.reportedUserId)));
    if (!target) throw new GatewayError(404, ChatErrorCode.peerUnavailable, 'Không tìm thấy người này trong cuộc trò chuyện');

    // Phần người báo cáo có quyền xem: sau mốc xóa riêng/ngày vào nhóm. Bằng chứng CHỈ gồm tin của người bị báo cáo và của chính người báo cáo
    // (không bao giờ tin người thứ ba trong nhóm). Nếu người báo cáo đã chặn người bị báo cáo thì chỉ lấy tin của họ gửi TRƯỚC lúc chặn
    // (những tin người báo cáo đã thấy; chặn trước, báo cáo sau là chuyện thường).
    const floor = Math.max(me.hiddenBeforeSeq, me.joinedSeq);
    const [blk] = await tx
      .select({ at: userBlocks.createdAt })
      .from(userBlocks)
      .where(and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, msgInput.reportedUserId)));
    const visible = and(
      eq(chatMessages.conversationId, conv.id),
      gt(chatMessages.seq, floor),
      or(
        and(eq(chatMessages.senderId, msgInput.reportedUserId), blk ? lte(chatMessages.createdAt, blk.at) : undefined),
        eq(chatMessages.senderId, userId)
      )
    );
    const sel = () =>
      tx.select({ m: chatMessages, att: chatAttachments }).from(chatMessages).leftJoin(chatAttachments, eq(chatAttachments.id, chatMessages.attachmentId));

    let items: StoredItem[];
    let messageId: string | null = null;
    if (msgInput.messageId) {
      const [t] = await sel().where(and(visible, eq(chatMessages.id, msgInput.messageId)));
      if (!t || t.m.senderId !== msgInput.reportedUserId || t.m.kind === 'system' || t.m.deletedAt) throw notFoundMsg();
      messageId = t.m.id;
      const before = await sel().where(and(visible, sql`${chatMessages.seq} < ${t.m.seq}`)).orderBy(desc(chatMessages.seq)).limit(BEFORE);
      const after = await sel().where(and(visible, sql`${chatMessages.seq} > ${t.m.seq}`)).orderBy(asc(chatMessages.seq)).limit(AFTER);
      items = [...before.reverse().map((r) => toStored(r, false)), toStored(t, true), ...after.map((r) => toStored(r, false))];
    } else {
      const last = await sel().where(visible).orderBy(desc(chatMessages.seq)).limit(CHAT_LIMITS.snapshotMax);
      items = last.reverse().map((r) => toStored(r, false));
    }

    const attIds = items.flatMap((i) => (i.attachment ? [i.attachment.id] : []));
    if (attIds.length) {
      await tx.update(chatAttachments).set({ pinnedByReport: true }).where(and(inArray(chatAttachments.id, attIds), isNull(chatAttachments.purgedAt)));
    }
    const [row] = await tx
      .insert(chatReports)
      .values({
        targetType: 'message',
        targetField: null,
        reporterId: userId,
        reportedUserId: msgInput.reportedUserId,
        conversationId: conv.id,
        messageId,
        callId: null,
        reason: msgInput.reason,
        note: msgInput.note ? msgInput.note : null,
        snapshot: items,
        targetInfo: null,
        createdAt: now
      })
      .returning({ id: chatReports.id });
    return { id: row.id };
  });
}

/** Cảnh báo 'warn' gửi tới CHÍNH người bị báo cáo (30 ngày gần nhất): chỉ lý do + thời điểm. */
export async function listWarnings(db: Db, userId: string, now = new Date()) {
  const rows = await db
    .select({ id: chatReports.id, reason: chatReports.reason, at: chatReports.resolvedAt })
    .from(chatReports)
    .where(and(eq(chatReports.reportedUserId, userId), eq(chatReports.action, 'warn'), gt(chatReports.resolvedAt, new Date(now.getTime() - 30 * DAY))))
    .orderBy(desc(chatReports.resolvedAt))
    .limit(50);
  return { warnings: rows.map((r) => ({ id: r.id, reason: r.reason, at: (r.at as Date).toISOString() })) };
}

// ───────────────────────────── phía quản trị ─────────────────────────────

const short = (id: string | null): string | null => (id ? id.slice(0, 8) : null);
const CURSOR_TS = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}(:?\d{2})?)$/;
const encodeCursor = (ts: string, id: string): string => Buffer.from(JSON.stringify({ t: ts, i: id })).toString('base64url');
function decodeCursor(raw: string): { t: string; i: string } | null {
  try {
    const v = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { t?: unknown; i?: unknown };
    if (typeof v.t !== 'string' || typeof v.i !== 'string' || !CURSOR_TS.test(v.t) || !z.guid().safeParse(v.i).success) return null;
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v.t)!;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || +m[1] < 2000) return null;
    return { t: v.t, i: v.i };
  } catch {
    return null;
  }
}

export async function listChatReportQueue(
  db: Db,
  q: { status?: 'open' | 'reviewing' | 'actioned' | 'dismissed'; targetType?: ReportTargetType; cursor?: string; limit?: number }
): Promise<ChatReportQueueResponse> {
  const cur = q.cursor ? decodeCursor(q.cursor) : null;
  if (q.cursor && !cur) throw new GatewayError(400, 'invalid_request', 'cursor không hợp lệ');
  const limit = q.limit ?? QUEUE_PAGE.default;
  const rows = await db
    .select({ r: chatReports, createdAtText: sql<string>`${chatReports.createdAt}::text` })
    .from(chatReports)
    .where(
      and(
        q.status ? eq(chatReports.status, q.status) : undefined,
        q.targetType ? eq(chatReports.targetType, q.targetType) : undefined,
        cur ? sql`(${chatReports.createdAt}, ${chatReports.id}) < (${cur.t}::timestamptz, ${cur.i}::uuid)` : undefined
      )
    )
    .orderBy(desc(chatReports.createdAt), desc(chatReports.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit);
  const [pending] = await db.select({ n: count() }).from(chatReports).where(inArray(chatReports.status, ['open', 'reviewing']));
  const last = page[page.length - 1];
  return ChatReportQueueResponseSchema.parse({
    items: page.map(({ r }) => {
      const snap = r.snapshot as StoredItem[];
      return {
        type: 'chat_report' as const,
        id: r.id,
        targetType: r.targetType,
        targetField: r.targetField,
        reason: r.reason,
        status: r.status,
        reportedUserIdShort: short(r.reportedUserId),
        messageCount: snap.length,
        fileCount: snap.filter((s) => s.attachment).length,
        createdAt: r.createdAt.toISOString()
      };
    }),
    nextCursor: rows.length > limit && last ? encodeCursor(last.createdAtText, last.r.id) : null,
    pendingCount: Number(pending?.n ?? 0)
  });
}

export async function loadChatReportDetail(db: Db | Tx, id: string, now = new Date()): Promise<AdminChatReportDetail | null> {
  const [r] = await db.select().from(chatReports).where(eq(chatReports.id, id));
  if (!r) return null;
  const target = r.targetType === 'message' && r.messageId && r.conversationId
    ? await db.select({ id: chatMessages.id }).from(chatMessages).where(moderatableMessage(r.messageId, r.conversationId))
    : [];
  const snap = r.snapshot as StoredItem[];
  const ids = snap.flatMap((s) => (s.attachment ? [s.attachment.id] : []));
  const live = ids.length
    ? await db.select({ id: chatAttachments.id, purgedAt: chatAttachments.purgedAt }).from(chatAttachments).where(inArray(chatAttachments.id, ids))
    : [];
  const purged = (aid: string) => {
    const l = live.find((x) => x.id === aid);
    return !l || l.purgedAt !== null;
  };
  let kind: 'dm' | 'group' | null = null;
  if (r.conversationId) {
    const [c] = await db.select({ k: conversations.kind }).from(conversations).where(eq(conversations.id, r.conversationId));
    kind = c?.k ?? null;
  }
  let restricted = false;
  if (r.reportedUserId) {
    restricted = await hasActiveRestriction(db, r.reportedUserId, now);
  }
  const parsedInfo = r.targetInfo ? ReportTargetInfoSchema.safeParse(r.targetInfo) : null;
  return AdminChatReportDetailSchema.parse({
    id: r.id,
    targetType: r.targetType,
    targetField: r.targetField,
    callIdShort: short(r.callId),
    targetInfo: parsedInfo?.success ? parsedInfo.data : null,
    reason: r.reason,
    note: r.note,
    status: r.status,
    action: r.action,
    createdAt: r.createdAt.toISOString(),
    resolvedAt: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    reporterIdShort: short(r.reporterId),
    reportedUserIdShort: short(r.reportedUserId),
    reportedRestricted: restricted,
    conversationKind: kind,
      canDeleteMessage: target.length > 0,
    snapshot: snap.map((s) => ({
      seq: s.seq,
      senderIdShort: short(s.senderId),
      target: s.target,
      fromReported: s.senderId !== null && s.senderId === r.reportedUserId,
      kind: s.kind,
      body: s.body,
      createdAt: s.createdAt,
      deleted: s.deleted,
      attachment: s.attachment ? { ...s.attachment, purged: purged(s.attachment.id) } : null
    }))
  });
}

/** Tệp bằng chứng có thật trong snapshot của báo cáo này? (không thì không cấp URL) */
export async function evidenceFile(db: Db | Tx, reportId: string, fileId: string) {
  const [r] = await db.select({ snapshot: chatReports.snapshot }).from(chatReports).where(eq(chatReports.id, reportId));
  if (!r) return { error: 'report' as const };
  const inSnap = (r.snapshot as StoredItem[]).some((s) => s.attachment?.id === fileId);
  if (!inSnap) return { error: 'file' as const };
  const [f] = await db.select().from(chatAttachments).where(eq(chatAttachments.id, fileId));
  if (!f) return { error: 'purged' as const };
  if (f.purgedAt) return { error: 'purged' as const };
  return { file: f };
}

/** Mở chi tiết lần đầu: open → reviewing (gọi trong transaction đã khóa nhật ký) */
export async function markReviewing(tx: Tx, id: string): Promise<void> {
  await tx.update(chatReports).set({ status: 'reviewing' }).where(and(eq(chatReports.id, id), eq(chatReports.status, 'open')));
}

export interface AdminActor {
  actorUserId: string | null;
  actorKind: 'user' | 'cli';
  ipHash?: string | null;
  userAgent?: string | null;
}

export interface ResolveInput {
  action: 'dismiss' | 'warn' | 'restrict';
  note?: string;
  until?: Date | null;
}

/**
 * Xử lý báo cáo trong MỘT transaction cùng nhật ký quản trị (lỗi => không có dòng nào). `restrict` ghi khóa + dòng nhật ký `chat.restrict`.
 * Đóng báo cáo KHÔNG đụng bằng chứng: giữ thêm `CHAT_RETENTION.evidenceDays` ngày, job dọn gọi `expireReportEvidence`.
 * Trả `restrictedUserId` để NƠI GỌI áp hiệu lực ngay (đóng WS, bỏ cache) SAU commit.
 */
export async function resolveReport(db: Db, actor: AdminActor, id: string, input: ResolveInput, now = new Date()): Promise<{ restrictedUserId: string | null }> {
  if (input.action === 'restrict' && input.until && input.until.getTime() <= now.getTime()) {
    throw new GatewayError(400, 'invalid_request', 'Thời hạn khóa phải ở tương lai');
  }
  const entry: AdminAuditEntry = {
    ...actor,
    action: 'chat.report_resolve',
    targetType: 'chat_report',
    targetId: id,
    meta: { action: input.action }
  };
  let restrictedUserId: string | null = null;
  await withAdminAudit(db, entry, async (tx) => {
    const [r] = await tx.select().from(chatReports).where(eq(chatReports.id, id)).for('update');
    if (!r) throw new GatewayError(404, 'not_found', 'Không có báo cáo này');
    if (r.status === 'actioned' || r.status === 'dismissed') throw new GatewayError(409, 'already_resolved', 'Báo cáo đã được xử lý');
    if (input.action === 'warn' && r.targetType !== 'message' && !r.reportedUserId) {
      throw new GatewayError(409, 'reported_user_gone', 'Không có tài khoản cụ thể để cảnh báo');
    }
    if (input.action === 'restrict') {
      if (!r.reportedUserId) throw new GatewayError(409, 'reported_user_gone', 'Người bị báo cáo không còn tài khoản');
      await restrictUser(tx, {
        userId: r.reportedUserId,
        reason: input.note?.trim() || `report:${r.reason}`,
        until: input.until ?? null,
        reportId: id,
        createdBy: actor.actorUserId,
        now
      });
      restrictedUserId = r.reportedUserId;
    }
    await tx
      .update(chatReports)
      .set({ status: input.action === 'dismiss' ? 'dismissed' : 'actioned', action: input.action, resolvedAt: now, resolvedBy: actor.actorUserId })
      .where(eq(chatReports.id, id));
    if (input.action === 'restrict') {
      await insertAdminAudit(tx, {
        ...actor,
        action: 'chat.restrict',
        targetType: 'user',
        targetId: r.reportedUserId,
        meta: { reportId: id, until: input.until ? input.until.toISOString() : null }
      });
    }
  });
  return { restrictedUserId };
}

// ───────────────────────────── hết hạn lưu bằng chứng (Task 18) ─────────────────────────────

/** Báo cáo còn quyền giữ bằng chứng: đang mở/đang xem, hoặc mới đóng chưa quá hạn */
const holding = (cutoff: Date) => or(inArray(chatReports.status, ['open', 'reviewing']), gt(chatReports.resolvedAt, cutoff));

/**
 * Báo cáo đã đóng quá `evidenceDays`: xóa snapshot + ghi chú, bỏ ghim tệp không còn báo cáo nào khác giữ, dọn nhóm đã giải tán.
 * Tệp bỏ ghim mà không còn tin nào gắn (tài khoản đã xóa) sẽ được `purgeUnattachedAttachments` xóa khỏi kho.
 * Mỗi báo cáo một giao dịch, khóa hàng conversations trước (cùng khóa lúc ghim). Idempotent: snapshot rỗng = đã dọn.
 * (Dòng báo cáo, lý do và kết quả xử lý vẫn giữ.)
 */
export async function expireReportEvidence(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - CHAT_RETENTION.evidenceDays * DAY);
  const left = or(sql`jsonb_array_length(${chatReports.snapshot}) > 0`, isNotNull(chatReports.note), isNotNull(chatReports.targetInfo));
  const due = and(inArray(chatReports.status, ['actioned', 'dismissed']), lte(chatReports.resolvedAt, cutoff), left);
  const rows = await db.select({ id: chatReports.id, cid: chatReports.conversationId }).from(chatReports).where(due).limit(500);
  let done = 0;
  for (const { id, cid } of rows) {
    done += await db.transaction(async (tx) => {
      if (cid) await tx.select({ id: conversations.id }).from(conversations).where(eq(conversations.id, cid)).for('update');
      const [r] = await tx.select({ snapshot: chatReports.snapshot }).from(chatReports).where(and(eq(chatReports.id, id), due)).for('update');
      if (!r) return 0;
      await tx.update(chatReports).set({ snapshot: [], note: null, targetInfo: null }).where(eq(chatReports.id, id));
      if (cid) {
        await releaseEvidence(tx, cid, r.snapshot as StoredItem[], id, cutoff, now);
        await sweepDissolvedGroup(tx, cid, id, cutoff);
      }
      return 1;
    });
  }
  return done;
}

/** Bỏ ghim các tệp của snapshot mà KHÔNG báo cáo nào khác còn quyền giữ */
async function releaseEvidence(tx: Tx, cid: string, snapshot: readonly StoredItem[], exceptReportId: string, cutoff: Date, now: Date): Promise<void> {
  const ids = snapshot.flatMap((s) => (s.attachment ? [s.attachment.id] : []));
  if (!ids.length) return;
  const others = await tx
    .select({ snapshot: chatReports.snapshot })
    .from(chatReports)
    .where(and(eq(chatReports.conversationId, cid), ne(chatReports.id, exceptReportId), holding(cutoff)));
  const keep = new Set(others.flatMap((o) => (o.snapshot as StoredItem[]).flatMap((s) => (s.attachment ? [s.attachment.id] : []))));
  const free = ids.filter((i) => !keep.has(i));
  if (free.length) {
    await tx.update(chatAttachments).set({ pinnedByReport: false }).where(inArray(chatAttachments.id, free));
    await purgeModeratedAttachments(tx, free, now);
  }
}

/**
 * Nhóm đã giải tán (không còn thành viên nào đang ở) mà còn hàng vì tệp ghim: khi KHÔNG báo cáo nào khác còn quyền giữ
 * thì xóa hẳn (tin, thành viên, tệp — khóa tệp xếp vào `blob_deletions` để xóa khỏi kho sau commit). Khóa hàng conversations trước.
 */
async function sweepDissolvedGroup(tx: Tx, cid: string, exceptReportId: string, cutoff: Date): Promise<boolean> {
  const [conv] = await tx.select().from(conversations).where(eq(conversations.id, cid)).for('update');
  if (!conv || conv.kind !== 'group') return false;
  const [active] = await tx
    .select({ n: count() })
    .from(conversationMembers)
    .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt)));
  if (Number(active?.n ?? 0) > 0) return false;
  const [others] = await tx
    .select({ n: count() })
    .from(chatReports)
    .where(and(eq(chatReports.conversationId, cid), ne(chatReports.id, exceptReportId), holding(cutoff)));
  if (Number(others?.n ?? 0) > 0) return false;
  const files = await tx.select({ key: chatAttachments.blobKey }).from(chatAttachments).where(and(eq(chatAttachments.conversationId, cid), isNull(chatAttachments.purgedAt)));
  if (files.length) await tx.insert(blobDeletions).values(files.map((f) => ({ blobKey: f.key, reason: 'chat_group_deleted' }))).onConflictDoNothing();
  await tx.delete(conversations).where(eq(conversations.id, cid));
  return true;
}
