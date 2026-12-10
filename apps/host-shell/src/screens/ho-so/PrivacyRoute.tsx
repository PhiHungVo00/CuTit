import { useNavigate } from 'react-router-dom';
import { CuFrame } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-settings.css';
import { useT } from './privacyI18n';

type Key = Parameters<ReturnType<typeof useT>>[0];

const SECTIONS: { title: Key; items: Key[] }[] = [
  { title: 'lawTitle', items: ['law1', 'law2', 'law3', 'law4'] },
  { title: 'collectTitle', items: ['collect1', 'collect2', 'collect3', 'collect4', 'collect5', 'collect7', 'collect6'] },
  { title: 'aiTitle', items: ['ai1', 'aiGemini', 'aiGroq', 'aiOpenRouter', 'ai2', 'ai3', 'ai4'] },
  { title: 'rightsTitle', items: ['rights1', 'rights2', 'rights3', 'rights4', 'rights5'] },
  { title: 'sellTitle', items: ['sell1', 'sell2', 'sell3'] },
  { title: 'childTitle', items: ['child1'] },
  { title: 'deleteTitle', items: ['delete1', 'delete2', 'delete3'] },
  { title: 'contactTitle', items: ['contact1'] }
];

/** Chính sách quyền riêng tư /quyen-rieng-tu (Host, chunk lazy). Link tới từ M12 bằng URL. */
export default function PrivacyRoute() {
  const t = useT();
  const navigate = useNavigate();
  const back = (
    <button type="button" className="quiet detail-back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}>
      ← {t('back')}
    </button>
  );
  return (
    <CuFrame zone="passport" eyebrow={t('eyebrow')} title={t('title')} folio={{ prop: 'card-book', label: t('folio') }} back={back}>
      <article className="card doc-paper">
        <p className="doc-note" role="note">
          {t('draft')}
        </p>
        <p className="lead">{t('intro')}</p>
        {SECTIONS.map((s) => (
          <section key={s.title} aria-labelledby={`pv-${s.title}`}>
            <h2 id={`pv-${s.title}`} className="doc-h">
              {t(s.title)}
            </h2>
            <ul>
              {s.items.map((k) => (
                <li key={k}>{t(k)}</li>
              ))}
            </ul>
          </section>
        ))}
        <p className="updated">{t('updated')}</p>
      </article>
    </CuFrame>
  );
}
