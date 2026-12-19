import { Link } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-profile.css';

const { useT } = defineMessages(
  { title: 'Trợ giúp & góp ý', eyebrow: 'HỘ CHIẾU', back: 'Hồ sơ', guide: 'Hướng dẫn sử dụng', replay: 'Xem lại giới thiệu', feedback: 'Góp ý' },
  { title: 'Help & feedback', eyebrow: 'PASSPORT', back: 'Profile', guide: 'How to use Cu Tít', replay: 'Replay the introduction', feedback: 'Feedback' }
);

export default function HelpRoute() {
  const t = useT();
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')}
      back={<Link className="quiet detail-back inline-flex items-center gap-2" to="/ho-so"><CuIcon id="back" />{t('back')}</Link>}>
      <div className="card setting-list">
        <Link className="checkpref link-row" to="/huong-dan" state={{ fromHelp: true }}><CuIcon id="book" /><b>{t('guide')}</b></Link>
        <Link className="checkpref link-row" to="/" state={{ learnerTour: true }}><CuIcon id="repeat" /><b>{t('replay')}</b></Link>
        <Link className="checkpref link-row" to="/gop-y"><CuIcon id="chat" /><b>{t('feedback')}</b></Link>
      </div>
    </CuFrame>
  );
}
