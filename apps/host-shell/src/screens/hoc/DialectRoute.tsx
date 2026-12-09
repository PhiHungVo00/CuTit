import { Link } from 'react-router-dom';
import { DialectScreen } from '@vietlearning/mfe-speech-lab';

/** Route M6 (bọc mỏng để chunk lazy có tên ổn định "DialectRoute"). */
export default function DialectRoute() {
  return (
    <DialectScreen
      back={(label) => (
        <Link to="/luyen-tap" className="quiet detail-back">
          {label}
        </Link>
      )}
    />
  );
}
