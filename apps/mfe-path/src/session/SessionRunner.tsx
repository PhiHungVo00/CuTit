import { useEffect, useMemo, useRef, useState } from 'react';
import type { Dialect, ExerciseRef } from '@vietlearning/content';
import { buildItem, ExerciseView, type ExerciseItem, type ExerciseResult } from '@vietlearning/exercises';
import { learnerStore, useDeviceSettings, type Skill } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { useT } from '../i18n';
import type { VerifiedProof, VerifiedAnswer } from './startVerifiedXp';
import { answer, current, isCard, isComplete, resumePending, startSession, summarize, type HoldKind, type SessionState } from './lessonSession';
import { clearSession, fingerprint, loadSession, saveSession } from './savedSession';

export interface SessionOutcome extends ReturnType<typeof summarize> {
  /** thanh điệu làm chưa đạt trong phiên */
  weakTones: string[];
}

type FlagEnv = ImportMeta & { env: { VITE_CHAT_ENABLED?: string; VITE_DILIGENCE_ENABLED?: string } };
const XP_ENABLED = (import.meta as FlagEnv).env.VITE_CHAT_ENABLED === 'true' && (import.meta as FlagEnv).env.VITE_DILIGENCE_ENABLED === 'true';

const SKILL: Partial<Record<ExerciseRef['type'], Skill>> = {
  build: 'sentence',
  tone: 'pronunciation',
  pronoun: 'honorific',
  dialect: 'dialect',
  speak: 'pronunciation',
  situation: 'honorific',
  assemble: 'pronunciation'
};

/** Dạng câu cần nghe (nút “Không nghe được lúc này”): truyện nghe, nghe chọn, nghe chọn tranh, mọi bài ghép tiếng (app không hiện ảnh nên phải nghe mới làm được). */
export function isListening(item: ExerciseItem): boolean {
  return item.kind === 'story' || item.kind === 'assemble' || (item.kind === 'choice' && /^listen/.test(item.variant));
}

