import { send } from './index.js';

/**
 * Ảnh đại diện (Gateway: PUT/DELETE /v1/me/avatar, GET /v1/users/:id/avatar). Thẻ <img> không gửi được Bearer nên tải
 * bằng fetch rồi tạo URL đối tượng; kết quả (kể cả "không có ảnh" = null) nhớ 5 phút trong bộ nhớ để danh sách không gọi lặp.
 */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; url: Promise<string | null> }>();

async function load(userId: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await send(`/v1/users/${encodeURIComponent(userId)}/avatar`, 'GET', undefined, signal, 'image/*');
    return URL.createObjectURL(await res.blob());
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** URL ảnh đại diện của một người (bạn bè hoặc chính mình), hoặc null nếu chưa có / không được xem. Lỗi mạng => ném, không nhớ. */
export function avatarUrl(userId: string, signal?: AbortSignal): Promise<string | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.url;
  const url = load(userId, signal);
  cache.set(userId, { at: Date.now(), url });
  url.catch(() => cache.delete(userId));
  return url;
}

/** Quên ảnh đã nhớ (sau khi đổi/xóa ảnh của mình) */
export function forgetAvatars(): void {
  for (const { url } of cache.values()) void url.then((u) => u && URL.revokeObjectURL(u), () => undefined);
  cache.clear();
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Tải ảnh của chính mình (WebP/JPEG đã nén, ≤ 40 KB; Gateway kiểm lại theo nội dung) */
export async function uploadAvatar(image: Blob): Promise<void> {
  await send('/v1/me/avatar', 'PUT', { image: toBase64(new Uint8Array(await image.arrayBuffer())) });
  forgetAvatars();
}

export async function removeAvatar(): Promise<void> {
  await send('/v1/me/avatar', 'DELETE', undefined);
  forgetAvatars();
}
