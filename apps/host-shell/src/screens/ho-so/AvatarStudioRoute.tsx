import { AvatarEditor } from '@vietlearning/mfe-learner';
import { useNavigate } from 'react-router-dom';

/** Màn phối nhân vật riêng để quay lại Hồ sơ bằng nút hệ thống hoặc nút Hủy. */
export default function AvatarStudioRoute() {
  const navigate = useNavigate();
  return (
    <div className="cu cu-screen">
      <div className="workspace" data-zone="passport">
        <AvatarEditor finish={(saved) => navigate('/ho-so', { replace: true, state: { avatarSaved: saved } })} />
      </div>
    </div>
  );
}
