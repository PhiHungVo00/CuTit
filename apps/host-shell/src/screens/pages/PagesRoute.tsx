import { Link, useLocation } from 'react-router-dom';
import { LockedAccount } from '@vietlearning/mfe-learner';
import { CuFrame, CuIcon } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';
// Cấu hình phiên (lưu trên máy native, nghe sự kiện) kể cả khi mở thẳng trang
import '../../account/bootstrap';
import { useAppPageText } from '../../content/useAppPageText';
import StatusPage from './StatusPage';
import TermsPage from './TermsPage';
import { useT } from './pagesI18n';

/** Một chunk cho ba trang ít mở: mỗi import() riêng trong routes.tsx tốn khoảng 100 byte ở gói đầu. */
export default function PagesRoute() {
  const { pathname } = useLocation();
  if (pathname.startsWith('/dieu-khoan')) return <TermsPage />;
  if (pathname.startsWith('/tinh-trang')) return <StatusPage />;
  return <LockedAccountPage />;
}

function LockedAccountPage() {
  const t = useT();
  const page = useAppPageText('page-account-locked');
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={page('lockedTitle')}
      back={<Link className="quiet detail-back inline-flex items-center gap-2" to="/"><CuIcon id="back" />{t('back')}</Link>}>
      <LockedAccount />
    </CuFrame>
  );
}
