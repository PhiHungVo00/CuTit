import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { isIntroUnit, type Unit } from '@vietlearning/content';
import { CuIcon } from '@vietlearning/ui/cu';
import { useLearner, useUiLanguage } from '@vietlearning/state';
import { learnedDays, useProgress, weekCalendar } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { MotivationPanel } from '../motivation/Motivation';
import { unitProgress } from '../path/pathModel';
import { GoalPanel } from './GoalPanel';
import { PathDialog } from './PathDialog';

export default function PathInfo({ chapter, chapters, currentId, hash, onBackFromHash, onSelect, onClose }: {
  chapter: Unit; chapters?: readonly Unit[]; currentId: string; hash: string;
  onBackFromHash: () => void; onSelect: (id: string) => void; onClose: () => void;
}) {
  const t = useT();
  const onboarded = useLearner((s) => s.profile.onboarded);
  const [section, setSection] = useState<'more' | 'badgesShortcut'>('more');
  const view = chapters ? 'chapters' : hash ? 'badgesShortcut' : section;
  const arrow = <CuIcon id="back" viewBox="0 0 24 24" className="ct-path-arrow" />;
  useEffect(() => {
    if (!hash) return;
    const target = document.getElementById(hash.slice(1)) ?? document.getElementById('ct-goal');
    target?.scrollIntoView?.();
  }, [hash]);
  return (
    <PathDialog title={t(view)} dismissLabel={t('closeInfo')} onClose={onClose}>
      {(close) => chapters ? <ChapterList units={chapters} viewedId={chapter.id} currentId={currentId} onSelect={(id) => { onSelect(id); close(); }} />
        : view === 'more' ? <>
          <ul className="m-0 list-none p-0">
            <li><Link to="/tien-do" className="ct-sheet-row" onClick={close}><CuIcon id="train-flag" /><span>{t('progressShortcut')}</span>{arrow}</Link></li>
            {!onboarded && <li><Link to="/bat-dau" className="ct-sheet-row" onClick={close}><CuIcon id="book" /><span>{t('pathPlacement')}</span>{arrow}</Link></li>}
            <li><button type="button" className="ct-sheet-row" onClick={() => setSection('badgesShortcut')}>
              <CuIcon id="sparkle" /><span>{t('badgesShortcut')}</span>{arrow}
            </button></li>
          </ul>
          <p className="ct-fine">{t('pathNote')}</p>
        </> : <div className="grid grid-cols-1 gap-4">
          <button type="button" className="quiet justify-self-start" onClick={() => {
            setSection('more');
            if (hash) onBackFromHash();
          }}><CuIcon id="back" viewBox="0 0 24 24" />{t('back')}</button>
          <WeekCard />
          <MotivationPanel />
          <GoalPanel expanded={hash === '#ct-goal' || hash === '#ct-reminder'} />
        </div>}
    </PathDialog>
  );
}

