import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExerciseRef } from '@vietlearning/content';
import { buildItem, ExerciseView, type ExerciseItem, type ExerciseResult } from '@vietlearning/exercises';
import { learnerStore, type Skill } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import { answer, current, startSession, summarize, type SessionState } from './lessonSession';

export interface SessionOutcome extends ReturnType<typeof summarize> {
  /** thanh điệu làm chưa đạt trong phiên */
  weakTones: string[];
}

const SKILL: Record<Exclude<ExerciseRef['type'], 'teach'>, Skill> = {
  meaning: 'drill',
  listen: 'drill',
  fill: 'drill',
  build: 'sentence',
  tone: 'pronunciation',
  pronoun: 'honorific',
  dialect: 'dialect',
  speak: 'pronunciation',
  situation: 'honorific',
  story: 'drill',
  pickImage: 'drill',
  listenPick: 'drill',
  assemble: 'pronunciation'
};

/** seed xác định theo chuỗi (id bài) để dựng lại được cùng một bài */
export function seedOf(text: string): number {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) % 2147483647;
  return h;
}

/**
 * Chạy một phiên bài tập: thanh tiến độ, phản hồi ngay (trong từng dạng bài), câu sai quay lại cuối phiên.
 * Mỗi câu chỉ ghi lần đầu: lịch sử làm bài (M9), thẻ ôn SM-2 cho câu sai (A4), “lỗi gần đây”, điểm thanh điệu.
 */
export function SessionRunner({
  refs,
  toneVoice,
  seedKey,
  maxRetries,
  review = false,
  verifiedLessonId,
  onFinish,
  title,
  onClose
}: {
  refs: readonly ExerciseRef[];
  toneVoice?: 'north';
  seedKey: string;
  maxRetries?: number;
  review?: boolean;
  verifiedLessonId?: string;
  onFinish(o: SessionOutcome): void;
  title: string;
  onClose(): void;
}) {
  const t = useT();
  const [state, setState] = useState<SessionState>(() => startSession(refs, maxRetries));
  const weakTones = useRef(new Set<string>());
  const finished = useRef(false);
  // Chỉ bài thường và phần câu hỏi khách quan; không đổi luồng XP cá nhân.
  const finishProof = useRef<(online: boolean) => void>();
  const firstAnswers = useRef<(string | number[] | undefined)[]>([]);
  useEffect(() => {
    if ((import.meta as ImportMeta & { env: { VITE_CHAT_ENABLED?: string } }).env.VITE_CHAT_ENABLED !== 'true' ||
        (import.meta as ImportMeta & { env: { VITE_DILIGENCE_ENABLED?: string } }).env.VITE_DILIGENCE_ENABLED !== 'true' ||
        !verifiedLessonId || review || finishProof.current || !navigator.onLine) return;
    const dialect = learnerStore.getState().preferences.dialect;
    const complete = new Promise<boolean>(resolve => { finishProof.current = resolve; });
    void import('./startDiligence').then(client => client.beginDiligence(verifiedLessonId, dialect, refs, firstAnswers.current, complete)).catch(() => undefined);
  }, [verifiedLessonId, refs, review]);
  const entry = current(state);
  // Giữ seed của các câu hỏi cũ khi chèn thẻ dạy vào trước chúng.
  let questionSlot = 0, firstCount = 0;
  for (const [slot, ref] of refs.entries()) if (ref.type !== 'teach') {
    firstCount++;
    if (slot < (entry?.slot ?? 0)) questionSlot++;
  }
  const seed = seedOf(seedKey) + questionSlot;
  const item: ExerciseItem | null = useMemo(() => {
    if (!entry) return null;
    const built = buildItem(entry.ref, seed);
    return built.kind === 'tone' && toneVoice ? { ...built, voice: toneVoice } : built;
  }, [entry, seed, toneVoice]);
  const number = Math.min(questionSlot + 1, firstCount);
  const retry = entry && entry.attempt > 1;

  const advance = (r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped'>) => {
    const next = answer(state, r);
    setState(next);
    if (next.done && !finished.current) {
      finished.current = true;
      finishProof.current?.(navigator.onLine);
      onFinish({ ...summarize(next), weakTones: [...weakTones.current] });
    }
  };

  const onDone = (r: ExerciseResult) => {
    if (!entry || !item || r.key !== entry.key) return;
    if (finishProof.current && !retry) firstAnswers.current[entry.slot] ??= r.selected;
    // Làm lại cuối bài chỉ để luyện sau khi đã xem đáp án, không phải lượt ôn SM-2 mới.
    if (entry.ref.type === 'teach' || retry || r.skipped) {
      advance(r);
      return;
    }
    const learner = learnerStore.getState();
    const progress = progressStore.getState();
    const { key, correct, tone, score } = r;
    const skill = SKILL[entry.ref.type], itemRef = 'path:' + key;
    learner.recordAttempt(skill, correct, score);
    if (tone && typeof score === 'number') progress.recordTone(tone, score);
    if (!correct) {
      if (tone) weakTones.current.add(tone);
      progress.recordMistake(key);
      // mặt trước thẻ: câu có chỗ trống (nếu có) thay vì đề chung chung “Điền vào chỗ trống”
      // truyện: câu hỏi bị sai (r.front) thay vì đề chung “Nghe truyện rồi trả lời”
      // buildItem chỉ tạo thẻ dạy cho entry 'teach', đã thoát ở trên.
      const prompt = (item as Exclude<ExerciseItem, { kind: 'teach' }>).prompt;
      const front = r.front ?? ((item.kind === 'choice' && item.display) || prompt);
      learner.addCard({ itemRef, front, back: r.answer, source: skill });
    } else {
      // Đúng ngay lần đầu ở bài sau hoặc khu Ôn tập mới xóa “lỗi gần đây”.
      progress.clearMistake(key);
    }
    if (learnerStore.getState().srs[itemRef]) learner.reviewCard(itemRef, r.quality);
    advance(r);
  };

  return (
    <section className="q-card card lesson-paper">
      <div className="q-top">
        <button type="button" className="quiet" onClick={onClose} aria-label={t('close')}>
          <span aria-hidden="true">←</span>
        </button>
        <div className="meter" role="progressbar" aria-label={t('progress')} aria-valuemin={0} aria-valuemax={state.queue.length} aria-valuenow={state.pos}>
          <i className="gain" style={{ width: `${(state.pos / Math.max(1, state.queue.length)) * 100}%` }} />
        </div>
        <span>{retry ? t('retry') : `${number} / ${firstCount}`}</span>
      </div>
      {item && entry && (
        <ExerciseView
          key={state.pos}
          item={item}
          seed={seed}
          retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
          label={entry.ref.type === 'teach' ? title : `${title} · ${t('itemOf', { i: number, n: firstCount })}`}
          onDone={onDone}
          onSkip={() => advance({ key: entry.key, correct: false, skipped: true })}
        />
      )}
    </section>
  );
}
