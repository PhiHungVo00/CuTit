import { and, asc, eq, gt, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { CHAT_LIMITS, ChatErrorCode, type Conversation, type SystemEvent } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../../db/client.js';
import { GatewayError } from '../../../pipeline/RequestPipeline.js';
import type { RealtimeBus } from '../../realtime/RealtimeBus.js';
import { activeMembers, getConversation, type Tx } from '../conversations.js';
import type { ChatEligibilityFn } from '../eligibility.js';
import { GROUP_ADD_BATCH_MAX, GROUP_PUSH_MUTE_THRESHOLD, MUTED_FOREVER } from '../groupRules.js';
import { bestEffort, safePublish, toMessage, type MessageRow } from '../messages.js';
import {
  DEFAULT_SOFT_CAP,
  DAY,
  forbidden,
  badRequest,
  canManage,
  lockGroup,
  countActive,
  precheckCandidates,
  assertFriendsUnblocked
} from './noi-bo.js';

/**
 * Dự án 4, Task 12 — nhóm học (spec 6.1, 5.3, 5.6, 5.7). Cùng lõi chat với 1-1: MỘT dòng `chat_messages` cho mọi thành viên,
 * `seq` theo cuộc trò chuyện, `last_read_seq` theo thành viên (không nhân bản hộp thư).
 *
 * Bất biến: mỗi nhóm có ĐÚNG một `owner` đang ở trong nhóm. Mọi thao tác ghi chạy trong MỘT giao dịch và KHÓA DÒNG `conversations`
 * (`FOR UPDATE`) trước khi đọc quyền/số thành viên ⇒ hai yêu cầu thêm/xóa/rời/đổi vai trò cùng lúc được xếp hàng, không ai thấy trạng thái cũ.
 * Mọi lý do "không thêm được người này" (không là bạn, chặn hai chiều, dưới 18, khách, đang khóa/chờ xóa) cùng ra `peer_unavailable`
 * (không lộ ai dưới 18 / ai chặn mình). Tin hệ thống chỉ lưu `system_event` (không có chữ tiếng nào).
 * Cổng điều kiện (`gate`) gọi NGOÀI giao dịch (PGlite một kết nối sẽ treo nếu gọi trong transaction).
 */
const { conversations, conversationMembers, chatMessages, chatAttachments, blobDeletions } = schema;

export interface GroupOpts {
  /** cổng điều kiện chat (Task 3). Bỏ trống = chỉ kiểm bạn bè + chặn (route luôn truyền cổng) */
  gate?: ChatEligibilityFn;
  /** trần mềm số thành viên đang ở trong nhóm (cấu hình `GROUP_SOFT_CAP`, mặc định 1000) */
  softCap?: number;
  now?: Date;
  limits?: { CHAT_GROUP_TITLE_MAX: number; CHAT_GROUPS_PER_DAY: number };
}

/**
 * Cấp N số `seq` liên tiếp (một câu UPDATE khóa dòng) và ghi N tin hệ thống. Tin hệ thống KHÔNG qua bộ giới hạn tốc độ,
 * KHÔNG có người gửi, KHÔNG có chữ.
 */
export async function appendSystemMessages(tx: Tx, cid: string, events: readonly SystemEvent[], now: Date): Promise<{ rows: MessageRow[]; pre: number; post: number }> {
  const n = events.length;
  const [r] = await tx
    .update(conversations)
    .set({ lastSeq: sql`${conversations.lastSeq} + ${n}`, lastMessageAt: sql`greatest(coalesce(${conversations.lastMessageAt}, ${now.toISOString()}::timestamptz), ${now.toISOString()}::timestamptz)` })
    .where(eq(conversations.id, cid))
    .returning({ seq: conversations.lastSeq });
  const first = r.seq - n + 1;
  const inserted = await tx
    .insert(chatMessages)
    .values(events.map((e, i) => ({ conversationId: cid, seq: first + i, senderId: null, kind: 'system' as const, systemEvent: e as Record<string, unknown>, createdAt: now })))
    .returning();
  const rows: MessageRow[] = inserted.map((m) => ({ m, name: null, attId: null, attMedia: null, attDuration: null, attWidth: null, attHeight: null, attWaveform: null }));
  return { rows, pre: first - 1, post: r.seq };
}

/** Phát tin hệ thống + các khung thay đổi tới thành viên HIỆN TẠI (sau commit; mất khung thì client bù bằng REST) */
async function announce(
  db: Db,
  bus: RealtimeBus,
  cid: string,
  rows: readonly MessageRow[],
  frames: (members: string[]) => Array<{ to: readonly string[]; frame: Parameters<typeof safePublish>[2] }>
): Promise<void> {
  await bestEffort(async () => {
    const members = (await activeMembers(db, cid)).map((m) => m.userId);
    for (const row of rows) safePublish(bus, members, { t: 'msg', message: toMessage(row, '', new Set()) });
    for (const f of frames(members)) safePublish(bus, f.to, f.frame);
  });
}

/** Nhóm vừa chạm ≥ 200 thành viên: tắt sẵn thông báo đẩy (chỉ lưu cờ). Người đã có cài đặt riêng (đã tắt) giữ nguyên. */
async function defaultMuteLargeGroup(tx: Tx, cid: string, oldCount: number, newCount: number, newIds: readonly string[]): Promise<void> {
  if (newCount < GROUP_PUSH_MUTE_THRESHOLD) return;
  const crossed = oldCount < GROUP_PUSH_MUTE_THRESHOLD;
  await tx
    .update(conversationMembers)
    .set({ mutedUntil: MUTED_FOREVER })
    .where(
      and(
        eq(conversationMembers.conversationId, cid),
        isNull(conversationMembers.leftAt),
        isNull(conversationMembers.mutedUntil),
        crossed ? undefined : inArray(conversationMembers.userId, [...newIds])
      )
    );
}

/**
 * Bỏ nhóm (giải tán / người cuối rời). Còn tệp `pinned_by_report` (bằng chứng báo cáo, spec 5.8/5.9) → KHÔNG xóa: cho mọi thành viên rời
 * (nhóm "tàn" không ai thấy, tin + tệp giữ nguyên; việc dọn khi báo cáo đóng là của Task 17/18). Không có tệp ghim → xóa hẳn (cascade) và
 * đưa khóa tệp vào `blob_deletions` TRONG CÙNG giao dịch để job dọn xóa khỏi kho (không mồ côi). Trả `true` nếu xóa hẳn.
 */
export async function dissolveConversation(tx: Tx, cid: string, now: Date): Promise<boolean> {
  const files = await tx
    .select({ key: chatAttachments.blobKey, pinned: chatAttachments.pinnedByReport })
    .from(chatAttachments)
    .where(and(eq(chatAttachments.conversationId, cid), isNull(chatAttachments.purgedAt)));
  if (files.some((f) => f.pinned)) {
    // Chỉ giữ bằng chứng chat. Nhóm chưa bị xóa vật lý nên FK chưa dọn sự kiện.
    await tx.delete(schema.privateEvents).where(eq(schema.privateEvents.groupId, cid));
    await tx
      .update(conversationMembers)
      .set({ leftAt: now, role: 'member' })
      .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt)));
    return false;
  }
  if (files.length) await tx.insert(blobDeletions).values(files.map((f) => ({ blobKey: f.key, reason: 'chat_group_deleted' }))).onConflictDoNothing();
  await tx.delete(conversations).where(eq(conversations.id, cid));
  return true;
}