function ChapterList({ units, viewedId, currentId, onSelect }: {
  units: readonly Unit[]; viewedId: string; currentId: string; onSelect: (id: string) => void;
}) {
  const t = useT();
  const en = useUiLanguage() === 'en';
  const lessons = useProgress((s) => s.lessons);
  const testedOut = useProgress((s) => s.testedOut);
  const viewedRef = useRef<HTMLButtonElement>(null);

  // Cuộn sau useEffect đặt scrollTop = 0 của PathDialog, không chuyển tiêu điểm khỏi nút Đóng.
  useEffect(() => {
    if (typeof requestAnimationFrame !== 'function') {
      viewedRef.current?.scrollIntoView?.({ block: 'nearest' });
      return;
    }
    const frame = requestAnimationFrame(() => viewedRef.current?.scrollIntoView?.({ block: 'nearest' }));
    return () => cancelAnimationFrame(frame);
  }, [viewedId]);

  const intro = units.filter(isIntroUnit);
  const rest = units.filter((u) => !isIntroUnit(u));
  const highlighted = (u: Unit) => u.id === currentId || u.id === viewedId;

  const renderGroup = (list: readonly Unit[], gapTop = 0) => (
    <ul className="m-0 list-none p-0" style={gapTop ? { marginTop: gapTop } : undefined}>
      {list.map((unit, i) => {
        const number = units.indexOf(unit) + 1;
        const { done, total } = unitProgress(unit, lessons);
        const passed = Boolean(testedOut[unit.id]);
        const isDone = passed || (total > 0 && done >= total);
        const isCurrent = unit.id === currentId;
        const isViewed = unit.id === viewedId;
        const isFocusedCard = isCurrent || isViewed;
        const nextUnit = list[i + 1];
        const hideDivider = !nextUnit || highlighted(nextUnit);
        const pct = passed ? 100 : total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
        const edge = isCurrent ? '1.5px solid var(--green)' : isViewed ? '1.5px dashed var(--book-rim)' : '1.5px solid transparent';
        const rowStyle: CSSProperties = {
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          minHeight: 48,
          padding: '3px 8px',
          borderRadius: isFocusedCard ? 'var(--r-ctl)' : 0,
          borderTop: edge,
          borderRight: edge,
          borderLeft: edge,
          borderBottom: isFocusedCard ? edge : hideDivider ? '1px solid transparent' : '1px solid var(--line)',
          marginBlock: isFocusedCard ? 3 : 0,
          background: isCurrent ? 'var(--moss)' : isViewed ? 'var(--paper)' : undefined,
          scrollMarginTop: 76,
          scrollMarginBottom: 8
        };
        const badgeStyle: CSSProperties = {
          position: 'relative',
          display: 'grid',
          placeItems: 'center',
          boxSizing: 'border-box',
          flex: '0 0 36px',
          width: 36,
          height: 36,
          borderRadius: '50%',
          fontFamily: 'var(--display)',
          fontSize: 15,
          fontWeight: 800,
          lineHeight: 1,
          background: isDone ? 'var(--green)' : isCurrent ? 'var(--card)' : 'var(--paper)',
          color: isDone ? 'var(--btnt)' : isCurrent ? 'var(--green)' : 'var(--muted)',
          border: isDone ? '1.5px solid var(--green)' : isCurrent ? '2px solid var(--green)' : '1px solid var(--line)'
        };
        // Đẩy chấm tích ra sát viền ngoài để không che số hai chữ số.
        const checkStyle: CSSProperties = {
          position: 'absolute',
          right: -4,
          bottom: -4,
          display: 'grid',
          placeItems: 'center',
          boxSizing: 'border-box',
          flex: 'none',
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: 'var(--card)',
          border: '1.5px solid var(--green)',
          color: 'var(--green)'
        };
        return (
          <li key={unit.id}>
            <button
              ref={isViewed ? viewedRef : undefined}
              type="button"
              className="ct-sheet-row ct-ch-row"
              aria-current={isViewed || undefined}
              style={rowStyle}
              onClick={() => onSelect(unit.id)}
            >
              <span aria-hidden="true" style={badgeStyle}>
                {number}
                {isDone && (
                  <span aria-hidden="true" style={checkStyle}>
                    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" style={{ width: 10, height: 10, color: 'var(--green)', fill: 'none', stroke: 'currentColor', strokeWidth: 3.5, strokeLinecap: 'round', strokeLinejoin: 'round' }}>
                      <path d="m5 12.5 4.5 4.5L19 7.5" />
                    </svg>
                  </span>
                )}
              </span>
              {/* Đặt tên chương trước trong DOM để tên đọc được của nút bắt đầu bằng tên chương. */}
              <span className="flex min-w-0 flex-col" style={{ flex: 1, gap: 1 }}>
                <span style={{ order: 1, flex: 'none', minWidth: 0, fontFamily: 'var(--display)', fontSize: 15, fontWeight: 800, lineHeight: 1.2, color: 'var(--ink)', overflowWrap: 'break-word' }}>
                  {en ? unit.titleEn : unit.title}
                </span>
                <span className="flex items-center gap-2" style={{ order: 0, flex: 'none', justifyContent: 'space-between', minWidth: 0 }}>
                  <span style={{ flex: '1 1 auto', minWidth: 0, fontSize: 12, fontWeight: isCurrent ? 700 : 600, lineHeight: '16px', color: isCurrent ? 'var(--green)' : 'var(--muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {t('chapterNumber', { n: number })}
                  </span>
                  {isCurrent && (
                    <span className="pill shrink-0" style={{ flex: 'none', minHeight: 18, padding: '1px 7px', border: 0, fontSize: 12, lineHeight: '16px', background: 'var(--green)', color: 'var(--btnt)', whiteSpace: 'nowrap' }}>
                      {t('currentChapter')}
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-2" style={{ order: 2, flex: 'none', marginTop: 1 }}>
                  <span className="meter" aria-hidden="true" style={{ flex: 1, height: 6, minWidth: 28, background: isCurrent ? 'var(--book-rim)' : 'var(--line)' }}>
                    <i style={{ width: `${pct}%` }} />
                  </span>
                  <small style={{ flex: 'none', fontSize: 12, lineHeight: 1.2, color: passed ? 'var(--green)' : 'var(--muted)', fontWeight: passed ? 800 : 600, whiteSpace: 'nowrap' }}>
                    {passed ? t('unitPassed') : `${done} / ${total} ${t('stepsWord')}`}
                  </small>
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );

  return (
    <div>
      {intro.length > 0 && <>
        <h3 className="eyebrow" style={{ margin: '0 0 4px', fontSize: 12, letterSpacing: '.08em', color: 'var(--muted)' }}>{t('introTitle')}</h3>
        {renderGroup(intro)}
      </>}
      {rest.length > 0 && renderGroup(rest, intro.length > 0 ? 8 : 0)}
    </div>
  );
}

function WeekCard() {
  const t = useT();
  const activity = useLearner((s) => s.activity);
  const xpByDay = useProgress((s) => s.xpByDay);
  const frozenDays = useProgress((s) => s.frozenDays);
  const freezes = useProgress((s) => s.freezes);
  const week = weekCalendar(learnedDays(activity, xpByDay, []), frozenDays);
  return (
    <section className="card ct-week-card" aria-label={t('weekTitle')}>
      <h3>{t('weekTitle')}</h3>
      <span className="pill" role="group" aria-label={t('freezesLabel', { n: freezes })}>{t('freezes', { n: freezes })}</span>
      <ol className="ct-week" aria-label={t('weekTitle')}>
        {week.map((d) => (
          <li key={d.day} aria-label={`${t(`wd.${d.weekday}` as 'wd.0')} ${t(`day.${d.status}`)}`}>
            <span className="ct-wd">{t(`wd.${d.weekday}` as 'wd.0')}</span>
            <span aria-hidden="true" className="ct-day" data-status={d.status}>
              {d.status === 'done' ? '✓' : d.status === 'frozen' ? '❄' : ''}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
