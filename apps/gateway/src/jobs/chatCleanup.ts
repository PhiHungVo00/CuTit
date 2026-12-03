import { and, eq, lt } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import { CHAT_RETENTION } from '@vietlearning/contracts/api';
import { schema, type Db, type DbProvider } from '../db/client.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { runChatBlobMaintenance } from '../services/chat/attachments.js';
import { expireReportEvidence } from '../services/chat/reports.js';
import { purgeStalePushTokens } from '../services/push/tokens.js';

const FIRST_MS = 120_000;
const EVERY_MS = 24 * 3600 * 1000;
const { friendRequests } = schema;

export interface ChatCleanupResult {
  evidence: number;
  unattached: number;
  retried: number;
  pushTokens: number;
  friendRequests: number;
}

/**
 * Dọn định kỳ của chat (Task 18, spec 5.9). Idempotent, an toàn nhiều instance. KHÔNG xóa tin nhắn hay lịch sử cuộc gọi
 * (spec: lưu vĩnh viễn). Thứ tự: hết hạn bằng chứng TRƯỚC để tệp vừa bỏ ghim được dọn ngay trong lượt này.
 */
export async function runChatCleanup(db: Db, blob: BlobStore, now: Date, deps: { sweepCalls?: () => Promise<void> } = {}): Promise<ChatCleanupResult> {
  const evidence = await expireReportEvidence(db, now);
  const { unattached, retried } = await runChatBlobMaintenance(db, blob, now);
  const pushTokens = await purgeStalePushTokens(db, now);
  const expired = await db
    .update(friendRequests)
    .set({ status: 'canceled', resolvedAt: now })
    .where(and(eq(friendRequests.status, 'pending'), lt(friendRequests.createdAt, new Date(now.getTime() - CHAT_RETENTION.friendRequestPendingDays * EVERY_MS))))
    .returning({ id: friendRequests.id });
  await deps.sweepCalls?.(); // cuộc gọi mở quá 6 giờ => 'timeout'
  return { evidence, unattached, retried, pushTokens, friendRequests: expired.length };
}

/** Lần đầu sau 2 phút, rồi mỗi 24 giờ. Trả hàm dừng. Test gọi thẳng `runChatCleanup`. */
export function startChatCleanupJob(o: { db: DbProvider; blob: BlobStore; log: FastifyBaseLogger; enabled: boolean; now?: () => Date; sweepCalls?: () => Promise<void> }): () => void {
  if (!o.enabled) return () => undefined;
  const run = () =>
    o.db
      .get()
      .then((d) => runChatCleanup(d, o.blob, (o.now ?? (() => new Date()))(), { sweepCalls: o.sweepCalls }))
      .then((r) => Object.values(r).some(Boolean) && o.log.info(r, 'chat data cleaned'))
      .catch((err: unknown) => o.log.warn({ err }, 'chat cleanup failed'));
  let timer: NodeJS.Timeout = setTimeout(() => {
    void run();
    timer = setInterval(() => void run(), EVERY_MS).unref();
  }, FIRST_MS).unref();
  return () => {
    clearTimeout(timer);
    clearInterval(timer);
  };
}
