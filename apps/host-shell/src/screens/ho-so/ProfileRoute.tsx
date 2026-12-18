import { useLocation } from 'react-router-dom';
import { ProfileScreen } from '@vietlearning/mfe-learner';

/** Route bọc mỏng để chunk lazy có tên ổn định "ProfileRoute" — tab Hồ sơ (phương án B). */
export default function ProfileRoute() {
  const { state } = useLocation();
  return <ProfileScreen avatarSaved={state?.avatarSaved === true} nameSaved={state?.displayNameSaved === true} />;
}
