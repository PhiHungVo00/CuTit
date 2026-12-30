import { useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { contentRevision, foldVietnamese, getCultureCards, searchCulture, type CultureCard } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { scrollWithMotionPreference } from '@vietlearning/ui';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import { learnerStore, useLearner, type UiLanguage } from '@vietlearning/state';
import { t as tK, useT } from '../../i18n';

const ALL = '*';
const subscribe = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);
const cardText = (c: CultureCard, lang: UiLanguage) =>
  lang === 'en' ? { title: c.titleEn, content: c.contentEn, category: c.categoryEn } : { title: c.title, content: c.content, category: c.category };

type AskState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'done'; answer: string; sources: string[]; offline: boolean; mock: boolean }
  | { status: 'error'; message: string };

/** Hỏi qua Gateway; mất mạng thì trả lời offline từ thẻ có sẵn (cùng hàm truy hồi với Gateway). */
async function ask(question: string, lang: UiLanguage): Promise<AskState> {
  const [{ request, GatewayRequestError, describeGatewayError }, { CultureAskResponseSchema }] = await Promise.all([
    import('@vietlearning/api-client'),
    import('@vietlearning/contracts/api/endpoints')
  ]);
  try {
    const r = await request('/v1/culture/ask', { body: { question, language: lang }, schema: CultureAskResponseSchema });
    return { status: 'done', answer: r.answer, sources: r.sources, offline: false, mock: r.mock };
  } catch (err) {
    if (err instanceof GatewayRequestError && (err.kind === 'offline' || err.kind === 'timeout')) {
      const cards = searchCulture(question, 2, getCultureCards());
      return {
        status: 'done',
        answer: cards.length
          ? cards
              .map((c) => cardText(c, lang))
              .map((c) => `${c.title}: ${c.content}`)
              .join('\n\n')
          : tK('noOfflineMatch'),
        sources: cards.map((c) => c.id),
        offline: true,
        mock: false
      };
    }
    return { status: 'error', message: describeGatewayError(err, lang) };
  }
}

