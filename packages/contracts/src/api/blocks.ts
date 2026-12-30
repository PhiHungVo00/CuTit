import { z } from 'zod';

/**
 * Danh sách "Người đã chặn" (#608). CHỈ người mà chính người xem đã chặn, không bao giờ lộ ai đã chặn mình.
 * Chặn/bỏ chặn vẫn là PUT/DELETE /v1/chat/blocks/:userId (chat-social).
 * Tệp riêng (không gộp vào barrel) để schema chỉ nằm trong chunk lười của màn này.
 */
export const BLOCKED_LIST_MAX = 100;

export const BlockedUserSchema = z.object({
  userId: z.uuid(),
  /** null = người kia chưa có (hoặc đã mất) hồ sơ bạn bè: vẫn phải hiện để bỏ chặn được */
  displayName: z.string().nullable(),
  blockedAt: z.iso.datetime()
});
export type BlockedUser = z.infer<typeof BlockedUserSchema>;

/** GET /v1/chat/blocks — mới nhất trước */
export const BlockedUserListSchema = z.object({ blocked: z.array(BlockedUserSchema).max(BLOCKED_LIST_MAX) });

/** DELETE /v1/chat/blocks/:userId (cùng phản hồi với `BlockResponseSchema` của chat-social) */
export const UnblockResponseSchema = z.object({ blocked: z.literal(false) });
