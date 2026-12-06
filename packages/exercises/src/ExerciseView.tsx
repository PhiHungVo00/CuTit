import { lazy, Suspense } from 'react';
import { Card } from '@vietlearning/ui';
import { useT } from './i18n';
import { ChoiceExercise } from './choice/ChoiceExercise';
import { SentenceExercise } from './sentence/SentenceExercise';
import { TeachCard } from './teach/TeachCard';
import type { ExerciseItem, ExerciseResult } from './types';

// Luyện thanh kéo theo bộ thu âm + biểu đồ: chỉ tải khi gặp bài luyện thanh
const ToneExercise = lazy(() => import('./tone/ToneExercise'));
// Nói lại câu (A3): bộ ghi âm + gửi Gateway, chỉ tải khi gặp
const SpeakExercise = lazy(() => import('./speak/SpeakExercise'));
// Truyện ngắn nghe (GĐ2b): chỉ tải khi gặp
const StoryExercise = lazy(() => import('./story/StoryExercise'));
const AssembleExercise = lazy(() => import('./assemble/AssembleExercise').then((m) => ({ default: m.AssembleExercise })));

/** Khung chung một bài: nhãn dạng bài + đề, rồi component của dạng đó. */
export function ExerciseView({ item, seed = 1, onDone, onSkip, label }: { item: ExerciseItem; seed?: number; onDone(r: ExerciseResult): void; onSkip?(): void; label?: string }) {
  const t = useT();
  const kind = item.kind === 'choice' ? item.variant : item.kind;
  const introChoice = kind === 'pickImage' || kind === 'listenPick';
  return (
    <section aria-labelledby="ct-ex-q">
      <Card elevated style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {(!introChoice || label) && (
        <p className="m-0 text-xs font-bold uppercase tracking-wide text-ink-muted">
          {introChoice ? label : [t(`kind.${kind}`), label].filter(Boolean).join(' · ')}
        </p>
      )}
      {item.kind !== 'teach' && !introChoice && (
        <h2 id="ct-ex-q" className="m-0 text-lg font-extrabold leading-snug text-ink">{item.prompt}</h2>
      )}
      {item.kind === 'teach' && <TeachCard item={item} headingId="ct-ex-q" onDone={onDone} />}
      {item.kind === 'assemble' && (
        <Suspense fallback={<div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
          <AssembleExercise key={item.key} item={item} onDone={onDone} />
        </Suspense>
      )}
      {item.kind === 'choice' && <ChoiceExercise key={item.key} item={item} headingId={introChoice ? 'ct-ex-q' : undefined} onDone={onDone} onSkip={onSkip} />}
      {item.kind === 'build' && <SentenceExercise item={item} seed={seed} onDone={onDone} />}
      {item.kind === 'speak' && (
        <Suspense fallback={<div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
          <SpeakExercise item={item} onDone={onDone} onSkip={onSkip} />
        </Suspense>
      )}
      {item.kind === 'story' && (
        <Suspense fallback={<div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
          <StoryExercise item={item} onDone={onDone} onSkip={onSkip} />
        </Suspense>
      )}
      {item.kind === 'tone' && (
        <Suspense fallback={<div aria-busy="true" className="h-40 animate-pulse rounded-xl bg-surface-2" />}>
          <ToneExercise item={item} onDone={onDone} onSkip={onSkip} />
        </Suspense>
      )}
      </Card>
    </section>
  );
}
