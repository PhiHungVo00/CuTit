import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST, CuIcon, CuProp } from '@vietlearning/ui/cu';
import { dayKey, defineMessages, dueCards, useLearner } from '@vietlearning/state';
import { QUEST_LESSON, QUEST_PATH, QUEST_REVIEW, useProgress } from '@vietlearning/state/progress';

const { useT } = defineMessages({
  title: 'Nhiệm vụ hôm nay', note: 'Sổ tay học tập', next: 'Tiếp theo', win: 'Xong cả ba rồi!', status: '{n}/3 đã hoàn thành', done: 'Đã xong', todo: 'Chưa xong',
  lesson: 'Hoàn thành một bài', review: 'Ôn một lượt thẻ đến hạn', practice: 'Ôn một kỹ năng',
  path: 'Hoàn thành một bài mới', reinforce: 'Ôn để giữ vững lộ trình',
  learn: 'Mở lộ trình', revise: 'Mở ôn tập', reviewed: 'Hoàn thành lượt ôn', advanced: 'Tiến độ lộ trình',
  local: 'Lưu trên máy này · Đổi ngày lúc nửa đêm'
}, {
  title: 'Daily quests', note: 'Learning journal', next: 'Up next', win: 'All three done!', status: '{n}/3 complete', done: 'Done', todo: 'Not done',
  lesson: 'Finish a lesson', review: 'Review one set of due cards', practice: 'Practise a skill',
  path: 'Complete a new lesson', reinforce: 'Review to keep skills fresh',
  learn: 'Open the path', revise: 'Open review', reviewed: 'Completed a review', advanced: 'Learning path progress',
  local: 'Saved on this device · Resets at local midnight'
});

export default function DailyQuest({ finished }: { finished: boolean }) {
  const t = useT();
  const [date, setDate] = useState(() => new Date());
  const saved = useProgress(s => s.dailyQuest);
  const srs = useLearner(s => s.srs);
  const bits = saved?.day === dayKey(date) ? saved.bits : 0;
  const due = dueCards(srs, date).length > 0;
  const items = [
    [QUEST_LESSON, 'lesson', '/', 'learn', 'book'],
    [QUEST_REVIEW, bits & QUEST_REVIEW ? 'reviewed' : due ? 'review' : 'practice', '/on-tap/nhiem-vu', 'revise', 'repeat'],
    [QUEST_PATH, bits & QUEST_PATH ? 'advanced' : finished ? 'reinforce' : 'path', finished ? '/on-tap/nhiem-vu' : '/', finished ? 'revise' : 'learn', 'train-flag']
  ] as const;
  const count = items.filter(([bit]) => Boolean(bits & bit)).length;
  const next = items.find(([bit]) => !(bits & bit));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      if (document.hidden) return;
      const now = new Date(), midnight = new Date(now);
      setDate(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, +midnight - +now + 25);
    };
    refresh();
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  return <section className="card route-mock ct-quests" aria-labelledby="ct-daily-quests">
    <header className="mock-hero" style={{ minHeight: 0, padding: '12px 14px' }}>
      <div>
        <p className="eyebrow">{t('note')}</p>
        <h2 id="ct-daily-quests"><span className="text-2xl leading-tight">{t('title')}</span></h2>
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-ink-muted">
          <span className="flex gap-1" aria-hidden="true">
            {[1, 2, 3].map(n => <i key={n} className={`h-1 rounded-full ${n <= count ? 'bg-accent' : 'bg-surface-2'}`} style={{ width: 13 }} />)}
          </span>
          <span role="status">{t('status', { n: count })}</span>
        </div>
      </div>
      <div className="shrink-0" style={{ width: 53 }}>
        {next ? <CuProp id="card-book" /> : <img src={CU_CAST.happy} width="53" height="53" alt="" />}
      </div>
    </header>
    <ul role="list" className="m-0 flex list-none flex-col gap-1 p-2">
      {items.map(([bit, label, , , icon], index) => {
        const done = Boolean(bits & bit);
        const active = bit === next?.[0];
        const colors = ['bg-surface-2', 'bg-chip1-bg', 'bg-chip3-bg'];
        return <li key={bit} className={`flex items-center gap-1 rounded-lg px-1 py-1 ${active ? 'border border-line bg-surface-2' : ''}`}>
          <span className={`flex shrink-0 items-center justify-center rounded-lg border border-line ${colors[index]}`} style={{ width: 32, height: 32 }}><CuIcon id={icon} viewBox="0 0 24 24" /></span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-1">
            <strong className="min-w-0 break-words text-sm leading-tight">{t(label)}</strong>
            <span className={done ? 'pill' : active ? 'pill amber' : 'whitespace-nowrap px-1 font-extrabold text-ink-muted'}>
              {done && <CuIcon id="checkmark" viewBox="0 0 24 24" />}
              <span className="text-xs leading-tight">{t(done ? 'done' : active ? 'next' : 'todo')}</span>
            </span>
          </div>
        </li>;
      })}
    </ul>
    <div className="grid gap-2 px-3 pb-3">
      {next ? <Link className="cta w-full no-underline" to={next[2]}><span className="text-base">{t(next[3])}</span><span aria-hidden="true">→</span></Link>
        : <strong className="flex items-center gap-2 rounded-lg border border-line bg-surface-2 px-2 py-1 text-base"><CuIcon id="sparkle" viewBox="0 0 24 24" />{t('win')}</strong>}
      <p className="text-center text-xs text-ink-muted">{t('local')}</p>
    </div>
  </section>;
}
