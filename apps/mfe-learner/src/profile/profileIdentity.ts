import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import { FriendsResponseSchema, SocialMeSchema } from '@vietlearning/contracts/api';

export function readDisplayName(getToken: RequestTokenProvider, signal: AbortSignal) {
  return request('/v1/friends', { schema: FriendsResponseSchema, signal, getToken });
}

export async function readIdentity(getToken: RequestTokenProvider, signal: AbortSignal) {
  const [profile, social] = await Promise.all([
    readDisplayName(getToken, signal).catch(() => null),
    request('/v1/chat/settings', { schema: SocialMeSchema, signal, getToken }).catch(() => null)
  ]);
  return { name: profile?.displayName, handle: social?.handle };
}
