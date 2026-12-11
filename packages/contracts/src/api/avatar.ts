import { z } from 'zod';

export const AVATAR_MAX_BYTES = 40 * 1024;
export const AVATAR_NO_CONTENT = 204;
export const ME_AVATAR_PATH = '/me/avatar';
export const USER_AVATAR_PATH = '/users/:id/avatar';

export const AvatarPutBodySchema = z.object({
  image: z.string().min(16).max(Math.ceil((AVATAR_MAX_BYTES * 4) / 3) + 8)
}).strict();
export const AvatarBase64Schema = z.string().regex(/^[A-Za-z0-9+/]+={0,2}$/);
export const AvatarParamsSchema = z.object({ id: z.string().uuid() });
export const AvatarContentTypeSchema = z.enum(['image/webp', 'image/jpeg']);
