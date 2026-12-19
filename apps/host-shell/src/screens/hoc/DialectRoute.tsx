import { Link } from 'react-router-dom';
import { DialectScreen } from '@vietlearning/mfe-speech-lab';
import { defineMessages } from '@vietlearning/state';

const { useT } = defineMessages({ back: 'Luyện tập' }, { back: 'Practice' });

/** Route M6 (bọc mỏng để chunk lazy có tên ổn định "DialectRoute"); host thêm lối quay lại tab Luyện tập. */
export default function DialectRoute() {
  const t = useT();
  return (
    <DialectScreen
      back={
        <Link to="/luyen-tap-chung" className="quiet detail-back inline-flex min-h-11 min-w-11 items-center">
          <span aria-hidden="true">←</span> {t('back')}
        </Link>
      }
    />
  );
}
