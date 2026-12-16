import { useLocation } from 'react-router-dom';
import { ProfileScreen } from '@vietlearning/mfe-learner';
import { useChatEnabled } from '../../social/chatAvailability';

/** Route bọc mỏng để chunk lazy có tên ổn định "ProfileRoute" — tab Hồ sơ (phương án B). */
export default function ProfileRoute() {
  const chatEnabled = useChatEnabled();
  const { state } = useLocation();
  return <ProfileScreen messagesEnabled={chatEnabled} avatarSaved={state?.avatarSaved === true} />;
}
