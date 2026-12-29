import { z } from 'zod';

/**
 * Gợi ý kết bạn. Chỉ gợi ý người đã có đường nối: bạn của bạn, hoặc đang cùng một nhóm học. KHÔNG gợi ý người lạ
 * (spec bạn bè: không liệt kê người dùng). Người kia tắt được ở Quyền riêng tư.
 *
 * Tệp riêng (không gộp vào `friends.ts` hay barrel) để schema chỉ nằm trong chunk lười của mục gợi ý.
 */
export const FRIEND_SUGGESTIONS_MAX = 20;

/** Mã mờ theo từng người xem: không phải id người dùng, đem sang tài khoản khác thì vô nghĩa. */
export const FriendSuggestionIdSchema = z.string().regex(/^[a-f0-9]{32}$/);

/** Chỉ tên hiển thị và lý do. Không có id người dùng hay tên bạn bè (handle). */
export const FriendSuggestionSchema = z.object({
  id: FriendSuggestionIdSchema,
  displayName: z.string(),
  mutualFriends: z.number().int().nonnegative(),
  /** Tối đa hai người bạn chung, đều là bạn của người xem và đang bật gợi ý. Gateway cũ không trả. */
  mutualNames: z.array(z.string()).max(2).optional(),
  /** tên một nhóm học mà CẢ HAI đang ở trong; null = không chung nhóm */
  sharedGroup: z.string().nullable()
});
export type FriendSuggestion = z.infer<typeof FriendSuggestionSchema>;

/** GET /v1/friends/suggestions */
export const FriendSuggestionListSchema = z.object({ suggestions: z.array(FriendSuggestionSchema).max(FRIEND_SUGGESTIONS_MAX) });

/** POST /v1/friends/suggestions/:id/invite · DELETE /v1/friends/suggestions/:id */
export const FriendSuggestionParamsSchema = z.object({ id: FriendSuggestionIdSchema });
export const FriendSuggestionDismissResponseSchema = z.object({ dismissed: z.literal(true) });

/** 404: gợi ý không còn (đã mời, đã là bạn, người kia tắt gợi ý, chặn…) — MỘT mã cho mọi lý do */
export const SUGGESTION_GONE = 'suggestion_gone';
