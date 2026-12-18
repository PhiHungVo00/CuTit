import { useLocation } from 'react-router-dom';
import { DisplayNameScreen } from '@vietlearning/mfe-learner';

export default function DisplayNameRoute() {
  const { state } = useLocation();
  // Chỉ quay về đúng luồng đã mở shortcut; không đọc URL từ query hoặc nhận đích bên ngoài.
  const from = state?.returnTo;
  return <DisplayNameScreen returnTo={from === '/ban-be' || from === '/tin-nhan' ? from : '/ho-so'} />;
}
