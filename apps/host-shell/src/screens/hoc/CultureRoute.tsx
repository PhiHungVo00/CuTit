import { Link } from 'react-router-dom';
import { CultureGuideScreen } from '@vietlearning/mfe-knowledge';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({ back: 'Lộ trình' }, { back: 'Path' });

/** Route M10 (bọc mỏng để chunk lazy có tên ổn định "CultureRoute"). Host cấp nút quay lại về lộ trình. */
export default function CultureRoute() {
  const t = useT();
  return (
    <CultureGuideScreen
      back={
        <Link to="/" className="quiet detail-back">
          <span aria-hidden="true">←</span> {t('back')}
        </Link>
      }
    />
  );
}
