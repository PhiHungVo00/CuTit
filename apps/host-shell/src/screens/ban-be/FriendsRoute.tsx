import { FriendsScreen } from '@vietlearning/mfe-learner';
import { useChatEnabled } from '../../social/chatAvailability';

/** Tab Bạn bè — dùng tài khoản khách được (GĐ4c). */
export default function FriendsRoute() {
  const chatEnabled = useChatEnabled();
  return <FriendsScreen messagingEnabled={chatEnabled} />;
}
