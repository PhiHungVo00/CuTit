/**
 * Công tắc tính năng bạn bè — khớp cờ Vite của web:
 * - `FriendsPanel.tsx`: `VITE_CHAT_ENABLED && VITE_DILIGENCE_ENABLED`
 * - `FriendActivities.tsx`: `VITE_PRIVATE_EVENTS_ENABLED`, `VITE_FRIEND_CHALLENGES_ENABLED`
 * - `events/gate.ts`: `VITE_CHAT_ENABLED && VITE_PRIVATE_EVENTS_ENABLED && VITE_PRIVATE_EVENT_SHARING_ENABLED`
 * Mặc định `false` (giống web và `DAILY_QUEST_PREVIEW`), bật qua props khi dựng hoặc test.
 */
export interface FriendActivityFlags {
  diligenceEnabled?: boolean;
  privateEventsEnabled?: boolean;
  privateEventSharingEnabled?: boolean;
  friendChallengesEnabled?: boolean;
}

export const DEFAULT_FRIEND_ACTIVITY_FLAGS: Required<FriendActivityFlags> = {
  diligenceEnabled: false,
  privateEventsEnabled: false,
  privateEventSharingEnabled: false,
  friendChallengesEnabled: false,
};

export function resolveFriendActivityFlags(
  flags?: FriendActivityFlags,
): Required<FriendActivityFlags> {
  return {
    diligenceEnabled: flags?.diligenceEnabled ?? DEFAULT_FRIEND_ACTIVITY_FLAGS.diligenceEnabled,
    privateEventsEnabled:
      flags?.privateEventsEnabled ?? DEFAULT_FRIEND_ACTIVITY_FLAGS.privateEventsEnabled,
    privateEventSharingEnabled:
      flags?.privateEventSharingEnabled ??
      DEFAULT_FRIEND_ACTIVITY_FLAGS.privateEventSharingEnabled,
    friendChallengesEnabled:
      flags?.friendChallengesEnabled ?? DEFAULT_FRIEND_ACTIVITY_FLAGS.friendChallengesEnabled,
  };
}

export function isEventSharingEnabled(
  messagingEnabled: boolean,
  flags?: FriendActivityFlags,
): boolean {
  const resolved = resolveFriendActivityFlags(flags);
  return (
    messagingEnabled &&
    resolved.privateEventsEnabled &&
    resolved.privateEventSharingEnabled
  );
}
