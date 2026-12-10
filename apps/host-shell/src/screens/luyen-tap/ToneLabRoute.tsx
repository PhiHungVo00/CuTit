import { Link } from 'react-router-dom';
import { ToneLabScreen } from '@vietlearning/mfe-speech-lab';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({ back: 'Luyện tập' }, { back: 'Practice' });

/** Route M2 (bọc mỏng để chunk lazy có tên "ToneLabRoute" thay vì "index"). Host cấp nút quay lại về tab Luyện tập. */
export default function ToneLabRoute() {
  const t = useT();
  return (
    <ToneLabScreen
      back={
        <Link to="/luyen-tap-chung" className="quiet detail-back">
          <span aria-hidden="true">←</span> {t('back')}
        </Link>
      }
    />
  );
}
