import { CuIcon, CuScreen } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-learn.css';
import { useMemo, useState, type ReactNode } from 'react';
import { DIALECT_DICTIONARY, foldVietnamese, type Dialect, type DialectEntry } from '@vietlearning/content';
import { getDeviceSpeech } from '@vietlearning/native';
import { speechRate, useLearner } from '@vietlearning/state';
import { meaningFor, useT } from '../i18n';

const REGIONS: Dialect[] = ['north', 'central', 'south'];

/**
 * Màn hình M6: đối chiếu từ vựng Bắc / Trung / Nam (A7), nghe từng từ, lưu vào thẻ ôn tập (A4).
 * Lưu ý trung thực: giọng đọc của máy là MỘT giọng chung; giọng theo từng miền cần TTS phía máy chủ.
 */
export function DialectScreen({ back }: { /** nút quay lại do host dựng (MFE không phụ thuộc router) */ back?: (label: string) => ReactNode } = {}) {
  const t = useT();
  const lang = useLearner((s) => s.preferences.uiLanguage);
  const myDialect = useLearner((s) => s.preferences.dialect);
  const srs = useLearner((s) => s.srs);
  const addCard = useLearner((s) => s.addCard);
  const [query, setQuery] = useState('');
  const [onlyDifferent, setOnlyDifferent] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);

  const entries = useMemo(() => {
    const q = foldVietnamese(query.trim());
    return DIALECT_DICTIONARY.filter(
      (e) =>
        (!onlyDifferent || new Set([e.north, e.central, e.south]).size === 3) &&
        (!q || foldVietnamese(`${e.north} ${e.central} ${e.south} ${e.meaning}`).includes(q))
    );
  }, [query, onlyDifferent]);

  const speak = (key: string, word: string) => {
    setSpeaking(key);
    getDeviceSpeech()
      .speak(word, { rate: speechRate(0.85) })
      .catch(() => undefined)
      .finally(() => setSpeaking((k) => (k === key ? null : k)));
  };

  const save = (e: DialectEntry) =>
    addCard({
      itemRef: `dialect:${e.id}`,
      front: e[myDialect],
      back: `${t('region.north')}: ${e.north} · ${t('region.central')}: ${e.central} · ${t('region.south')}: ${e.south} — ${meaningFor(e.meaning, lang)}`,
      source: 'dialect'
    });

  return (
    <CuScreen
      eyebrow={t('dialectEyebrow')}
      title={t('dialectTitle')}
      zone="trail"
      back={back?.(t('backPractice'))}
    >
      <header className="inset-head story" style={{ margin: 0 }}>
        <div>
          <p className="eyebrow">{t('dialectInset')}</p>
          <p className="caption">{t('dialectIntro')}</p>
          <p className="caption">{t('oneVoice')}</p>
        </div>
        <span className="prop mini-detail" aria-hidden="true">
          <CuIcon id="market-prop" viewBox="0 0 100 82" />
        </span>
      </header>

      <label>
        <span className="sr-only">{t('search')}</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchPlaceholder')} className="field" />
      </label>
      <label className="checkpref">
        <input type="checkbox" checked={onlyDifferent} onChange={(e) => setOnlyDifferent(e.target.checked)} />
        <span>{t('onlyDifferent')}</span>
      </label>

      <p className="caption" aria-live="polite">
        {t('count', { n: entries.length })}
      </p>
      {entries.length === 0 && (
        <p role="status" className="feedback">
          {t('noResults')}
        </p>
      )}
      <ul className="ex" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {entries.map((e) => {
          const saved = Boolean(srs[`dialect:${e.id}`]);
          return (
            <li key={e.id} className="card ex">
              <p className="eyebrow">
                {meaningFor(e.meaning, lang)}
                {!e.reviewed && <> · {t('unreviewed')}</>}
              </p>
              <div className="chips c3">
                {REGIONS.map((r) => {
                  const key = `${e.id}:${r}`;
                  return (
                    <button
                      key={r}
                      type="button"
                      className="quiet region"
                      onClick={() => speak(key, e[r])}
                      aria-label={t('listenTo', { word: e[r], region: t(`region.${r}`) })}
                      aria-pressed={r === myDialect}
                      data-speaking={speaking === key ? '' : undefined}
                    >
                      <small>{t(`region.${r}`)}</small>
                      <b lang="vi">{e[r]}</b>
                    </button>
                  );
                })}
              </div>
              <button type="button" className="quiet" onClick={() => save(e)} disabled={saved} style={{ justifySelf: 'start' }}>
                {saved ? t('saved') : t('save')}
              </button>
            </li>
          );
        })}
      </ul>
    </CuScreen>
  );
}
