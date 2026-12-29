import { PROFILE_NOTICES_PATH, ProfileNoticesResponseSchema, type ProfileNotice } from '@vietlearning/contracts/api/profileNotice';
import { request, send } from './index.js';
import { getAuthSession } from './session.js';

/** Lời nhắc về ảnh, tên của mình. Chưa có phiên thì không gọi mạng (không tự tạo khách). */
export async function listProfileNotices(signal?: AbortSignal): Promise<ProfileNotice[]> {
  if (!(await getAuthSession().info())) return [];
  return (await request(PROFILE_NOTICES_PATH, { schema: ProfileNoticesResponseSchema, signal })).items;
}

export async function dismissProfileNotice(id: string): Promise<void> {
  await send(`${PROFILE_NOTICES_PATH}/${encodeURIComponent(id)}/dismiss`, 'POST', undefined);
}
