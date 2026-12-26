import { useState } from 'react';
import { ScrollView } from 'react-native';
import { dailyQuestMessages, pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';
import { COURSE, type ExerciseRef } from './contentData';
import { completeReviewQuest, dayKey, getDueCards, useLearningState, type SrsCard } from './learningStore';
import { refKey } from './lessonSession';
import { CardReview } from './ReviewScreen';
import { SessionRunner } from './SessionRunner';

// Cùng tập câu khách quan đã duyệt với packages/content/src/course/dailyPractice.ts.
const practice = Array.from(new Map(COURSE.units
  .filter(unit => unit.reviewed && unit.group !== 'intro')
  .flatMap(unit => unit.lessons.filter(lesson => !lesson.roleplay).flatMap(lesson => lesson.exercises))
  .filter(ref => ref.type === 'meaning' || ref.type === 'fill' || ref.type === 'pronoun')
  .map(ref => [refKey(ref), ref])).values()).slice(0, 3);

export function DailyQuestReview({ onBack }: SubRouteProps) {
  const td = dailyQuestMessages.useT();
  const tp = pathFullMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const cards = getDueCards(learning.srs).slice(0, 20);
  const [day, setDay] = useState(dayKey);
  const [mode, setMode] = useState<'ready' | 'practice' | 'done' | SrsCard[]>('ready');
  const reviewed = () => completeReviewQuest(day);
  const start = (next: 'practice' | SrsCard[]) => {
    setDay(dayKey());
    setMode(next);
  };

  if (Array.isArray(mode)) return <ScrollView contentContainerStyle={{ padding: 14 }}>
    <CardReview cards={mode} onClose={onBack} onGoHome={onBack} onReviewed={reviewed} />
  </ScrollView>;
  if (mode === 'practice') return <SessionRunner refs={practice as ExerciseRef[]} seedKey="quest-review" title={td('practice')}
    maxRetries={0} onClose={() => setMode('ready')} onFinish={outcome => {
      if (outcome.total === practice.length) reviewed();
      setMode(outcome.total === practice.length ? 'done' : 'ready');
    }} />;
  const done = mode === 'done' || learning.reviewedQuestDay === dayKey();
  return <DetailPage title={cards.length ? tp('dueTitle') : td('practice')} zone="trail" back={lang === 'en' ? 'Back to progress' : 'Về tiến độ học'} onBack={onBack}>
    <DetailCard>
      <DetailText>{done ? td('reviewed') : cards.length ? (lang === 'en' ? 'Finish this set to complete the quest.' : 'Ôn hết lượt này để hoàn thành nhiệm vụ.')
        : practice.length ? (lang === 'en' ? 'No cards due yet. Try three real items from your path.' : 'Chưa có thẻ đến hạn. Thử ba câu thật từ lộ trình học.') : (lang === 'en' ? 'No matching practice items yet.' : 'Chưa có câu luyện phù hợp.')}</DetailText>
      {!done && (cards.length > 0 || practice.length > 0) && <DetailButton primary
        label={cards.length ? tp('dueStart', { n: cards.length }) : (lang === 'en' ? 'Start skill review' : 'Bắt đầu ôn kỹ năng')}
        onPress={() => start(cards.length ? cards : 'practice')} />}
    </DetailCard>
  </DetailPage>;
}
