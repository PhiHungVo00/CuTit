import { AvatarContentTypeSchema } from '@vietlearning/contracts/api/avatar';
import type { BlobStore } from './BlobStore.js';

export const avatarFormats = { webp: AvatarContentTypeSchema.enum['image/webp'], jpg: AvatarContentTypeSchema.enum['image/jpeg'] };

export const avatarKey = (userId: string, ext: keyof typeof avatarFormats) => `avatar/${userId}.${ext}`;
export const avatarKeys = (userId: string) => [avatarKey(userId, 'webp'), avatarKey(userId, 'jpg')];

export async function deleteAvatar(blob: Pick<BlobStore, 'delete'>, userId: string): Promise<void> {
  await Promise.all(avatarKeys(userId).map((key) => blob.delete(key)));
}

/** Khóa tệp ảnh đang có của người này, hoặc null */
export async function findAvatar(blob: Pick<BlobStore, 'exists'>, userId: string): Promise<string | null> {
  for (const key of avatarKeys(userId)) if (await blob.exists(key)) return key;
  return null;
}
