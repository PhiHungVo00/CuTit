import { useMemo, useState } from 'react';
import type { ExerciseRef } from '@vietlearning/content';
import { buildItem } from '@vietlearning/exercises';
import { learnerStore, useUiLanguage } from '@vietlearning/state';
import { Link } from 'react-router-dom';
import { Page } from './Page';

/** Một lượt ôn khách quan từ câu thật đã phát hành; dùng bộ tạo câu của ứng dụng, không cấp thêm XP. */
export function DailySkillPractice({ exercises, onReviewed }: { exercises: ExerciseRef[]; onReviewed(): void }) {
  const en = useUiLanguage() === 'en';
  const [phase, setPhase] = useState<'ready' | 'running' | 'done'>('ready');
  const [step, advance] = useState(0);
  const [picked, select] = useState<string | null>(null);
  const title = en ? 'Practise a skill' : 'Ôn một kỹ năng';
  const ref = exercises[step];
  const item = useMemo(() => ref ? buildItem(ref, step + 31) : null, [ref, step]);
  if (phase === 'running' && item?.kind === 'choice') return <Page>
    <section className="card stack" aria-labelledby="ct-ex-q">
      <p className="caption">{step + 1}/{exercises.length}</p>
      <h1 id="ct-ex-q">{item.prompt}</h1>
      {item.display && <p className="caption" lang="vi">{item.display}</p>}
      <div className="stack" role="group" aria-label={en ? 'Choices' : 'Lựa chọn'}>
        {item.options.map(o => <button key={o} className="quiet min-h-11" type="button"
          aria-pressed={o === picked} aria-disabled={picked !== null}
          onClick={() => { if (picked === null) select(o); }}>{o}</button>)}
      </div>
      {picked !== null && <>
        <p role="status">{picked === item.answer ? (en ? 'Correct' : 'Đúng rồi') :
          (en ? 'Answer: “' : 'Đáp án: “') + item.answer + '”'}</p>
        <div><button type="button" className="cta min-h-12" onClick={() => {
          learnerStore.getState().recordAttempt(item.variant === 'pronoun' ? 'honorific' : 'drill', picked === item.answer);
          select(null);
          if (step + 1 < exercises.length) advance(step + 1);
          else { onReviewed(); setPhase('done'); }
        }}>{en ? 'Next →' : 'Tiếp →'}</button></div>
      </>}
      <div><button className="quiet" type="button" onClick={() => { setPhase('ready'); advance(0); select(null); }}>
        {en ? 'Stop practice' : 'Dừng lượt ôn'}</button></div>
    </section>
  </Page>;
  return <Page><section className="card stack">
    <h1>{title}</h1>
    {phase === 'done' ? <p className="banner" role="status">{en ? 'Review complete' : 'Đã hoàn thành lượt ôn'}</p>
      : <p className="caption">{item?.kind === 'choice' ? (en ? 'No cards are due. Try three questions from the learning path.'
        : 'Chưa có thẻ đến hạn. Thử ba câu thật từ lộ trình học.')
        : (en ? 'No practice set is available yet.' : 'Chưa có câu luyện phù hợp.')}</p>}
    {phase === 'ready' && item?.kind === 'choice' && <div><button type="button" className="cta min-h-12"
      onClick={() => setPhase('running')}>{en ? 'Start skill practice' : 'Bắt đầu ôn kỹ năng'}</button></div>}
    <div><Link className="quiet" to="/tien-do">{en ? 'Back to progress' : 'Về tiến độ học'}</Link></div>
  </section></Page>;
}
