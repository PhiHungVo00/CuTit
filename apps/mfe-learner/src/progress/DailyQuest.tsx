import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { dayKey, defineMessages } from '@vietlearning/state';
import { useProgress } from '@vietlearning/state/progress';

const { useT } = defineMessages({
  title: 'Nhiệm vụ hôm nay',
  goal: 'Hoàn thành 1 bài trong lộ trình',
  detail: 'Học trọn một bài để nhớ thêm âm hoặc từ mới.',
  start: 'Vào lộ trình', done: 'Đã hoàn thành hôm nay',
  local: 'Tính bài đã học trên thiết bị này.'
}, {
  title: 'Today’s quest',
  goal: 'Complete 1 lesson on your path',
  detail: 'Finish a lesson to practise a sound or learn some words.',
  start: 'Open learning path', done: 'Done for today',
  local: 'Counts lessons you finish on this device.'
});

function useLocalDay() {
  const [key, setKey] = useState(() => dayKey(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date();
      setKey(dayKey(now));
      const next = new Date(now);
      next.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, next.getTime() - now.getTime() + 10);
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);
  return key;
}

/** Read only: no extra XP, reward, profile write, or network calls. */
export default function DailyQuest() {
  const t = useT();
  const day = useLocalDay();
  const done = useProgress((s) => s.questLessonDay === day);
  return <section className="card stack" aria-labelledby="ct-daily-quest" style={{ display: 'grid', gap: 10 }}>
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--green)' }}>
      <svg aria-hidden="true" viewBox="0 0 24 24">
        <path d="M5 21V4m0 1c3-4 6 2 10 0l3-1v9l-3 1c-4 2-7-4-10 0" style={{ fill: 'var(--gold)' }} />
      </svg>
      <h2 id="ct-daily-quest">{t('title')}</h2>
    </div>
    <div style={{ padding: 12, borderRadius: 13, background: done ? 'var(--moss)' : 'var(--zone-passport)' }}>
      <h3 style={{ fontSize: 20, lineHeight: 1.2 }}>{t('goal')}</h3>
      <p style={{ fontSize: 14, margin: '4px 0 10px' }}>{t('detail')}</p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div className="meter" role="progressbar" aria-label={t('goal')} aria-valuemin={0} aria-valuemax={1} aria-valuenow={done ? 1 : 0}>
          {done && <i style={{ width: '100%' }} />}
        </div>
        <strong aria-hidden="true">{done ? 1 : 0}/1</strong>
      </div>
    </div>
    {done ? <p role="status"><span aria-hidden="true">✓ </span>{t('done')}</p> : (
      <div><Link className="quiet" to="/">{t('start')}</Link></div>
    )}
    <p className="note">{t('local')}</p>
  </section>;
}
