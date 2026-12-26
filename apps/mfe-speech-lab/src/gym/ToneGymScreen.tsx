import { useEffect, useMemo, useRef, useState } from 'react';
import { PitchReferenceFlyweight, type ToneId } from '@vietlearning/content';
import { playText, prefetchPack } from '@vietlearning/exercises';
import { playSfx } from '@vietlearning/shared/audio';
import { useLearner } from '@vietlearning/state';
import { Link } from 'react-router-dom';
import { Icon } from '@vietlearning/ui';
import { CU_CAST, CuFrame, CuProp } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-start.css';
import { useProgress } from '@vietlearning/state/progress';
import { useT } from './i18n';
import { gymStore, useGymByDay } from './gymStore';
import { START_MS, TONES, catchToneRound, minimalPairQuestion, nextTimeLimit, toneProgress } from './toneGymModel';

type Tab = 'pairs' | 'catch' | 'progress';
const btn = 'quiet gym-opt';
const CAST_OK = { true: CU_CAST.happy, false: CU_CAST.coach } as const;
const MOOD = { true: 'khen', false: 'dong-vien' } as const;
/** Nút nhỏ "Nghe" / hành động phụ (theo prototype: `quiet`) */
function Ghost(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="quiet" {...props} />;
}
function Go(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className="cta" {...props} />;
}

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
    if (q) void playText(q.word);
  }, [q]);

  if (!q) return <p className="caption">{t('noToneSets')}</p>;

  const choose = (tone: ToneId) => {
    if (chosen) return;
    setChosen(tone);
    playSfx(tone === q.answer ? 'dung' : 'sai');
    gymStore.record(q.answer, tone === q.answer);
  };
  return (
    <div className="stack">
      <div className="gym-ask">
        <p className="gym-q">{t('pairsQ')}</p>
        <Ghost onClick={() => void playText(q.word)}>
          <Icon name="loa" size={18} />
          {t('listen')}
        </Ghost>
      </div>
      <div role="group" aria-label={t('options')} className="gym-grid three" lang="vi">
        {q.options.map((o) => (
          <button
            key={o.tone}
            type="button"
            disabled={chosen !== null}
            onClick={() => choose(o.tone)}
            className={[btn, 'big', chosen && o.tone === q.answer ? 'right' : '', chosen === o.tone && o.tone !== q.answer ? 'wrong' : ''].join(' ')}
          >
            {o.vi}
          </button>
        ))}
      </div>
      <p className="caption">{t('noAudio')}</p>
      {chosen && (
        <div role="status" className="feedback stack">
          <div className="gym-say">
            <img className="cast" data-mood={MOOD[String(chosen === q.answer) as 'true']} src={CAST_OK[String(chosen === q.answer) as 'true']} alt="" width={48} height={56} />
            <strong>{chosen === q.answer ? t('right') : t('wrong', { word: q.word })}</strong>
          </div>
          <ul className="gym-list">
            {q.options.map((o) => (
              <li key={o.tone}>{t('meaning', { word: o.vi, tone: toneName(o.tone), en: o.en })}</li>
            ))}
          </ul>
          <Go
            onClick={() => {
              setChosen(null);
              setI((x) => x + 1);
            }}
          >
            {t('nextQ')}
          </Go>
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
    if (!started || done || answer || !item) return;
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

  if (!round.length) return <p className="caption">{t('noToneSets')}</p>;

  if (!started || done) {
    return (
      <div className="stack">
        <p className="caption lead">{t('catchIntro')}</p>
        {done && (
          <p role="status" className="msg">
            {t('catchDone', { c: correct, n: ROUND, s: (limit / 1000).toFixed(1) })}
          </p>
        )}
        <Go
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
        </Go>
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="gym-ask">
        <p className="gym-q">{t('catchQ', { i: i + 1, n: ROUND })}</p>
        <Ghost onClick={() => void playText(item.word)}>
          <Icon name="loa" size={18} />
          {t('listen')}
        </Ghost>
      </div>
      <div className="meter" role="progressbar" aria-label={t('timeLeft')} aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.round(answer ? 0 : left)}>
        <i style={{ width: `${answer ? 0 : (left / limit) * 100}%` }} />
      </div>
      <div role="group" aria-label={t('tonesGroup')} className="gym-grid">
        {TONES.map((tone) => (
          <button key={tone} type="button" disabled={answer !== null} onClick={() => submit(tone)} className={[btn, answer && tone === item.tone ? 'right' : ''].join(' ')}>
            {toneName(tone)}
          </button>
        ))}
      </div>
      {answer && (
        <div role="status" className="feedback stack">
          <div className="gym-say">
            <img className="cast" data-mood={MOOD[String(answer.ok) as 'true']} src={CAST_OK[String(answer.ok) as 'true']} alt="" width={48} height={56} />
            <strong>
              {answer.tone === null ? t('timeout', { word: item.word, tone: toneName(item.tone) }) : t(answer.ok ? 'catchRight' : 'catchWrong', { word: item.word, tone: toneName(item.tone) })}
            </strong>
          </div>
          <Go
            onClick={() => {
              setAnswer(null);
              setI((x) => x + 1);
            }}
          >
            {t('nextQ')}
          </Go>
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
    <div className="stack">
      <p className="caption lead">{t('progressLead')}</p>
      <ul aria-label={t('progressTable')} className="gym-list stack">
        {rows.map((r) => (
          <li key={r.tone} className="chip gym-tone">
            <b>{toneName(r.tone)}</b>
            <div className="gym-rows">
              <span>{t('speak')}</span>
              <span className="meter" aria-hidden="true">
                <i style={{ width: `${r.speakAvg ?? 0}%` }} />
              </span>
              <span>{r.speakAvg === null ? t('none') : `${r.speakAvg}/100`}</span>
              <span>{t('hear')}</span>
              <span className="meter" aria-hidden="true">
                <i style={{ width: `${(r.listenRate ?? 0) * 100}%` }} />
              </span>
              <span>{pct(r.listenRate)}</span>
            </div>
            <div className="gym-trend" role="img" aria-label={t('trend', { list: r.trend.map((x) => (x === null ? t('dayNone') : `${Math.round(x * 100)}%`)).join(', ') })}>
              {r.trend.map((x, k) => (
                <span key={k} className={x === null ? 'off' : 'on'} style={{ height: x === null ? '15%' : `${Math.max(15, x * 100)}%` }} />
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
    <CuFrame zone="practice" eyebrow={t('room')} title={t('title')}>
      <Link to="/luyen-tap-chung" className="quiet detail-back">
        {t('back')}
      </Link>
      <section className="card stack">
        <header className="inset-head">
          <div>
            <p className="eyebrow">{t('tabs')}</p>
            <p className="caption lead">{t('lead')}</p>
          </div>
          <CuProp id="tone-staff" className="mini-detail" />
        </header>
        <div role="tablist" aria-label={t('tabs')} className="gym-tabs">
          {tabs.map((x) => (
            <button key={x} type="button" role="tab" aria-selected={tab === x} onClick={() => setTab(x)} className="quiet">
              {t(`tab.${x}`)}
            </button>
          ))}
        </div>
        <div role="tabpanel" aria-label={t(`tab.${tab}`)} className="gym-panel">
          {tab === 'pairs' && <MinimalPairs seed={seed} />}
          {tab === 'catch' && <CatchTone seed={seed} />}
          {tab === 'progress' && <ToneProgress />}
        </div>
      </section>
    </CuFrame>
  );
}
