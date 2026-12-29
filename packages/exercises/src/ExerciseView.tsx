import { lazy, Suspense } from 'react';
import { useT } from './i18n';
import { ChoiceExercise } from './choice/ChoiceExercise';
import { SentenceExercise } from './sentence/SentenceExercise';
import { TeachCard } from './teach/TeachCard';
import type { ExerciseItem, ExerciseResult } from './types';
// CSS tô chữ đi cùng bộ chạy bài: khỏi thêm mục tải trước riêng cho màn lười (trần gói bộ chạy bài)
import './trace/TraceExercise.css';

// Luyện thanh kéo theo bộ thu âm + biểu đồ: chỉ tải khi gặp bài luyện thanh
const ToneExercise = lazy(() => import('./tone/ToneExercise'));
// Nói lại câu (A3): bộ ghi âm + gửi Gateway, chỉ tải khi gặp
const SpeakExercise = lazy(() => import('./speak/SpeakExercise'));
// Truyện ngắn nghe (GĐ2b): chỉ tải khi gặp
const StoryExercise = lazy(() => import('./story/StoryExercise'));
const AssembleExercise = lazy(() => import('./assemble/AssembleExercise'));
// Tô theo nét: strokes.json chỉ tải khi gặp bài tô chữ
const TraceExercise = lazy(() => import('./trace/TraceExercise'));

/**
 * retryAtEnd: true khi câu sai sẽ quay lại cuối bài, false khi hết lượt.
 * Không truyền cho bài vượt hoặc bài tập độc lập: giữ cách chấm và thao tác riêng.
 */
export function ExerciseView({ item, seed = 1, retryAtEnd, onDone, onSkip: skipWith, label, xp, onListenFallback }: { item: ExerciseItem; seed?: number; retryAtEnd?: boolean; onDone(r: ExerciseResult): void; onSkip?: (why?: 'unavailable') => void; onListenFallback?(on: boolean): void; label?: string; xp?: { speak(): { run: string; slot: number } | undefined; tone(wav: ArrayBuffer): void } }) {
  // Người học bấm bỏ qua; riêng câu nói còn báo khi máy chủ chưa chấm được giọng (không phải lỗi của người học).
  const onSkip = skipWith && (() => skipWith());
  const onUnavailable = skipWith && (() => skipWith('unavailable'));
  const t = useT();
  const kind = item.kind === 'choice' ? item.variant : item.kind;
  const introChoice = kind === 'pickImage' || kind === 'listenPick';
  return (
    <section aria-labelledby="ct-ex-q">
      <div className="ex">
      {(!introChoice || label) && (
        <p className="eyebrow">
          {introChoice ? label : [t(`kind.${kind}`), label].filter(Boolean).join(' · ')}
        </p>
      )}
      {item.kind !== 'teach' && !introChoice && (
        <h2 id="ct-ex-q" className="question" tabIndex={-1}>{item.prompt}</h2>
      )}
      {item.kind === 'teach' && <TeachCard item={item} headingId="ct-ex-q" onDone={onDone} />}
      {item.kind === 'assemble' && (
        <Suspense fallback={<div aria-busy="true" className="ex-wait" />}>
          <AssembleExercise retryAtEnd={retryAtEnd} key={item.key} item={item} onDone={onDone} onSkip={onSkip} />
        </Suspense>
      )}
      {item.kind === 'trace' && (
        <Suspense fallback={<div aria-busy="true" className="ex-wait" />}>
          <TraceExercise key={item.key} item={item} onDone={onDone} />
        </Suspense>
      )}
      {item.kind === 'choice' && <ChoiceExercise retryAtEnd={retryAtEnd} key={item.key} item={item} headingId={introChoice ? 'ct-ex-q' : undefined} onDone={onDone} onSkip={onSkip} onListenFallback={onListenFallback} />}
      {item.kind === 'build' && <SentenceExercise retryAtEnd={retryAtEnd} item={item} seed={seed} onDone={onDone} />}
      {item.kind === 'speak' && (
        <Suspense fallback={<div aria-busy="true" className="ex-wait" />}>
          <SpeakExercise retryAtEnd={retryAtEnd} item={item} onDone={onDone} onSkip={onSkip} onUnavailable={onUnavailable} xpSpeak={xp?.speak} />
        </Suspense>
      )}
      {item.kind === 'story' && (
        <Suspense fallback={<div aria-busy="true" className="ex-wait" />}>
          <StoryExercise retryAtEnd={retryAtEnd} item={item} onDone={onDone} onSkip={onSkip} />
        </Suspense>
      )}
      {item.kind === 'tone' && (
        <Suspense fallback={<div aria-busy="true" className="ex-wait" />}>
          <ToneExercise retryAtEnd={retryAtEnd} item={item} onDone={onDone} onSkip={onSkip} xpTone={xp?.tone} />
        </Suspense>
      )}
      </div>
    </section>
  );
}
