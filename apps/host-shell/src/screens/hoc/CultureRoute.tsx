import { Link } from 'react-router-dom';
import { CultureGuideScreen } from '@vietlearning/mfe-knowledge';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({ back: 'Luyện tập' }, { back: 'Practice' });

/** Route M10 (bọc mỏng để chunk lazy có tên ổn định "CultureRoute"). Host cấp nút quay lại về Luyện tập. */
export default function CultureRoute() {
  const t = useT();
  return (
    <CultureGuideScreen
      back={
        <Link to="/luyen-tap-chung" className="quiet detail-back inline-flex items-center">
          <span aria-hidden="true">←</span> {t('back')}
        </Link>
      }
    />
  );
}
