import { useNavigate } from 'react-router-dom';
import { DialectScreen } from '@vietlearning/mfe-speech-lab';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({ back: '← Học' }, { back: '← Learn' });

/** Route M6 (bọc mỏng để chunk lazy có tên ổn định "DialectRoute"); host thêm nút quay lại về tab Học. */
export default function DialectRoute() {
  const t = useT();
  const navigate = useNavigate();
  return (
    <DialectScreen
      back={
        <button type="button" className="quiet detail-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>
          {t('back')}
        </button>
      }
    />
  );
}
