import { useEffect, useState } from 'react';
import { AppState, ScrollView } from 'react-native';
import { dailyQuestMessages, pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';
import { SettingPaper, PrimaryButton } from '../more/WebControls';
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

// Web chỉ bật sau cờ VITE_DAILY_QUEST_PREVIEW === 'true' (ProgressRoute.tsx, routes.tsx); mặc định ẩn.
export const DAILY_QUEST_PREVIEW = false;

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

export function DailyQuestPanel({ open }: Pick<SubRouteProps, 'open'>) {
  const t = dailyQuestMessages.useT();
  const learning = useLearningState();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const date = new Date();
      const midnight = new Date(date);
      midnight.setHours(24, 0, 0, 25);
      setNow(date);
      timer = setTimeout(refresh, +midnight - +date);
    };
    refresh();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    return () => {
      clearTimeout(timer);
      subscription.remove();
    };
  }, []);
  const today = dayKey(now);
  const reviewed = learning.reviewedQuestDay === today;
  const finished = COURSE.units.filter(unit => unit.reviewed && unit.group !== 'intro').every(unit =>
    Boolean(learning.testedOut[unit.id]) || unit.lessons.every(lesson => Boolean(learning.lessons[lesson.id])),
  );
  const entries = [
    { label: 'lesson', done: Object.values(learning.lessons).some(lesson => dayKey(new Date(lesson.at)) === today), route: '/', action: 'learn' },
    { label: reviewed ? 'reviewed' : getDueCards(learning.srs, now).length ? 'review' : 'practice', done: reviewed, route: '/on-tap/nhiem-vu', action: 'revise' },
    { label: finished ? 'reinforce' : 'path', done: learning.advancedQuestDay === today || finished && reviewed,
      route: finished ? '/on-tap/nhiem-vu' : '/', action: finished ? 'revise' : 'learn' },
  ] as const;
  const next = entries.find(item => !item.done);
  return (
    <SettingPaper>
      <DetailText title>{t('title')}</DetailText>
      <DetailText>{t('status', { n: entries.filter(item => item.done).length })}</DetailText>
      {entries.map(item => <DetailText key={item.label}>{t(item.label)} · {t(item.done ? 'done' : 'todo')}</DetailText>)}
      {next ? <PrimaryButton fullWidth label={t(next.action)} onPress={() => open(next.route)} /> :
        <DetailText>{t('win')}</DetailText>}
      <DetailText>{t('local')}</DetailText>
    </SettingPaper>
  );
}