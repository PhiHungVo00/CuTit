import { AvatarContentTypeSchema } from '@vietlearning/contracts/api/avatar';
import type { BlobStore } from './BlobStore.js';

export const avatarFormats = { webp: AvatarContentTypeSchema.enum['image/webp'], jpg: AvatarContentTypeSchema.enum['image/jpeg'] };

export const avatarKey = (userId: string, ext: keyof typeof avatarFormats) => `avatar/${userId}.${ext}`;
export const avatarKeys = (userId: string) => [avatarKey(userId, 'webp'), avatarKey(userId, 'jpg')];

export async function deleteAvatar(blob: Pick<BlobStore, 'delete'>, userId: string): Promise<void> {
  await Promise.all(avatarKeys(userId).map((key) => blob.delete(key)));
}
