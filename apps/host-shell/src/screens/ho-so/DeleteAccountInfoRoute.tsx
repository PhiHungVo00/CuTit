import { Link } from 'react-router-dom';
import { CuFrame, CuMockCard } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';
import { useT } from './deleteAccountI18n';

type Key = Parameters<ReturnType<typeof useT>>[0];

const SECTIONS: { title: Key; items: Key[]; ordered?: boolean }[] = [
  { title: 'howTitle', items: ['how1', 'how2', 'how3'], ordered: true },
  { title: 'graceTitle', items: ['grace1', 'grace2', 'grace3'] },
  { title: 'nowTitle', items: ['now1'] },
  { title: 'deletedTitle', items: ['deleted1', 'deleted2', 'deleted3', 'deleted4'] },
  { title: 'keptTitle', items: ['kept1', 'kept2', 'kept3', 'kept4'] },
  { title: 'helpTitle', items: ['help1'] }
];

/**
 * Trang công khai /xoa-tai-khoan (Host, chunk lazy): hướng dẫn xóa tài khoản cho Google Play Data safety.
 * Chỉ chữ + link: KHÔNG gọi Gateway, KHÔNG tạo tài khoản khách khi chỉ mở trang này, KHÔNG có biểu mẫu xóa trên web.
 */
export default function DeleteAccountInfoRoute() {
  const t = useT();
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')} folio={{ prop: 'card-book', label: t('folio') }}>
      <CuMockCard
        eyebrow={t('eyebrow')}
        title={t('heroTitle')}
        copy={t('heroCopy')}
        prop="card-book"
        actions={
          <>
            <Link className="quiet" to="/quyen-rieng-tu">
              {t('privacy')}
            </Link>
            {/* TODO dự án 3 (Task 7): đổi sang /dang-nhap khi màn đăng nhập có route */}
            <Link className="quiet" to="/ho-so">
              {t('signIn')}
            </Link>
          </>
        }
      >
        <p className="sample-caution" role="note">
          {t('draft')}
        </p>
        <p className="lead">{t('intro')}</p>
        {SECTIONS.map((s) => {
          const List = s.ordered ? 'ol' : 'ul';
          return (
            <details key={s.title} className="sample-expand" open>
              <summary>
                <h2 id={`da-${s.title}`}>{t(s.title)}</h2>
              </summary>
              <List aria-labelledby={`da-${s.title}`}>
                {s.items.map((k) => (
                  <li key={k}>{t(k)}</li>
                ))}
              </List>
            </details>
          );
        })}
        <p className="updated">{t('updated')}</p>
      </CuMockCard>
    </CuFrame>
  );
}
