import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dailyPractice, finishedRegularPath, getCourse, lessonSupported } from '@vietlearning/content';
import { DailySkillPractice } from '@vietlearning/mfe-path';
import { ReviewSession } from '@vietlearning/mfe-learner';
import { dueCards, learnerStore, useUiLanguage } from '@vietlearning/state';
import { progressStore, QUEST_PATH, QUEST_REVIEW } from '@vietlearning/state/progress';

export default function DailyQuestReviewRoute() {
  const en = useUiLanguage() === 'en';
  const navigate = useNavigate();
  const [started, start] = useState(false);
  const [epoch] = useState(() => progressStore.getState().questEpoch);
  const [cards] = useState(() => dueCards(learnerStore.getState().srs).slice(0, 20));
  const [exercises] = useState(() => cards.length ? [] : dailyPractice(getCourse(), lessonSupported));

  const markReview = () => {
    const p = progressStore.getState();
    p.recordQuest(QUEST_REVIEW | (finishedRegularPath(getCourse(), lessonSupported, p.lessons, p.testedOut) ? QUEST_PATH : 0), epoch);
  };
  if (!cards.length) return <DailySkillPractice exercises={exercises} onReviewed={markReview} />;
  if (started) return <ReviewSession cards={cards} onReviewed={markReview} onClose={() => navigate('/tien-do')} />;
  return <section className="card stack">
    <h1>{en ? 'Due cards' : 'Thẻ đến hạn'}</h1>
    <p className="caption">{en ? 'Finish this set to count your review.' : 'Ôn hết lượt này để hoàn thành nhiệm vụ.'}</p>
    <div className="flex flex-wrap gap-2">
      <button className="cta min-h-12" type="button" onClick={() => start(true)}>{en ? 'Review ' + cards.length + ' cards' : 'Ôn ' + cards.length + ' thẻ'}</button>
      <Link className="quiet" to="/tien-do">{en ? 'Back to progress' : 'Về tiến độ học'}</Link>
    </div>
  </section>;
}
