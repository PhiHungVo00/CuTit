import { useNavigate } from 'react-router-dom';
import { CuFrame, CuMockCard } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';
import { useAppPageText } from '../../content/useAppPageText';

type Key = Parameters<ReturnType<typeof useAppPageText<'page-privacy'>>>[0];
const SECTIONS: { title: Key; items: Key[] }[] = [
  { title: 'lawTitle', items: ['law1', 'law2', 'law3', 'law4'] },
  { title: 'collectTitle', items: ['collect1', 'collectGoogle', 'collectEmail', 'collectPush', 'collect2', 'collect3', 'collect4', 'collect5', 'collect7', 'collect6', 'collect8'] },
  { title: 'aiTitle', items: ['ai1', 'aiGemini', 'aiGroq', 'aiOpenRouter', 'ai2', 'ai3', 'ai4'] },
  { title: 'liveTitle', items: ['live1', 'live2', 'live3'] },
  { title: 'rightsTitle', items: ['rights1', 'rights2', 'rights3', 'rights4', 'rights5'] },
  { title: 'sellTitle', items: ['sell1', 'sell2', 'sell3'] },
  { title: 'childTitle', items: ['child1'] },
  { title: 'deleteTitle', items: ['delete1', 'delete2', 'delete3'] },
  { title: 'contactTitle', items: ['contact1'] }
];

/** Chính sách quyền riêng tư /quyen-rieng-tu (Host, chunk lazy). Link tới từ M12 bằng URL. */
export default function PrivacyRoute() {
  const t = useAppPageText('page-privacy');
  const navigate = useNavigate();
  const back = (
    <button type="button" className="quiet detail-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>
      ← {t('back')}
    </button>
  );
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')} back={back}>
      <CuMockCard eyebrow={t('eyebrow')} title={t('heroTitle')} copy={t('heroCopy')} prop="card-book">
        <p className="lead">{t('intro')}</p>
        {SECTIONS.map((s) => (
          <details key={s.title} className="sample-expand" open>
            <summary>
              <h2 id={`pv-${s.title}`}>{t(s.title)}</h2>
            </summary>
            <ul className="wrap-anywhere" aria-labelledby={`pv-${s.title}`}>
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
