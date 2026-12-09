import { useEffect, useMemo, useRef, useState } from 'react';
import { PitchReferenceFlyweight, TONE_SETS, type ToneId } from '@vietlearning/content';
import { playText, prefetchPack } from '@vietlearning/exercises';
import { playSfx } from '@vietlearning/shared/audio';
import { useLearner } from '@vietlearning/state';
import { Link } from 'react-router-dom';
import { CuTit, Icon } from '@vietlearning/ui';
import { CuIcon } from '@vietlearning/ui/cu';
import { PracticeFrame } from '@vietlearning/ui/cu-practice';
import '@vietlearning/ui/cu-learn.css';
import '@vietlearning/ui/cu-practice.css';
import { useProgress } from '@vietlearning/state/progress';
import { useT } from './i18n';
import { gymStore, useGymByDay } from './gymStore';
import { START_MS, TONES, catchToneRound, minimalPairQuestion, nextTimeLimit, toneProgress } from './toneGymModel';

type Tab = 'pairs' | 'catch' | 'progress';

/** seed cố định qua ?seed= (e2e), không có thì theo thời gian */
function initialSeed(): number {
  const s = Number(new URLSearchParams(typeof location === 'undefined' ? '' : location.search).get('seed'));
  return Number.isFinite(s) && s > 0 ? s : Date.now() % 2147483646;
}

function useToneName() {
  const en = useLearner((s) => s.preferences.uiLanguage) === 'en';
  return (id: ToneId) => (en ? PitchReferenceFlyweight.get(id).nameEn : PitchReferenceFlyweight.get(id).name).toLowerCase();
}

function MinimalPairs({ seed }: { seed: number }) {
  const t = useT();
  const toneName = useToneName();
  const [i, setI] = useState(0);
  const q = useMemo(() => minimalPairQuestion(seed + i), [seed, i]);
  const [chosen, setChosen] = useState<ToneId | null>(null);

  useEffect(() => {
    void playText(q.word);
  }, [q]);

  const choose = (tone: ToneId) => {
    if (chosen) return;
    setChosen(tone);
    playSfx(tone === q.answer ? 'dung' : 'sai');
    gymStore.record(q.answer, tone === q.answer);
  };
  const set = TONE_SETS.find((s) => s.id === q.setId)!;
  return (
    <div className="flex flex-col gap-3">
      <h2 className="question">{t('pairsQ')}</h2>
      <div className="replies">
        <button type="button" className="quiet" onClick={() => void playText(q.word)}>
          <Icon name="loa" size={18} />
          {t('listen')}
        </button>
      </div>
      <div role="group" aria-label={t('options')} className="choices tone-options" lang="vi">
        {q.options.map((o) => (
          <button
            key={o.tone}
            type="button"
            disabled={chosen !== null}
            onClick={() => choose(o.tone)}
            className="choice"
            data-result={chosen && o.tone === q.answer ? 'right' : chosen === o.tone && o.tone !== q.answer ? 'wrong' : undefined}
          >
            {o.vi}
          </button>
        ))}
      </div>
      <p className="caption">{t('noAudio')}</p>
      {chosen && (
        <div role="status" className={['feedback', chosen === q.answer ? '' : 'wrong'].join(' ')}>
          <div className={`reaction ${chosen === q.answer ? 'praise' : 'coach'}`}>
            <CuTit mood={chosen === q.answer ? 'khen' : 'dong-vien'} size={57} />
            <div>
              <strong>{chosen === q.answer ? t('right') : t('wrong', { word: q.word })}</strong>
              {q.options.map((o) => (
                <span key={o.tone}>{t('meaning', { word: o.vi, tone: toneName(o.tone), en: set.forms[o.tone]!.en })}</span>
              ))}
            </div>
          </div>
          <button
            type="button"
            className="cta urgent"
            onClick={() => {
              setChosen(null);
              setI((x) => x + 1);
            }}
          >
            {t('nextQ')}
          </button>
        </div>
      )}
    </div>
  );
}

const ROUND = 10;

