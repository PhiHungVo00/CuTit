import { Link } from 'react-router-dom';
import { defineMessages } from '@vietlearning/state';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-settings.css';

const { useT } = defineMessages(
  { title: 'Trợ giúp & góp ý', eyebrow: 'HỘ CHIẾU', back: 'Hồ sơ', guide: 'Hướng dẫn sử dụng', replay: 'Xem lại giới thiệu', feedback: 'Góp ý', status: 'Tình trạng dịch vụ', terms: 'Điều khoản sử dụng' },
  { title: 'Help & feedback', eyebrow: 'PASSPORT', back: 'Profile', guide: 'How to use Cu Tít', replay: 'Replay the introduction', feedback: 'Feedback', status: 'Service status', terms: 'Terms of use' }
);

export default function HelpRoute() {
  const t = useT();
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')}
      back={<Link className="quiet detail-back inline-flex items-center gap-2" to="/ho-so"><CuIcon id="back" />{t('back')}</Link>}>
      <div className="card setting-list">
        <Link to="/huong-dan" state={{ fromHelp: true }}><CuIcon id="book" /><span><b>{t('guide')}</b></span><CuIcon id="back" className="go rotate-180" /></Link>
        <Link to="/" state={{ learnerTour: true }}><CuIcon id="repeat" /><span><b>{t('replay')}</b></span><CuIcon id="back" className="go rotate-180" /></Link>
        <Link to="/gop-y"><CuIcon id="chat" /><span><b>{t('feedback')}</b></span><CuIcon id="back" className="go rotate-180" /></Link>
        <Link to="/tinh-trang"><CuIcon id="repeat" /><span><b>{t('status')}</b></span><CuIcon id="back" className="go rotate-180" /></Link>
        <Link to="/dieu-khoan"><CuIcon id="book" /><span><b>{t('terms')}</b></span><CuIcon id="back" className="go rotate-180" /></Link>
      </div>
    </CuFrame>
  );
}
