import type { ReactNode } from 'react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { contentRevision, getDialectEntries, foldVietnamese, getCourse, type Dialect, type DialectEntry } from '@vietlearning/content';
import { EventBus } from '@vietlearning/shared';
import { useLearner } from '@vietlearning/state';
import { CuPage, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-lookup.css';
import { meaningFor, useT } from '../i18n';

const REGIONS: Dialect[] = ['north', 'central', 'south'];
const DialectCard = lazy(() => import('./DialectCard'));
const subscribe = (notify: () => void) => EventBus.getInstance().subscribe('content:updated', notify);

/**
 * Màn hình M6: đối chiếu từ vựng Bắc / Trung / Nam (A7), nghe từng từ, lưu vào thẻ ôn tập (A4).
 * Giao diện theo prototype (đầu mục + nút chọn miền + thẻ ví dụ). `back` do host truyền (nút quay lại).
 * Các nút nghe có nhãn miền chỉ phát mẫu dựng sẵn đúng miền; nếu thiếu báo chưa sẵn sàng.
 */
export function DialectScreen({ back }: { back?: ReactNode } = {}) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const myDialect = useLearner((s) => s.preferences.dialect);
  const srs = useLearner((s) => s.srs);
  const addCard = useLearner((s) => s.addCard);
  const [query, setQuery] = useState('');
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [audioFailed, setAudioFailed] = useState<string | null>(null);
  const audioTurn = useRef<AbortController>();
  useEffect(() => () => audioTurn.current?.abort(), []);
  const [region, setRegion] = useState<Dialect>(myDialect);
  const [compareOpen, setCompareOpen] = useState(false);
  const [chapterId, setChapterId] = useState('');
  const chapters = getCourse().units.filter((unit) => unit.dialectNotes?.length);
  const chapter = chapters.find((unit) => unit.id === chapterId) ?? chapters[0];

  const revision = useSyncExternalStore(subscribe, contentRevision, contentRevision);
  const dictionary = useMemo(() => getDialectEntries(), [revision]);
  const featured = dictionary.find((e) => e.id === 'd3') ?? dictionary[0];

  const entries = useMemo(() => {
    const q = foldVietnamese(query.trim());
    return dictionary.filter(
      (e) =>
        (!onlyDifferent || new Set([e.north, e.central, e.south]).size === 3) &&
        (!q || foldVietnamese(`${e.north} ${e.central} ${e.south} ${e.meaning}`).includes(q))
    );
  }, [dictionary, query, onlyDifferent]);

  const speak = async (key: string, word: string, dialect: Dialect) => {
    audioTurn.current?.abort();
    const turn = new AbortController();
    audioTurn.current = turn;
    setSpeaking(key);
    setAudioFailed(null);
    let played = false;
    try {
      const { playText } = await import('@vietlearning/exercises');
      if (turn.signal.aborted) return;
      played = await playText(word, dialect, { exact: true, signal: turn.signal });
    } catch { /* Show an honest unavailable state below. */ }
    if (!turn.signal.aborted) {
      setSpeaking(null);
      if (!played) setAudioFailed(key);
    }
  };

  const save = (e: DialectEntry) =>
    addCard({
      itemRef: `dialect:${e.id}`,
      front: e[myDialect],
      back: `${t('region.north')}: ${e.north} · ${t('region.central')}: ${e.central} · ${t('region.south')}: ${e.south} — ${meaningFor(e.meaning, lang)}`,
      source: 'dialect'
    });

  return (
    <CuPage zone="trail" eyebrow={t('dialectPageEyebrow')} title={t('dialectPageTitle')} back={back}>
      <section className="card dialect-paper">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('dialectEyebrow')}</p>
            <h2>{t('dialectHero')}</h2>
            <p className="caption">{t('dialectIntro')}</p>
          </div>
          <CuProp id="market" className="mini-detail" />
        </header>

        <div className="region-tabs" role="group" aria-label={t('pickRegion')}>
          {REGIONS.map((r) => (
            <button key={r} type="button" className="quiet" aria-pressed={r === region} onClick={() => setRegion(r)}>
              {t(`region.${r}`)}
            </button>
          ))}
        </div>

        {featured && (
          <div className="feedback regional-example" aria-live="polite">
            <p className="eyebrow">{t('exampleTag', { region: t(`region.${region}`).toUpperCase() })}</p>
            <strong lang="vi">{featured[region]}</strong>
            {t('exampleLine', { region: t(`region.${region}`) })}
          </div>
        )}

        {chapter && <details className="my-4" onToggle={(e) => setCompareOpen(e.currentTarget.open)}>
          <summary className="min-h-11 cursor-pointer content-center font-bold">{t('dialectCard')}</summary>
          {compareOpen && <>
            <div className="flex flex-wrap items-center gap-2 py-2">
              <label htmlFor="ct-dialect-chapter">{t('dialectChapter')}</label>
              <select id="ct-dialect-chapter" className="min-h-11 min-w-0 max-w-full" value={chapter.id} onChange={(e) => setChapterId(e.target.value)}>
                {chapters.map((unit) => <option key={unit.id} value={unit.id}>{lang === 'en' ? unit.titleEn : unit.title}</option>)}
              </select>
            </div>
            <Suspense fallback={<div aria-busy="true" className="h-24" />}>
              <DialectCard ids={chapter.dialectNotes!} dictionary={dictionary} onPlay={speak} />
            </Suspense>
            {audioFailed?.startsWith('compare:') && <p role="status" className="lookup-note">{t('regionalAudioUnavailable')}</p>}
          </>}
        </details>}

        <h3 className="more-words">{t('moreWords')}</h3>
        <div className="lookup-tools">
          <label>
            <span className="sr-only">{t('search')}</span>
            <input type="search" className="lookup-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchPlaceholder')} />
          </label>
          <label className="lookup-check">
            <input type="checkbox" checked={onlyDifferent} onChange={(e) => setOnlyDifferent(e.target.checked)} />
            {t('onlyDifferent')}
          </label>
        </div>

        <p className="caption" aria-live="polite">
          {t('count', { n: entries.length })}
        </p>
        {entries.length === 0 && (
          <p role="status" className="lookup-note">
            {t('noResults')}
          </p>
        )}
        <ul className="lookup-list">
          {entries.map((e) => {
            const saved = Boolean(srs[`dialect:${e.id}`]);
            return (
              <li key={e.id} className="lookup-item">
                <div>
                  <p className="eyebrow">
                    {meaningFor(e.meaning, lang)}
                    {!e.reviewed && ` · ${t('unreviewed')}`}
                  </p>
                  <strong lang="vi">{e[region]}</strong>
                </div>
                <div className="others">
                  {REGIONS.map((r) => {
                    const key = `${e.id}:${r}`;
                    return (
                      <button
                        key={r}
                        type="button"
                        className="quiet"
                        aria-pressed={r === region}
                        onClick={() => void speak(key, e[r], r)}
                        style={speaking === key ? { outline: '2px solid var(--green)' } : undefined}
                      >
                        {t(`region.${r}`)} <span aria-hidden="true">·</span> <span lang="vi">{e[r]}</span>
                        <span className="sr-only">{t('listenTo')}</span>
                      </button>
                    );
                  })}
                  <button type="button" className="quiet" onClick={() => save(e)} disabled={saved}>
                    {saved ? t('saved') : t('save')}
                  </button>
                </div>
                {audioFailed?.startsWith(`${e.id}:`) && <p role="status" className="lookup-note">{t('regionalAudioUnavailable')}</p>}
              </li>
            );
          })}
        </ul>
        <p className="caption" style={{ marginTop: 12 }}>
          {t('oneVoice')}
        </p>
      </section>
    </CuPage>
  );
}
