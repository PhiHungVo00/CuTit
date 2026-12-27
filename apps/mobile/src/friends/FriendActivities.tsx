/**
 * Khối hoạt động cùng bạn — chuyển từ `apps/mfe-learner/src/friends/FriendActivities.tsx`.
 */
import type { FriendQuest } from '@vietlearning/contracts/api';
import { ChallengePanel } from './ChallengePanel';
import { PrivateEventsPanel } from './PrivateEventsPanel';
import {
  isEventSharingEnabled,
  resolveFriendActivityFlags,
  type FriendActivityFlags,
} from './featureFlags';

export function FriendActivities({
  friends,
  messagingEnabled = true,
  flags,
}: {
  friends: FriendQuest[];
  messagingEnabled?: boolean;
  flags?: FriendActivityFlags;
}) {
  const resolved = resolveFriendActivityFlags(flags);
  const sharingEnabled = isEventSharingEnabled(messagingEnabled, resolved);

  return (
    <>
      {resolved.privateEventsEnabled ? (
        <PrivateEventsPanel sharingEnabled={sharingEnabled} />
      ) : null}
      {resolved.friendChallengesEnabled && friends.length > 0 ? (
        <ChallengePanel friends={friends} />
      ) : null}
    </>
  );
}

export default FriendActivities;