// ───────────────────────────── tạo nhóm ─────────────────────────────

/**
 * Tạo nhóm: người tạo = `owner`; `memberIds` chỉ là BẠN của người tạo, không chặn hai chiều, còn đủ điều kiện chat; ≤ 5 nhóm/24 giờ/người;
 * tổng thành viên (kể cả người tạo) ≤ `softCap`. Một người không hợp lệ → KHÔNG tạo gì. Có tin hệ thống `group_created` (seq 1).
 */
export async function createGroup(db: Db, bus: RealtimeBus, userId: string, input: { title: string; memberIds: readonly string[] }, opts: GroupOpts = {}): Promise<Conversation> {
  const now = opts.now ?? new Date();
  const softCap = opts.softCap ?? DEFAULT_SOFT_CAP;
  const titleMax = opts.limits?.CHAT_GROUP_TITLE_MAX ?? CHAT_LIMITS.groupTitleMax;
  const title = input.title.trim();
  const ids = [...new Set(input.memberIds)];
  if (!title || title.length > titleMax || title.includes('\u0000')) throw badRequest(`Tên nhóm phải từ 1 đến ${titleMax} ký tự`);
  if (!ids.length || ids.includes(userId)) throw badRequest('Danh sách thành viên không hợp lệ');
  if (ids.length + 1 > softCap) throw new GatewayError(409, ChatErrorCode.groupFull, `Nhóm tối đa ${softCap} thành viên`, { softCap });

  await precheckCandidates(db, opts.gate, userId, ids, now);

  const cid = await db.transaction(async (tx) => {
    // tuần tự hóa các lần tạo nhóm của CÙNG một người để hạn mức 5/ngày không bị vượt khi gửi song song
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`group_create:${userId}`}))`);
    const [recent] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(conversations)
      .where(and(eq(conversations.kind, 'group'), eq(conversations.createdBy, userId), gt(conversations.createdAt, new Date(now.getTime() - DAY))));
    if ((recent?.n ?? 0) >= (opts.limits?.CHAT_GROUPS_PER_DAY ?? CHAT_LIMITS.groupsPerDay)) {
      throw new GatewayError(429, ChatErrorCode.chatRate, 'Hôm nay bạn đã tạo quá nhiều nhóm', { retryAfterSec: 3600 });
    }
    await assertFriendsUnblocked(tx, userId, ids);

    const [conv] = await tx.insert(conversations).values({ kind: 'group', title, createdBy: userId, createdAt: now }).returning({ id: conversations.id });
    const { post } = await appendSystemMessages(tx, conv.id, [{ type: 'group_created', byUserId: userId }], now);
    // người vào từ đầu thấy tin hệ thống đầu tiên (joined_seq = 0); không có "chưa đọc" do chính việc tạo nhóm
    await tx.insert(conversationMembers).values([
      { conversationId: conv.id, userId, role: 'owner' as const, joinedAt: now, joinedSeq: 0, lastReadSeq: post },
      ...ids.map((u) => ({ conversationId: conv.id, userId: u, role: 'member' as const, joinedAt: now, joinedSeq: 0, lastReadSeq: post }))
    ]);
    await defaultMuteLargeGroup(tx, conv.id, 0, ids.length + 1, ids);
    return conv.id;
  });

  await bestEffort(async () => {
    const members = (await activeMembers(db, cid)).map((m) => m.userId);
    safePublish(bus, members, { t: 'conv', cid, change: 'created' });
  });
  return getConversation(db, userId, cid, now);
}

// ───────────────────────────── thêm / xóa / rời ─────────────────────────────

/**
 * Thêm thành viên (chủ/quản trị). Chỉ thêm BẠN của người thêm (không có link mời nhóm). Người đã ở trong nhóm thì bỏ qua (idempotent);
 * người từng rời/bị xóa vào lại = NGƯỜI MỚI (không thấy tin lúc vắng). Vượt `softCap` → `group_full`, không thêm ai.
 */
export async function addMembers(db: Db, bus: RealtimeBus, userId: string, cid: string, memberIds: readonly string[], opts: GroupOpts = {}): Promise<{ added: string[] }> {
  const now = opts.now ?? new Date();
  const softCap = opts.softCap ?? DEFAULT_SOFT_CAP;
  const ids = [...new Set(memberIds)];
  if (!ids.length || ids.length > GROUP_ADD_BATCH_MAX || ids.includes(userId)) throw badRequest('Danh sách thành viên không hợp lệ');

  // quyền TRƯỚC khi chạm bạn bè/cổng điều kiện (người ngoài/thành viên thường không dò được gì); người ĐÃ ở trong nhóm không cần qua cổng
  const already = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (!canManage(me.role)) throw forbidden('Chỉ chủ hoặc quản trị nhóm được thêm thành viên');
    const present = await tx
      .select({ u: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), inArray(conversationMembers.userId, ids), isNull(conversationMembers.leftAt)));
    return new Set(present.map((r) => r.u));
  });
  await precheckCandidates(db, opts.gate, userId, ids.filter((u) => !already.has(u)), now);

  const out = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (!canManage(me.role)) throw forbidden('Chỉ chủ hoặc quản trị nhóm được thêm thành viên');
    const present = await tx
      .select({ u: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), inArray(conversationMembers.userId, ids), isNull(conversationMembers.leftAt)));
    const here = new Set(present.map((r) => r.u));
    const toAdd = ids.filter((u) => !here.has(u));
    if (!toAdd.length) return { added: [] as string[], rows: [] as MessageRow[] };

    const oldCount = await countActive(tx, cid);
    if (oldCount + toAdd.length > softCap) throw new GatewayError(409, ChatErrorCode.groupFull, `Nhóm tối đa ${softCap} thành viên`, { softCap });
    await assertFriendsUnblocked(tx, userId, toAdd);

    const { rows, pre, post } = await appendSystemMessages(
      tx,
      cid,
      toAdd.map((u) => ({ type: 'member_added' as const, userId: u, byUserId: userId })),
      now
    );
    // người mới: joined_seq = last_seq TRƯỚC khi thêm (thấy tin "đã được thêm" nhưng không thấy tin cũ); vào lại = làm mới dòng cũ
    await tx
      .insert(conversationMembers)
      .values(toAdd.map((u) => ({ conversationId: cid, userId: u, role: 'member' as const, joinedAt: now, joinedSeq: pre, lastReadSeq: post })))
      .onConflictDoUpdate({
        target: [conversationMembers.conversationId, conversationMembers.userId],
        set: { role: 'member', joinedAt: now, joinedSeq: pre, leftAt: null, lastReadSeq: post, hiddenBeforeSeq: 0, mutedUntil: null },
        setWhere: isNotNull(conversationMembers.leftAt)
      });
    await defaultMuteLargeGroup(tx, cid, oldCount, oldCount + toAdd.length, toAdd);
    return { added: toAdd, rows };
  });

  if (out.added.length) {
    await announce(db, bus, cid, out.rows, (members) => out.added.map((u) => ({ to: members, frame: { t: 'member' as const, cid, userId: u, change: 'added' as const } })));
  }
  return { added: out.added };
}

/**
 * Xóa thành viên. Chủ xóa được quản trị và thành viên; quản trị chỉ xóa được thành viên thường; không ai xóa được chủ; tự xóa mình = `leaveGroup`.
 * Người bị xóa không đọc/ghi được nữa (`not_a_member`).
 */
export async function removeMember(db: Db, bus: RealtimeBus, userId: string, cid: string, targetId: string, now = new Date()): Promise<void> {
  if (targetId === userId) throw badRequest('Muốn rời nhóm hãy dùng chức năng rời nhóm');
  const rows = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (!canManage(me.role)) throw forbidden('Chỉ chủ hoặc quản trị nhóm được xóa thành viên');
    const [t] = await tx
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, targetId), isNull(conversationMembers.leftAt)));
    if (!t) throw new GatewayError(404, ChatErrorCode.notAMember, 'Người này không ở trong nhóm');
    if (t.role === 'owner' || (me.role === 'admin' && t.role !== 'member')) throw forbidden('Bạn không có quyền xóa người này');
    await tx
      .update(conversationMembers)
      .set({ leftAt: now, role: 'member' })
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, targetId)));
    return (await appendSystemMessages(tx, cid, [{ type: 'member_removed', userId: targetId, byUserId: userId }], now)).rows;
  });
  await announce(db, bus, cid, rows, (members) => [
    { to: [...members, targetId], frame: { t: 'member', cid, userId: targetId, change: 'removed' } }
  ]);
}

/**
 * Rời nhóm. Chủ rời: bắt buộc còn người kế vị — `successorId` (phải là thành viên đang ở trong nhóm) hoặc tự chọn quản trị rồi thành viên
 * vào SỚM nhất. Người cuối cùng rời → xóa nhóm. Người rời không đọc được tin về sau.
 */
export async function leaveGroup(db: Db, bus: RealtimeBus, userId: string, cid: string, opts: { successorId?: string; now?: Date } = {}): Promise<{ deleted: boolean }> {
  const now = opts.now ?? new Date();
  const out = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (opts.successorId !== undefined && me.role !== 'owner') throw badRequest('Chỉ chủ nhóm mới chọn người kế vị');
    const others = await tx
      .select({ userId: conversationMembers.userId, role: conversationMembers.role, joinedAt: conversationMembers.joinedAt })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt), ne(conversationMembers.userId, userId)))
      .orderBy(asc(conversationMembers.joinedAt), asc(conversationMembers.userId));
    if (!others.length) {
      await dissolveConversation(tx, cid, now); // chỉ còn mình người này đang ở trong nhóm ⇒ khung báo chỉ gửi cho họ
      return { deleted: true as const, audience: [userId], rows: [] as MessageRow[], successor: null as string | null };
    }
    let successor: string | null = null;
    if (me.role === 'owner') {
      if (opts.successorId !== undefined) {
        if (!others.some((o) => o.userId === opts.successorId)) throw new GatewayError(404, ChatErrorCode.notAMember, 'Người kế vị không ở trong nhóm');
        successor = opts.successorId;
      } else {
        successor = (others.find((o) => o.role === 'admin') ?? others[0]).userId;
      }
      await tx
        .update(conversationMembers)
        .set({ role: 'owner' })
        .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, successor)));
    }
    await tx
      .update(conversationMembers)
      .set({ leftAt: now, role: 'member' })
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, userId)));
    const { rows } = await appendSystemMessages(tx, cid, [{ type: 'member_left', userId }], now);
    return { deleted: false as const, audience: [] as string[], rows, successor };
  });

  if (out.deleted) {
    for (const u of out.audience) safePublish(bus, [u], { t: 'member', cid, userId: u, change: 'removed' });
    return { deleted: true };
  }
  await announce(db, bus, cid, out.rows, (members) => [
    { to: [...members, userId], frame: { t: 'member', cid, userId, change: 'left' } },
    ...(out.successor ? [{ to: members, frame: { t: 'member' as const, cid, userId: out.successor, change: 'role' as const } }] : [])
  ]);
  return { deleted: false };
}

// ───────────────────────────── tên, vai trò, giải tán ─────────────────────────────

/** Đổi tên nhóm (chủ/quản trị). Tin hệ thống `title_changed` mang tên mới (dữ liệu, không phải câu chữ). */
export async function setTitle(db: Db, bus: RealtimeBus, userId: string, cid: string, rawTitle: string, now = new Date(), titleMax: number = CHAT_LIMITS.groupTitleMax): Promise<void> {
  const title = rawTitle.trim();
  if (!title || title.length > titleMax || title.includes('\u0000')) throw badRequest(`Tên nhóm phải từ 1 đến ${titleMax} ký tự`);
  const rows = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (!canManage(me.role)) throw forbidden('Chỉ chủ hoặc quản trị nhóm được đổi tên');
    await tx.update(conversations).set({ title }).where(eq(conversations.id, cid));
    return (await appendSystemMessages(tx, cid, [{ type: 'title_changed', byUserId: userId, title }], now)).rows;
  });
  await announce(db, bus, cid, rows, (members) => [{ to: members, frame: { t: 'conv', cid, change: 'title' } }]);
}

/** Đổi vai trò (CHỈ chủ): `admin` ⇄ `member`. Không đổi vai trò chính mình, không đặt ai làm `owner` ở đây (dùng `transferOwner`). */
export async function setRole(db: Db, bus: RealtimeBus, userId: string, cid: string, targetId: string, role: 'admin' | 'member'): Promise<void> {
  if (role !== 'admin' && role !== 'member') throw badRequest('Vai trò không hợp lệ');
  if (targetId === userId) throw badRequest('Không đổi được vai trò của chính mình');
  const changed = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (me.role !== 'owner') throw forbidden('Chỉ chủ nhóm được đổi vai trò');
    const [t] = await tx
      .select()
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, targetId), isNull(conversationMembers.leftAt)));
    if (!t) throw new GatewayError(404, ChatErrorCode.notAMember, 'Người này không ở trong nhóm');
    if (t.role === role) return false;
    await tx
      .update(conversationMembers)
      .set({ role })
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, targetId)));
    return true;
  });
  if (changed) await announce(db, bus, cid, [], (members) => [{ to: members, frame: { t: 'member', cid, userId: targetId, change: 'role' } }]);
}

/** Chuyển quyền chủ (CHỈ chủ) cho một thành viên đang ở trong nhóm; chủ cũ thành `admin`. */
export async function transferOwner(db: Db, bus: RealtimeBus, userId: string, cid: string, targetId: string): Promise<void> {
  if (targetId === userId) throw badRequest('Bạn đang là chủ nhóm');
  await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (me.role !== 'owner') throw forbidden('Chỉ chủ nhóm được chuyển quyền');
    const moved = await tx
      .update(conversationMembers)
      .set({ role: 'owner' })
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, targetId), isNull(conversationMembers.leftAt)))
      .returning({ u: conversationMembers.userId });
    if (!moved.length) throw new GatewayError(404, ChatErrorCode.notAMember, 'Người này không ở trong nhóm');
    await tx
      .update(conversationMembers)
      .set({ role: 'admin' })
      .where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, userId)));
  });
  await announce(db, bus, cid, [], (members) => [
    { to: members, frame: { t: 'member', cid, userId: targetId, change: 'role' } },
    { to: members, frame: { t: 'member', cid, userId, change: 'role' } }
  ]);
}

/** Giải tán nhóm (CHỈ chủ): xóa nhóm, thành viên và tin (cascade). Mọi thành viên nhận khung `member removed` của chính họ. */
export async function deleteGroup(db: Db, bus: RealtimeBus, userId: string, cid: string, now = new Date()): Promise<void> {
  const audience = await db.transaction(async (tx) => {
    const { me } = await lockGroup(tx, userId, cid);
    if (me.role !== 'owner') throw forbidden('Chỉ chủ nhóm được giải tán nhóm');
    const all = await tx
      .select({ u: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt)));
    await dissolveConversation(tx, cid, now);
    return all.map((r) => r.u);
  });
  await bestEffort(async () => {
    for (const u of audience) safePublish(bus, [u], { t: 'member', cid, userId: u, change: 'removed' });
  });
}
