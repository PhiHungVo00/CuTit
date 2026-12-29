import { Link } from 'react-router-dom';
import { CuFrame, CuMockCard } from '@vietlearning/ui/cu';
import { useAppPageText } from '../../content/useAppPageText';

type Key = Parameters<ReturnType<typeof useAppPageText<'page-terms'>>>[0];
const SECTIONS: { title: Key; items: Key[] }[] = [
  { title: 'aboutTitle', items: ['about1', 'about2'] },
  { title: 'aiTitle', items: ['ai1'] },
  { title: 'conductTitle', items: ['conduct1', 'conduct2'] },
  { title: 'lockTitle', items: ['lock1', 'lock2'] },
  { title: 'dataTitle', items: ['data1', 'data2'] },
  { title: 'contactTitle', items: ['contact1'] }
];

/** Trang công khai /dieu-khoan: chỉ chữ và liên kết, không gọi Gateway. */
export default function TermsPage() {
  const t = useAppPageText('page-terms');
  return (
    <CuFrame zone="passport" eyebrow={t('termsEyebrow')} title={t('termsTitle')}>
      <CuMockCard eyebrow={t('termsEyebrow')} title={t('termsTitle')} copy={t('termsHero')} prop="card-book"
        actions={<Link className="quiet grid place-items-center text-center" to="/quyen-rieng-tu">{t('privacy')}</Link>}>
        {SECTIONS.map((s) => (
          <details key={s.title} className="sample-expand" open>
            <summary>
              <h2 id={`dk-${s.title}`}>{t(s.title)}</h2>
            </summary>
            <ul aria-labelledby={`dk-${s.title}`}>
              {s.items.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ul>
          </details>
        ))}
        <p className="updated">{t('updated')}</p>
      </CuMockCard>
    </CuFrame>
  );
}
