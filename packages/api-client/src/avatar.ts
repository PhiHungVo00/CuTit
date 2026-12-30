import { AVATAR_NO_CONTENT, AvatarContentTypeSchema, AvatarParamsSchema, AvatarPutBodySchema, DILIGENCE_AVATAR_PATH, DiligenceAvatarParamsSchema, FRIEND_AVATAR_PATH, ME_AVATAR_PATH, REQUEST_AVATAR_PATH, SUGGESTION_AVATAR_PATH, USER_AVATAR_PATH } from '@vietlearning/contracts/api/avatar';
import { GatewayRequestError, send, type RequestTokenProvider } from './index.js';
import { getAuthSession } from './session.js';

/**
 * Ảnh đại diện (Gateway: PUT/DELETE /v1/me/avatar, GET /v1/users/:id/avatar). Thẻ <img> không gửi được Bearer nên tải
 * bằng fetch rồi tạo URL đối tượng; kết quả (kể cả "không có ảnh" = null) nhớ 5 phút trong bộ nhớ để danh sách không gọi lặp.
 */
const TTL_MS = 5 * 60_000;
const cache = new Map<string, { at: number; url: Promise<string | null> }>();

async function load(path: string, getToken: RequestTokenProvider, signal?: AbortSignal): Promise<string | null> {
  try {
    const res = await send('/v1' + path, 'GET', undefined, signal, 'image/*', false, { getToken, cache: 'no-store' });
    if (!AvatarContentTypeSchema.safeParse(res.headers.get('content-type')).success) {
      throw new GatewayRequestError('contract', 'Gateway trả định dạng ảnh đại diện không hợp lệ');
    }
    const image = await res.blob();
    signal?.throwIfAborted();
    return URL.createObjectURL(image);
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
    const url = load(USER_AVATAR_PATH.replace(':id', params.data.id), (rejected) => session.getUserToken(viewer, rejected), signal);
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

export type FriendAvatarTarget =
  | { kind: 'own' }
  | { kind: 'friend'; id: string }
  /** người đang mời mình, theo mã lời mời */
  | { kind: 'request'; id: string }
  /** người được gợi ý, theo mã gợi ý */
  | { kind: 'suggestion'; id: string }
  | { kind: 'diligence'; id: string; side: 'self' | 'peer' };

/** Luồng Bạn bè: tải qua quyền của cặp, không giữ cache avatar chung, phía gọi chịu trách nhiệm thu hồi blob URL. */
export async function friendAvatarUrl(target: FriendAvatarTarget, signal: AbortSignal): Promise<string | null> {
  let path = ME_AVATAR_PATH;
  if (target.kind === 'friend') {
    const p = AvatarParamsSchema.parse(target);
    path = FRIEND_AVATAR_PATH.replace(':id', p.id);
  } else if (target.kind === 'request') {
    path = REQUEST_AVATAR_PATH.replace(':id', AvatarParamsSchema.parse(target).id);
  } else if (target.kind === 'suggestion') {
    // Khớp FriendSuggestionIdSchema; không nhập schema đó vì sẽ tách thêm một chunk vào gói mở Tin nhắn
    if (!/^[a-f0-9]{32}$/.test(target.id)) throw new GatewayRequestError('invalid-request', 'Mã gợi ý không hợp lệ');
    path = SUGGESTION_AVATAR_PATH.replace(':id', target.id);
  } else if (target.kind === 'diligence') {
    const p = DiligenceAvatarParamsSchema.parse(target);
    path = DILIGENCE_AVATAR_PATH.replace(':id', p.id).replace(':side', p.side);
  }
  const session = getAuthSession();
  const viewer = await session.info();
  signal.throwIfAborted();
  if (!viewer || session.blockedReason()) return null;
  const src = await load(path, rejected => session.getUserToken(viewer, rejected), signal);
  const after = await session.info();
  if (!signal.aborted && !session.blockedReason() && after?.userId === viewer.userId && after.kind === viewer.kind) return src;
  if (src) URL.revokeObjectURL(src);
  return null;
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
export async function uploadAvatar(image: Blob, owner?: { userId: string; chibi?: string }): Promise<void> {
  const body = AvatarPutBodySchema.safeParse({ chibi: owner?.chibi, image: toBase64(new Uint8Array(await image.arrayBuffer())) });
  if (!body.success) throw new GatewayRequestError('invalid-request', 'Kích thước ảnh đại diện không hợp lệ');
  await updateAvatar('PUT', owner?.userId, body.data);
}

export function removeAvatar(userId?: string): Promise<void> {
  return updateAvatar('DELETE', userId);
}

async function updateAvatar(method: 'PUT' | 'DELETE', owner?: string, body?: { image: string; chibi?: string }): Promise<void> {
  // Cả lần gửi lại sau 401 cũng chỉ dùng tài khoản đã bắt đầu thao tác.
  const getToken: RequestTokenProvider | undefined = owner ? rejected => getAuthSession().getAccountToken(owner, rejected) : undefined;
  const response = await send('/v1' + ME_AVATAR_PATH, method, body, undefined, undefined, false, getToken ? { getToken } : undefined);
  if (response.status !== AVATAR_NO_CONTENT) throw new GatewayRequestError('contract', 'Gateway trả phản hồi cập nhật ảnh không hợp lệ');
  forgetAvatars();
}