/** Màn hình M10: Cẩm nang văn hóa (20 thẻ phong tục, kiêng kỵ) + hỏi đáp dựa trên thẻ. */
export function CultureGuideScreen({ back }: { /** Nút quay lại do Host cấp */ back?: ReactNode } = {}) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState(ALL);
  const [question, setQuestion] = useState('');
  const [askState, setAskState] = useState<AskState>({ status: 'idle' });
  const [highlight, setHighlight] = useState<string | null>(null);
  const cardRefs = useRef(new Map<string, HTMLElement>());
  const revision = useSyncExternalStore(subscribe, contentRevision);
  const allCards = useMemo(() => getCultureCards(), [revision]);
  const categories = useMemo(() => new Map(allCards.map((c) => [c.category, c.categoryEn])), [allCards]);
  const activeCategory = categories.has(category) ? category : ALL;

  const cards = useMemo(() => {
    const q = foldVietnamese(query.trim());
    return allCards.filter(
      (c) =>
        (activeCategory === ALL || c.category === activeCategory) &&
        (!q || foldVietnamese(`${c.title} ${c.content} ${c.category} ${c.titleEn} ${c.contentEn} ${c.categoryEn}`).includes(q))
    );
  }, [allCards, query, activeCategory]);

  const onAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (question.trim().length < 3) return;
    setAskState({ status: 'loading' });
    setAskState(await ask(question.trim(), learnerStore.getState().preferences.uiLanguage));
  };

  const jumpTo = (id: string) => {
    setQuery('');
    setCategory(ALL);
    setHighlight(id);
    requestAnimationFrame(() => scrollWithMotionPreference(cardRefs.current.get(id), 'center'));
  };

  const titleOf = (id: string) => {
    const c = allCards.find((x) => x.id === id);
    return c ? cardText(c, lang).title : id;
  };

  return (
    <CuFrame
      zone="trail"
      eyebrow={t('cultureEyebrow')}
      title={t('cultureTitle')}
      back={back}
    >
      <section role="region" aria-labelledby="ct-ask" className="card route-mock">
        <header className="mock-hero">
          <div>
            <p className="eyebrow">{t('cultureKicker')}</p>
            <h2 id="ct-ask">{t('askTitle')}</h2>
            <p>{t('cultureIntro')}</p>
          </div>
          <div className="mock-art" aria-hidden="true">
            <img className="cast" src={CU_CAST.elder} alt="" width={105} height={105} />
            <CuProp id="village" />
          </div>
        </header>
        <form onSubmit={onAsk} className="mock-body">
          <label htmlFor="ct-question" className="sr-only">
            {t('askLabel')}
          </label>
          <textarea
            id="ct-question"
            rows={2}
            maxLength={300}
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={t('askPlaceholder')}
            className="search"
          />
          <div className="mock-actions" style={{ paddingInline: 0 }}>
            <button type="submit" className="cta" aria-busy={askState.status === 'loading'} disabled={askState.status === 'loading' || question.trim().length < 3}>
              {askState.status === 'loading' ? t('searching') : t('ask')} <span aria-hidden="true">→</span>
            </button>
            <button type="button" className="quiet" onClick={() => jumpTo(allCards[Math.floor(Math.random() * allCards.length)].id)}>
              {t('drawCard')}
            </button>
          </div>
        </form>
        {askState.status === 'done' && (
          <div role="status" className="mock-body" style={{ paddingBottom: 14 }}>
            <div className="quote" style={{ marginTop: 0 }}>
              {askState.offline && <span className="caption">{t('offlineAnswer')}</span>}
              {askState.mock && <span className="caption">{t('sampleAnswer')}</span>}
              <p className="answer">{askState.answer}</p>
            </div>
            {askState.sources.length > 0 && (
              <div className="replies" style={{ marginTop: 10, alignItems: 'center' }}>
                <span className="caption">{t('sources')}</span>
                {askState.sources.map((id) => (
                  <button key={id} type="button" onClick={() => jumpTo(id)} className="quiet">
                    {titleOf(id)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {askState.status === 'error' && (
          <div className="mock-body" style={{ paddingBottom: 14 }}>
            <p role="alert" className="oops" style={{ marginTop: 0 }}>
              {askState.message}
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="ct-cards" style={{ marginTop: 16 }}>
        <h2 id="ct-cards" className="sr-only">
          {t('cardList')}
        </h2>
        <label style={{ display: 'block' }}>
          <span className="sr-only">{t('searchCards')}</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchCardsPlaceholder')} className="search" />
        </label>
        <div className="scroller" role="group" aria-label={t('filter')}>
          {[[ALL, t('all'), t('all')] as const, ...Array.from(categories, ([vi, en]) => [vi, vi, en] as const)].map(([id, vi, en]) => (
            <button key={id} type="button" className="quiet" aria-pressed={activeCategory === id} onClick={() => setCategory(id)}>
              {lang === 'en' ? en : vi}
            </button>
          ))}
        </div>

        <p className="caption" style={{ margin: '6px 0 10px' }} aria-live="polite">
          {t('cardCount', { n: cards.length })}
        </p>
        {cards.length === 0 && (
          <div className="stack" style={{ justifyItems: 'center', padding: '18px 0', textAlign: 'center' }}>
            <img className="cast" src={CU_CAST.think} alt={t('cutitAlt')} width={96} height={96} />
            <p>{t('noCards')}</p>
          </div>
        )}
        <ul style={{ margin: 0, padding: 0, listStyle: 'none' }}>
          {cards.map((c: CultureCard) => (
            <li
              key={c.id}
              ref={(el) => {
                if (el) cardRefs.current.set(c.id, el);
                else cardRefs.current.delete(c.id);
              }}
              className={highlight === c.id ? 'culture-card hit' : 'culture-card'}
            >
              <header>
                <h3>{cardText(c, lang).title}</h3>
                <span className="pill">{cardText(c, lang).category}</span>
              </header>
              <p lang={lang}>{cardText(c, lang).content}</p>
              {c.id === 'c18' && (
                <Link to="/xung-ho" className="quiet" style={{ display: 'inline-flex', alignItems: 'center', textDecoration: 'none' }}>
                  {t('openHonorificMatrix')}
                </Link>
              )}
              {!c.reviewed && <span className="caption" style={{ fontStyle: 'italic', display: 'block', marginTop: 6 }}>{t('draft')}</span>}
            </li>
          ))}
        </ul>
      </section>
    </CuFrame>
  );
}
