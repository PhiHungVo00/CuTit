import { request, send } from '@vietlearning/api-client';
import type { AnnouncementOptIn, AnnouncementPrefResponse } from '@vietlearning/contracts/api/broadcasts';

const enc = encodeURIComponent;

/** Client REST riêng cho opt-in thông báo hàng loạt (chỉ chunk native lười nạp, không làm nặng SocialRoute). */
export async function getAnnouncementPref(consentId?: string, signal?: AbortSignal): Promise<AnnouncementPrefResponse> {
  const { AnnouncementPrefResponseSchema } = await import('@vietlearning/contracts/api/broadcasts');
  const q = consentId ? `?consentId=${enc(consentId)}` : '';
  return request(`/v1/push/preferences${q}`, { method: 'GET', signal, schema: AnnouncementPrefResponseSchema });
}

export async function setAnnouncementOptIn(input: AnnouncementOptIn, signal?: AbortSignal): Promise<void> {
  const { AnnouncementOptInSchema } = await import('@vietlearning/contracts/api/broadcasts');
  const body = AnnouncementOptInSchema.parse(input);
  await send('/v1/push/announcements', 'PUT', body, signal);
}

export async function revokeAnnouncementConsent(consentId: string, signal?: AbortSignal): Promise<void> {
  await send(`/v1/push/announcements/${enc(consentId)}`, 'DELETE', undefined, signal);
}
