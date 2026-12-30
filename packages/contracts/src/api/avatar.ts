import { z } from 'zod';
import { UuidSchema } from './wire-formats.js';

export const AVATAR_MAX_BYTES = 40 * 1024;
export const AVATAR_NO_CONTENT = 204;
export const ME_AVATAR_PATH = '/me/avatar';
export const FRIEND_AVATAR_PATH = '/friends/:id/avatar';
/** ảnh người đang mời mình, theo mã lời mời */
export const REQUEST_AVATAR_PATH = '/friends/requests/:id/avatar';
/** ảnh người được gợi ý, theo mã gợi ý (`FriendSuggestionParamsSchema`) */
export const SUGGESTION_AVATAR_PATH = '/friends/suggestions/:id/avatar';
export const DILIGENCE_AVATAR_PATH = '/diligence/:id/avatar/:side';
export const USER_AVATAR_PATH = '/users/:id/avatar';

// Thứ tự cố định: tóc, nét mặt, áo, phụ kiện, nền, nón, khăn, kính. Không nhận URL hay ảnh ở đây.
export const ProfileChibiCode = z.string().length(8).regex(/^[0-7][0-3][0-4][0-2][0-3][01]{3}$/);
export const AvatarPutBodySchema = z.object({
  chibi: ProfileChibiCode.optional(),
  image: z.string().min(16).max(Math.ceil((AVATAR_MAX_BYTES * 4) / 3) + 8)
}).strict();
export const AvatarBase64Schema = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const AvatarParamsSchema = z.object({ id: UuidSchema });
export const DiligenceAvatarParamsSchema = AvatarParamsSchema.extend({ side: z.enum(['self', 'peer']) });
export const AvatarContentTypeSchema = z.enum(['image/webp', 'image/jpeg']);