/** Loại câu của nút “không … được lúc này”: nói (đọc câu, thanh điệu) hoặc nghe. */
export function holdKindOf(item: ExerciseItem): HoldKind | null {
  if (item.kind === 'speak' || item.kind === 'tone') return 'speak';
  return isListening(item) ? 'listen' : null;
}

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
  seedKey: freshSeedKey,
  saveKey,
  maxRetries,
  review = false,
  ranked,
  onFinish,
  title,
  onClose
}: {
  refs: readonly ExerciseRef[];
  toneVoice?: Dialect;
  seedKey: string;
  /** có thì lưu phiên dở vào máy: thoát ra vào lại làm tiếp đúng chỗ (bài học, bài kiểm tra vượt) */
  saveKey?: string;
  maxRetries?: number;
  review?: boolean;
  ranked?: { kind: 'test' | 'lesson'; target: string };
  onFinish(o: SessionOutcome): void;
  title: string;
  onClose(): void;
}) {
  const t = useT();
  // Phiên dở đã lưu: dùng lại đúng seed (cùng đề, cùng thứ tự đáp án) và đưa câu nghe để dành ra làm nốt.
  const [fp] = useState(() => (saveKey ? fingerprint(refs) : ''));
  const [boot] = useState(() => {
    const saved = saveKey ? loadSession(saveKey, refs, Date.now(), fp) : undefined;
    if (!saved || isComplete(saved.state)) return undefined;
    return { ...saved, state: resumePending(saved.state) };
  });
  const seedKey = boot?.seedKey ?? freshSeedKey;
  const [state, setState] = useState<SessionState>(() => boot?.state ?? startSession(refs, maxRetries));
  const [tourStarted, setTourStarted] = useState(false);
  const listenOn = useDeviceSettings((d) => d.listeningExercises !== false);
  const speakOn = useDeviceSettings((d) => d.speakingExercises !== false);
  // Thanh đọc sai giữ cùng phiên dở: vào lại vẫn đủ trong “Thanh cần luyện thêm”.
  const weakTones = useRef(new Set<string>(boot?.weakTones ?? []));
  const finished = useRef(false);
  const finishProof = useRef<(online: boolean) => void>();
  const proof = useRef<VerifiedProof>();
  const answers = useRef<VerifiedAnswer[]>(boot?.answers ?? []);
  // Lượt chấm XP xác thực trên Gateway: vào lại bài dở thì dùng lại lượt cũ (còn hạn) để giữ điểm câu nói đã chấm.
  const proofRun = useRef(boot?.proof);
  // Lưu ngay mỗi bước (không đợi effect): câu cuối làm màn cha đổi sang tổng kết và gỡ bộ chạy trong cùng lượt vẽ.
  const persist = (next: SessionState) => {
    if (!saveKey) return;
    if (isComplete(next)) clearSession(saveKey);
    else if (next.pos > 0) saveSession(saveKey, { fp, seedKey, state: next, answers: answers.current, proof: proofRun.current, weakTones: [...weakTones.current] });
  };
  useEffect(() => {
    if (!XP_ENABLED || review || finishProof.current || !ranked || !navigator.onLine) return;
    const complete = new Promise<boolean>(resolve => { finishProof.current = resolve; });
    void import('./startVerifiedXp').then(client => {
      proof.current = client.openLessonProof(ranked, refs, answers.current, complete, proofRun.current, (run) => { proofRun.current = run; });
    }).catch(() => {});
  }, [ranked, refs, review]);
  const entry = current(state);
  // Giữ seed của các câu hỏi cũ khi chèn thẻ dạy vào trước chúng.
  let questionSlot = 0, firstCount = 0;
  for (const [slot, ref] of refs.entries()) if (!isCard(ref)) {
    firstCount++;
    if (slot < (entry?.slot ?? 0)) questionSlot++;
  }
  const seed = seedOf(seedKey) + questionSlot;
  const lessonId = ranked?.kind === 'lesson' ? ranked.target : undefined;
  const item: ExerciseItem | null = useMemo(() => {
    if (!entry) return null;
    const built = buildItem(entry.ref, seed, undefined, lessonId);
    return built.kind === 'tone' && toneVoice ? { ...built, voice: toneVoice } : built;
  }, [entry, seed, toneVoice, lessonId]);
  const number = Math.min(questionSlot + 1, firstCount);
  const retry = entry && entry.attempt > 1;

  const advance = (r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped'> & { hold?: HoldKind }) => {
    const next = answer(state, r);
    setState(next);
    persist(next);
    if (next.done && !finished.current) {
      finished.current = true;
      // Còn câu để dành: bài chưa xong, chưa nộp bằng chứng XP; vào lại làm nốt rồi mới nộp.
      if (isComplete(next)) finishProof.current?.(navigator.onLine);
      onFinish({ ...summarize(next), weakTones: [...weakTones.current] });
    }
  };
  // Câu tranh thiếu ảnh (chuyển sang nghe) do bài tập báo lại sau khi hiện.
  const [pictureListen, setPictureListen] = useState<number>();
  const kind = item ? holdKindOf(item) ?? (pictureListen === state.pos ? 'listen' : null) : null;
  // Như Duolingo: loại bài đã tắt trong Cài đặt thì không hiện, không tính, không chặn bài.
  const settingOff = kind === 'listen' ? !listenOn : kind === 'speak' && !speakOn;
  // Đã bấm “Không … được lúc này”: các câu cùng loại còn lại trong lượt này để dành luôn.
  const held = Boolean(saveKey && kind && state.off.includes(kind));
  const autoSkip = Boolean(entry && (settingOff || held));
  useEffect(() => {
    if (!autoSkip || !entry || !kind) return;
    advance({ key: entry.key, correct: false, skipped: true, hold: settingOff ? undefined : kind });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSkip, state.pos]);

  const onDone = (r: ExerciseResult) => {
    if (!entry || !item || r.key !== entry.key) return;
    if (XP_ENABLED && !retry) answers.current[entry.slot] ??= r.selectedStory ?? r.selected;
    // Làm lại cuối bài chỉ để luyện sau khi đã xem đáp án, không phải lượt ôn SM-2 mới.
    if (isCard(entry.ref) || retry || r.skipped) {
      advance(r);
      return;
    }
    const learner = learnerStore.getState();
    const progress = progressStore.getState();
    const { key, correct, tone, score } = r;
    const skill = SKILL[entry.ref.type] ?? 'drill', itemRef = 'path:' + key;
    learner.recordAttempt(skill, correct, score);
    if (tone && typeof score === 'number') progress.recordTone(tone, score);
    if (!correct) {
      if (tone) weakTones.current.add(tone);
      progress.recordMistake(key);
      // mặt trước thẻ: câu có chỗ trống (nếu có) thay vì đề chung chung “Điền vào chỗ trống”
      // truyện: câu hỏi bị sai (r.front) thay vì đề chung “Nghe truyện rồi trả lời”
      // buildItem chỉ tạo thẻ dạy / tô chữ cho entry tương ứng, đã thoát ở trên.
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

  const tourReady = ranked?.kind === 'lesson' && !tourStarted && state.pos === 0 && item && !autoSkip;
  return (
    <section className="q-card card lesson-paper" data-tour={tourReady ? 'lesson-activity' : undefined}
      onClickCapture={tourReady ? () => setTourStarted(true) : undefined}>
      <div className="q-top" data-tour={tourReady ? 'lesson-progress' : undefined}>
        <button type="button" className="quiet" onClick={onClose} aria-label={t('close')}>
          <span aria-hidden="true">←</span>
        </button>
        <div className="meter" role="progressbar" aria-label={t('progress')} aria-valuemin={0} aria-valuemax={state.queue.length} aria-valuenow={state.pos}>
          <i className="gain" style={{ transform: `scaleX(${state.pos / Math.max(1, state.queue.length)})` }} />
        </div>
        {/* bài chỉ có thẻ dạy / tô chữ: đếm theo số thẻ, không hiện 0 / 0 */}
        <span>{retry ? t('retry') : `${firstCount ? number : state.pos + 1} / ${firstCount || state.queue.length}`}</span>
      </div>
      {item && entry && !autoSkip && (
        <ExerciseView
          key={state.pos}
          item={item}
          seed={seed}
          retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
          label={isCard(entry.ref) ? title : `${title} · ${t('itemOf', { i: number, n: firstCount })}`}
          onDone={onDone}
          xp={XP_ENABLED && !retry ? proof.current?.slot(questionSlot) : undefined}
          onListenFallback={(on) => setPictureListen((p) => (on ? state.pos : p === state.pos ? undefined : p))}
          onSkip={(why) => advance({
            key: entry.key, correct: false, skipped: true,
            // Máy chủ chưa chấm được giọng: lỗi của hệ thống, không bắt người học làm lại.
            hold: !saveKey || why === 'unavailable' ? undefined : kind ?? (item.kind === 'choice' ? 'listen' : undefined)
          })}
        />
      )}
    </section>
  );
}
