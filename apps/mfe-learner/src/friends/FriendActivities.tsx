import type { FriendQuest } from '@vietlearning/contracts/api';
import PrivateEventsPanel from './PrivateEventsPanel';
import ChallengePanel from './ChallengePanel';

export default function FriendActivities({ friends }: { friends: FriendQuest[] }) {
  return <>
    {(import.meta as ImportMeta & { env: { VITE_PRIVATE_EVENTS_ENABLED?: string } })
      .env.VITE_PRIVATE_EVENTS_ENABLED === 'true' && <PrivateEventsPanel />}
    {(import.meta as ImportMeta & { env: { VITE_FRIEND_CHALLENGES_ENABLED?: string } })
      .env.VITE_FRIEND_CHALLENGES_ENABLED === 'true' && friends.length > 0 && <ChallengePanel friends={friends} />}
  </>;
}
