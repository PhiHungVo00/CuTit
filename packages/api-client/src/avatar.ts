import { AVATAR_NO_CONTENT, AvatarContentTypeSchema, AvatarParamsSchema, AvatarPutBodySchema, ME_AVATAR_PATH, USER_AVATAR_PATH } from '@vietlearning/contracts/api/avatar';
import { GatewayRequestError, send, type RequestTokenProvider } from './index.js';
import { getAuthSession } from './session.js';

/**
 * Ảnh đại diện (Gateway: PUT/DELETE /v1/me/avatar, GET /v1/users/:id/avatar). Thẻ <img> không gửi được Bearer nên tải
 * bằng fetch rồi tạo URL đối tượng; kết quả (kể cả "không có ảnh" = null) nhớ 5 phút trong bộ nhớ để danh sách không gọi lặp.
 */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; url: Promise<string | null> }>();

async function load(id: string, getToken: RequestTokenProvider, signal?: AbortSignal): Promise<string | null> {
  try {
    const path = '/v1' + USER_AVATAR_PATH.replace(':id', id);
    const res = await send(path, 'GET', undefined, signal, 'image/*', false, { getToken, cache: 'no-store' });
    if (!AvatarContentTypeSchema.safeParse(res.headers.get('content-type')).success) {
      throw new GatewayRequestError('contract', 'Gateway trả định dạng ảnh đại diện không hợp lệ');
    }
    return URL.createObjectURL(await res.blob());
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

/** URL ảnh đại diện của một người (bạn bè hoặc chính mình), hoặc null nếu chưa có / không được xem. Lỗi mạng => ném, không nhớ. */
export async function avatarUrl(userId: string, signal?: AbortSignal): Promise<string | null> {
  const params = AvatarParamsSchema.safeParse({ id: userId });
  if (!params.success) throw new GatewayRequestError('invalid-request', 'Mã người dùng không hợp lệ');
  signal?.throwIfAborted();
  const session = getAuthSession();
  const viewer = await session.info();
  if (!viewer || session.blockedReason()) return null;
  const key = `${viewer.kind}:${viewer.userId}:${userId}`;
  let hit = cache.get(key);
  if (!hit || Date.now() - hit.at >= TTL_MS) {
    if (hit) release(hit.url);
    const url = load(params.data.id, (rejected) => session.getUserToken(viewer, rejected), signal);
    const entry = { at: Date.now(), url };
    cache.set(key, entry);
    void url.catch(() => {
      if (cache.get(key) === entry) cache.delete(key);
    });
    hit = entry;
  }
  const url = await hit.url;
  const active = await session.info();
  signal?.throwIfAborted();
  return active?.userId === viewer.userId && active.kind === viewer.kind && !session.blockedReason() ? url : null;
}

function release(url: Promise<string | null>): void {
  void url.then((u) => u && URL.revokeObjectURL(u), () => undefined);
}

/** Quên ảnh đã nhớ (sau khi đổi/xóa ảnh của mình) */
export function forgetAvatars(): void {
  for (const { url } of cache.values()) release(url);
  cache.clear();
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Tải ảnh của chính mình (WebP/JPEG đã nén, ≤ 40 KB; Gateway kiểm lại theo nội dung) */
export async function uploadAvatar(image: Blob): Promise<void> {
  const body = AvatarPutBodySchema.safeParse({ image: toBase64(new Uint8Array(await image.arrayBuffer())) });
  if (!body.success) throw new GatewayRequestError('invalid-request', 'Kích thước ảnh đại diện không hợp lệ');
  await updateAvatar('PUT', body.data);
}

export function removeAvatar(): Promise<void> {
  return updateAvatar('DELETE');
}

async function updateAvatar(method: 'PUT' | 'DELETE', body?: { image: string }): Promise<void> {
  const response = await send('/v1' + ME_AVATAR_PATH, method, body);
  if (response.status !== AVATAR_NO_CONTENT) throw new GatewayRequestError('contract', 'Gateway trả phản hồi cập nhật ảnh không hợp lệ');
  forgetAvatars();
}
