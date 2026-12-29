import { lazy, Suspense } from 'react';
import { FriendsScreen } from '@vietlearning/mfe-learner';
import { useChatEnabled } from '../../social/chatAvailability';

const Discovery = lazy(() => import('./FriendDiscoveryRoute'));
const slot = (only: 'requests' | 'suggestions') => (
  <Suspense fallback={null}>
    <Discovery only={only} />
  </Suspense>
);

/** Tab Bạn bè — dùng tài khoản khách được (GĐ4c). */
export default function FriendsRoute() {
  const chatEnabled = useChatEnabled();
  return <FriendsScreen messagingEnabled={chatEnabled} requests={slot('requests')} suggestions={slot('suggestions')} />;
}
