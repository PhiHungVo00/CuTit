import { lazy, Suspense } from 'react';
import { FriendsScreen } from '@vietlearning/mfe-learner';
import { useChatEnabled } from '../../social/chatAvailability';

const Discovery = lazy(() => import('./FriendDiscoveryRoute'));

/** Tab Bạn bè — dùng tài khoản khách được (GĐ4c). */
export default function FriendsRoute() {
  const chatEnabled = useChatEnabled();
  return (
    <FriendsScreen
      messagingEnabled={chatEnabled}
      discovery={
        <Suspense fallback={null}>
          <Discovery />
        </Suspense>
      }
    />
  );
}
