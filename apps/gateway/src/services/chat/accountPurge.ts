import { and, asc, eq, inArray, isNull, ne } from 'drizzle-orm';
import { schema } from '../../db/client.js';
import type { RealtimeBus } from '../realtime/RealtimeBus.js';
import type { Tx } from './conversations.js';
import { dissolveConversation } from './groups.js';
import { safePublish } from './messages.js';

/**
 * Dự án 4 Task 18 (spec 5.9) — phần CHAT của việc xóa cứng một tài khoản, chạy TRONG giao dịch xóa (xem `eraseAccount`).
 * Thứ tự khóa: `conversations` (theo id) rồi `users` — cùng chiều với gửi tin / thêm thành viên (khóa cuộc trò chuyện rồi
 * khóa ngoại tới users), nên không tạo vòng chờ.
 */
const { conversations, conversationMembers, chatMessages, chatAttachments, blobDeletions } = schema;

/** Nhóm bị ảnh hưởng bởi việc xóa, để báo cho người còn lại SAU commit */
export interface ErasedGroup {
  cid: string;
  audience: string[];
  /** chủ mới (chỉ khi người bị xóa là chủ) */
  successor: string | null;
}

/** Khóa mọi cuộc trò chuyện người này từng ở. Phải gọi TRƯỚC khi khóa dòng users. */
export async function lockUserConversations(tx: Tx, userId: string): Promise<void> {
  const mine = tx.select({ id: conversationMembers.conversationId }).from(conversationMembers).where(eq(conversationMembers.userId, userId));
  await tx.select({ id: conversations.id }).from(conversations).where(inArray(conversations.id, mine)).orderBy(asc(conversations.id)).for('update');
}

/**
 * Phải chạy TRƯỚC `delete from users` (sau đó `sender_id`/`uploader_id` thành NULL, không tìm lại được) và sau khi đã khóa
 * dòng users (không còn tin/tệp mới của người này chen vào).
 *  - mọi tin của họ (kể cả đã thu hồi): xóa chữ + gỡ tệp, `account_deleted`, GIỮ dòng để `seq` liền;
 *  - mọi tệp họ tải lên, trừ tệp bị báo cáo ghim (bằng chứng, job dọn lo khi hết hạn): đặt `purged_at` + `blob_deletions`;
 *  - nhóm họ làm chủ: chuyển cho thành viên vào SỚM nhất; không còn ai thì giải tán.
 * Trả khóa tệp cần xóa khỏi kho sau commit và danh sách nhóm cần báo.
 */
export async function purgeUserChatTx(tx: Tx, userId: string, now: Date): Promise<{ keys: string[]; groups: ErasedGroup[] }> {
  // một câu cho mọi tin: các CHECK (nội dung theo loại, cặp deleted_at/deleted_kind) được thỏa cùng lúc
  const mineMessages = await tx.select({ id: chatMessages.id, deletedAt: chatMessages.deletedAt }).from(chatMessages).where(and(eq(chatMessages.senderId, userId), ne(chatMessages.kind, 'system')));
  const alive = mineMessages.filter((m) => !m.deletedAt).map((m) => m.id);
  const recalled = mineMessages.filter((m) => m.deletedAt).map((m) => m.id);
  const scrub = { body: null, attachmentId: null, deletedKind: 'account_deleted' as const };
  if (alive.length) await tx.update(chatMessages).set({ ...scrub, deletedAt: now }).where(and(eq(chatMessages.senderId, userId), isNull(chatMessages.deletedAt), ne(chatMessages.kind, 'system')));
  if (recalled.length) await tx.update(chatMessages).set(scrub).where(and(eq(chatMessages.senderId, userId), eq(chatMessages.deletedKind, 'recalled')));

  const keys = new Set<string>();
  const files = await tx
    .update(chatAttachments)
    .set({ purgedAt: now })
    .where(and(eq(chatAttachments.uploaderId, userId), isNull(chatAttachments.purgedAt), eq(chatAttachments.pinnedByReport, false)))
    .returning({ k: chatAttachments.blobKey });
  for (const f of files) keys.add(f.k);
  if (files.length) await tx.insert(blobDeletions).values(files.map((f) => ({ blobKey: f.k, reason: 'account_deleted' }))).onConflictDoNothing();

  const groups: ErasedGroup[] = [];
  const memberships = await tx
    .select({ cid: conversationMembers.conversationId, role: conversationMembers.role })
    .from(conversationMembers)
    .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
    .where(and(eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt), eq(conversations.kind, 'group')));
  for (const { cid, role } of memberships) {
    const others = await tx
      .select({ userId: conversationMembers.userId })
      .from(conversationMembers)
      .where(and(eq(conversationMembers.conversationId, cid), isNull(conversationMembers.leftAt), ne(conversationMembers.userId, userId)))
      .orderBy(asc(conversationMembers.joinedAt), asc(conversationMembers.userId));
    if (!others.length) {
      // giải tán: tệp (không ghim) của người đã rời nhóm cũng đi theo => nhớ khóa để xóa ngay sau commit
      const rest = await tx.select({ k: chatAttachments.blobKey, pinned: chatAttachments.pinnedByReport }).from(chatAttachments).where(and(eq(chatAttachments.conversationId, cid), isNull(chatAttachments.purgedAt)));
      if (await dissolveConversation(tx, cid, now)) for (const f of rest) keys.add(f.k);
      continue;
    }
    let successor: string | null = null;
    if (role === 'owner') {
      successor = others[0].userId;
      // người bị xóa nhả vai chủ TRƯỚC (mỗi nhóm đúng một chủ)
      await tx.update(conversationMembers).set({ role: 'member' }).where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, userId)));
      await tx.update(conversationMembers).set({ role: 'owner' }).where(and(eq(conversationMembers.conversationId, cid), eq(conversationMembers.userId, successor)));
    }
    groups.push({ cid, audience: others.map((o) => o.userId), successor });
  }
  return { keys: [...keys], groups };
}

/** Báo cho thành viên còn lại (khung mất thì client tự bù bằng REST) */
export function announceErased(bus: RealtimeBus, userId: string, groups: readonly ErasedGroup[]): void {
  for (const g of groups) {
    safePublish(bus, g.audience, { t: 'member', cid: g.cid, userId, change: 'left' });
    if (g.successor) safePublish(bus, g.audience, { t: 'member', cid: g.cid, userId: g.successor, change: 'role' });
  }
}
