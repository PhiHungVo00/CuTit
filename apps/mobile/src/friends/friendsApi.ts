import { GatewayRequestError, request } from '@vietlearning/api-client';
import {
  FriendInviteResponseSchema,
  FriendQuestSchema,
  FriendRemoveResponseSchema,
  FriendsResponseSchema,
  type FriendInvite,
  type FriendQuest,
  type FriendsResponse,
} from '@vietlearning/contracts/api';
import { session, type AuthUser } from '../auth/session';
import { FriendChallengesSchema } from '@vietlearning/contracts/api/friend-challenge';
import { LearnerEventsSchema } from '@vietlearning/contracts/api/private-event';
import { EventProfileList } from '@vietlearning/contracts/api/private-event-sharing';
import { DiligenceState } from '@vietlearning/contracts/api/verifiedXp';
import type { FriendActivityFlags } from './featureFlags';

type Owner = Pick<AuthUser, 'userId' | 'kind'>;

/** Ngày địa phương YYYY-MM-DD (giống `dayKey` trong `@vietlearning/state`). */
export function dayKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export interface FriendsApi {
  list(today: string, signal?: AbortSignal): Promise<FriendsResponse>;
  invite(signal?: AbortSignal): Promise<FriendInvite>;
  accept(code: string, today: string, signal?: AbortSignal): Promise<FriendQuest>;
  setGoal(
    id: string,
    goalMinutes: number,
    today: string,
    signal?: AbortSignal,
  ): Promise<FriendQuest>;
  remove(id: string, signal?: AbortSignal): Promise<void>;
}

/**
 * Lấy chủ phiên hiện tại qua `apps/mobile/src/auth/session.ts` (tạo khách lười
 * nếu chưa có phiên, tương tự `chatGateway.ts` vì `configureGateway` của app
 * chưa gắn `getToken` toàn cục).
 */
async function resolveOwner(): Promise<Owner> {
  const existing = await session.info();
  if (existing) return existing;
  const token = await session.getToken();
  const created = token ? await session.info() : null;
  if (!created) {
    throw new GatewayRequestError('unauthorized', 'Phiên chưa sẵn sàng');
  }
  return created;
}

async function authedRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    schema: Parameters<typeof request>[1]['schema'];
    signal?: AbortSignal;
  },
): Promise<T> {
  const owner = await resolveOwner();
  const result = await request(path, {
    ...options,
    getToken: (rejected?: string) => session.getUserToken(owner, rejected),
  });
  return result as T;
}

export const friendsApi: FriendsApi = {
  list: (today, signal) =>
    authedRequest<FriendsResponse>(`/v1/friends?today=${encodeURIComponent(today)}`, {
      schema: FriendsResponseSchema,
      signal,
    }),
  invite: signal =>
    authedRequest<FriendInvite>('/v1/friends/invite', {
      method: 'POST',
      schema: FriendInviteResponseSchema,
      signal,
    }),
  accept: (code, today, signal) =>
    authedRequest<FriendQuest>(`/v1/friends/accept?today=${encodeURIComponent(today)}`, {
      method: 'POST',
      body: { code },
      schema: FriendQuestSchema,
      signal,
    }),
  setGoal: (id, goalMinutes, today, signal) =>
    authedRequest<FriendQuest>(
      `/v1/friends/${encodeURIComponent(id)}/goal?today=${encodeURIComponent(today)}`,
      {
        method: 'PUT',
        body: { goalMinutes },
        schema: FriendQuestSchema,
        signal,
      },
    ),
  remove: async (id, signal) => {
    await authedRequest(`/v1/friends/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      schema: FriendRemoveResponseSchema,
      signal,
    });
  },
};

/** Gateway áp dụng cả cờ triển khai lẫn công tắc quản trị trên các route này. */
export async function loadFriendActivityFlags(signal: AbortSignal): Promise<FriendActivityFlags> {
  const owner = await session.info();
  if (!owner || owner.kind !== 'account') return {};
  const options = { signal, getToken: (rejected?: string) => session.getUserToken(owner, rejected) };
  const [challenges, events, sharing, xp] = await Promise.allSettled([
    request('/v1/friend-challenges', { ...options, schema: FriendChallengesSchema }),
    request('/v1/private-events', { ...options, schema: LearnerEventsSchema }),
    request('/v1/private-events/sharing-v3', { ...options, schema: EventProfileList }),
    request('/v1/diligence/xp', { ...options, schema: DiligenceState }),
  ]);
  return {
    friendChallengesEnabled: challenges.status === 'fulfilled',
    privateEventsEnabled: events.status === 'fulfilled',
    privateEventSharingEnabled: sharing.status === 'fulfilled',
    diligenceEnabled: xp.status === 'fulfilled' && (xp.value?.mode === 'on' || xp.value?.mode === 'off'),
  };
}
