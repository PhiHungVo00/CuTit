import { z } from 'zod';

/**
 * Một ô tìm bạn: gõ tên (không cần dấu) hoặc @tên. Người chưa quen chỉ hiện khi họ tự bật `findableByName`
 * (hoặc khi gõ đúng nguyên @tên của họ, như đường mời bằng @tên vốn có). Câu tìm đi trong thân POST để không vào log URL.
 * `id` là mã mờ gắn với NGƯỜI TÌM; phản hồi không có userId hay @tên.
 */
export const FRIEND_SEARCH_MIN = 2;
export const FRIEND_SEARCH_MAX_QUERY = 40;
export const FRIEND_SEARCH_MAX_RESULTS = 20;
export const SEARCH_GONE = 'search_result_gone';
export const SEARCH_DISABLED = 'search_disabled';

const Query = z.string().trim().min(FRIEND_SEARCH_MIN).max(FRIEND_SEARCH_MAX_QUERY);
const ResultId = z.string().regex(/^[a-f0-9]{32}$/);

export const FriendSearchRequestSchema = z.object({ q: Query }).strict();
export const FriendSearchResultSchema = z.object({
  id: ResultId,
  displayName: z.string(),
  relation: z.enum(['none', 'friend', 'sent', 'received']),
  /** quan hệ bạn (relation=friend) để nhắn tin, hoặc lời mời (sent/received) để hủy hay chấp nhận */
  refId: z.string().uuid().nullable(),
  mutualFriends: z.number().int().min(0),
  mutualNames: z.array(z.string()).max(2),
  sharedGroup: z.string().nullable()
});
export type FriendSearchResult = z.infer<typeof FriendSearchResultSchema>;
export const FriendSearchResponseSchema = z.object({ results: z.array(FriendSearchResultSchema).max(FRIEND_SEARCH_MAX_RESULTS) });

/** Mời người vừa tìm thấy: gửi lại câu tìm để máy chủ kiểm lại mọi điều kiện ở thời điểm mời */
export const FriendSearchInviteParamsSchema = z.object({ id: ResultId });
export const FriendSearchSettingSchema = z.object({ findableByName: z.boolean() }).strict();
