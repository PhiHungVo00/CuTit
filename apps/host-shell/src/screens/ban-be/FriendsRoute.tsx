import { FriendsScreen } from '@vietlearning/mfe-learner';
import { SOCIAL_ENTRY_ENABLED } from '../../social/flag';

/** Tab Bạn bè — dùng tài khoản khách được (GĐ4c). */
export default function FriendsRoute() {
  return <FriendsScreen messagingEnabled={SOCIAL_ENTRY_ENABLED} />;
}