function CatchTone({ seed }: { seed: number }) {
  const t = useT();
  const toneName = useToneName();
  const [game, setGame] = useState(0);
  const round = useMemo(() => catchToneRound(seed + 1000 * game, ROUND), [seed, game]);
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [limit, setLimit] = useState(START_MS);
  const [left, setLeft] = useState(START_MS);
  const [answer, setAnswer] = useState<{ tone: ToneId | null; ok: boolean } | null>(null);
  const [correct, setCorrect] = useState(0);
  const deadline = useRef(0);
  const item = round[i];
  const done = started && i >= ROUND;

  // Đồng hồ đếm ngược của câu hiện tại
  useEffect(() => {
    if (!started || done || answer) return;
    void playText(item.word);
    deadline.current = performance.now() + limit;
    setLeft(limit);
    const id = window.setInterval(() => {
      const ms = deadline.current - performance.now();
      if (ms <= 0) {
        window.clearInterval(id);
        submit(null);
      } else setLeft(ms);
    }, 100);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [started, i, done, answer === null]);

  function submit(tone: ToneId | null) {
    if (answer || !item) return;
    const ok = tone === item.tone;
    setAnswer({ tone, ok });
    playSfx(ok ? 'dung' : 'sai');
    if (ok) setCorrect((c) => c + 1);
    gymStore.record(item.tone, ok);
    setLimit((l) => nextTimeLimit(l, ok));
  }

  if (!started || done) {
    return (
      <div className="flex flex-col gap-3">
        <p className="caption">{t('catchIntro')}</p>
        {done && (
          <p role="status" className="feedback">
            <strong>{t('catchDone', { c: correct, n: ROUND, s: (limit / 1000).toFixed(1) })}</strong>
          </p>
        )}
        <button
          type="button"
          className="cta urgent"
          onClick={() => {
            if (done) setGame((g) => g + 1);
            setI(0);
            setCorrect(0);
            setAnswer(null);
            setLimit(START_MS);
            setStarted(true);
          }}
        >
          {done ? t('again') : t('catchStart')}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="question">{t('catchQ', { i: i + 1, n: ROUND })}</h2>
      <div className="replies">
        <button type="button" className="quiet" onClick={() => void playText(item.word)}>
          <Icon name="loa" size={18} />
          {t('listen')}
        </button>
      </div>
      <div className="q-top">
        <div className="meter" role="progressbar" aria-label={t('timeLeft')} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.round(answer ? 0 : left)}>
          <i style={{ display: 'block', height: '100%', width: `${answer ? 0 : (left / limit) * 100}%` }} />
        </div>
      </div>
      <div role="group" aria-label={t('tonesGroup')} className="choices" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(104px,1fr))' }}>
        {TONES.map((tone) => (
          <button key={tone} type="button" disabled={answer !== null} onClick={() => submit(tone)} className="choice" data-result={answer && tone === item.tone ? 'right' : undefined}>
            {toneName(tone)}
          </button>
        ))}
      </div>
      {answer && (
        <div role="status" className={['feedback', answer.ok ? '' : 'wrong'].join(' ')}>
          <div className={`reaction ${answer.ok ? 'praise' : 'coach'}`}>
            <CuTit mood={answer.ok ? 'khen' : 'dong-vien'} size={57} />
            <div>
              <strong>{answer.tone === null ? t('timeout', { word: item.word, tone: toneName(item.tone) }) : t(answer.ok ? 'catchRight' : 'catchWrong', { word: item.word, tone: toneName(item.tone) })}</strong>
            </div>
          </div>
          <button
            type="button"
            className="cta urgent"
            onClick={() => {
              setAnswer(null);
              setI((x) => x + 1);
            }}
          >
            {t('nextQ')}
          </button>
        </div>
      )}
    </div>
  );
}

function ToneProgress() {
  const t = useT();
  const toneName = useToneName();
  const toneStats = useProgress((s) => s.toneStats);
  const byDay = useGymByDay();
  const rows = toneProgress(toneStats, byDay);
  const pct = (x: number | null) => (x === null ? t('none') : `${Math.round(x * 100)}%`);
  return (
    <div className="flex flex-col gap-3">
      <p className="caption">{t('progressLead')}</p>
      <ul aria-label={t('progressTable')} className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((r) => (
          <li key={r.tone} className="sample-row">
            <strong>{toneName(r.tone)}</strong>
            <div className="grid grid-cols-[5.5rem_1fr_auto] items-center gap-2 text-sm" style={{ color: 'var(--muted)' }}>
              <span>{t('speak')}</span>
              <span className="bar" aria-hidden="true">
                <span style={{ width: `${r.speakAvg ?? 0}%` }} />
              </span>
              <span>{r.speakAvg === null ? t('none') : `${r.speakAvg}/100`}</span>
              <span>{t('hear')}</span>
              <span className="bar" aria-hidden="true">
                <span style={{ width: `${(r.listenRate ?? 0) * 100}%` }} />
              </span>
              <span>{pct(r.listenRate)}</span>
            </div>
            <div className="flex h-6 items-end gap-1" role="img" aria-label={t('trend', { list: r.trend.map((x) => (x === null ? t('dayNone') : `${Math.round(x * 100)}%`)).join(', ') })}>
              {r.trend.map((x, k) => (
                <span key={k} className="tick" data-empty={x === null || undefined} style={{ height: x === null ? '15%' : `${Math.max(15, x * 100)}%` }} />
              ))}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Phòng tập thanh điệu (GĐ2): nghe phân biệt cặp tối thiểu (ma/má/mà…), “bắt thanh” tốc độ tăng dần,
 * biểu đồ tiến bộ từng thanh. Không cần micro; không có âm thanh vẫn làm được (chữ hiện sau khi chọn).
 */
export function ToneGymScreen() {
  const t = useT();
  const [tab, setTab] = useState<Tab>('pairs');
  const [seed] = useState(initialSeed);
  const dialect = useLearner((s) => s.preferences.dialect);
  useEffect(() => {
    void prefetchPack('tones', dialect);
  }, [dialect]);
  const tabs: Tab[] = ['pairs', 'catch', 'progress'];
  return (
    <PracticeFrame eyebrow={t('eyebrow')} title={t('title')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back">
        {t('back')}
      </Link>
      <section className="card tone-paper">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('kicker')}</p>
            <h2>{t(`tab.${tab}`)}</h2>
            <p className="caption">{t('lead')}</p>
          </div>
          <span className="prop mini-detail" aria-hidden="true">
            <CuIcon id="tone-staff-prop" viewBox="0 0 100 82" />
          </span>
        </header>
        <div role="tablist" aria-label={t('tabs')} className="replies">
          {tabs.map((x) => (
            <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className={tab === x ? 'cta' : 'quiet'}>
              {t(`tab.${x}`)}
            </button>
          ))}
        </div>
        <section role="tabpanel" aria-label={t(`tab.${tab}`)} style={{ marginTop: 12 }}>
          {tab === 'pairs' && <MinimalPairs seed={seed} />}
          {tab === 'catch' && <CatchTone seed={seed} />}
          {tab === 'progress' && <ToneProgress />}
        </section>
      </section>
    </PracticeFrame>
  );
}
