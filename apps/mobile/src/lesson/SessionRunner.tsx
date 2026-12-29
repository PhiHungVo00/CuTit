/**
 * Bộ chạy một phiên bài tập (khớp `apps/mfe-path/src/session/SessionRunner.tsx`):
 * thanh tiến độ trên cùng, nút quay lại, bộ đếm `1 / 6` (hoặc `Làm lại`),
 * câu sai quay lại cuối phiên và lưu lỗi/thẻ SM-2 vào `learningStore`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useDeviceSettings, useDeviceSettingsReady } from '../more/deviceSettings';
import { getSpeechPreferences, stopSample, type Dialect } from '../audio/playSample';
import { useUiLanguage } from '../i18n';
import { exerciseMessages, pathFullMessages } from '../i18n/lesson';
import { theme } from '../theme';
import {
  KIND_LABELS,
  buildItem,
  seedOf,
  type ExerciseItem,
  type ExerciseResult,
} from './buildExercise';
import type { ExerciseRef } from './contentData';
import {
  AssembleExerciseView,
  BuildExerciseView,
  ChoiceExerciseView,
  TeachCardView,
  ToneExerciseView,
  SpeakExerciseView,
  StoryExerciseView,
} from './ExerciseViews';
import {
  recordLearningAttempt, listLessonProofReceipts, persistRankedDraft, persistLessonProofReceipt, acknowledgeLessonProofReceipt,
} from './learningStore';
import {
  answerSession,
  currentEntry,
  isCard,
  isComplete,
  startSession,
  summarizeSession,
  type HoldKind,
  type SessionState,
} from './lessonSession';
import { TraceExerciseView } from './TraceExerciseView';
import type { LessonDraftOwner } from './lessonDraftOwner';
import { openLessonProof, type LessonProof, type Ranked, type VerifiedAnswer } from './verifiedProof';

export interface SessionOutcome extends ReturnType<typeof summarizeSession> {
  weakTones: string[];
}

/** Dạng câu cần nghe (nút “Không nghe được lúc này”): truyện nghe, nghe chọn, nghe chọn tranh, mọi bài ghép tiếng (không hiện ảnh nên phải nghe mới làm được). */
export function isListening(item: ExerciseItem): boolean {
  return (
    item.kind === 'story' ||
    item.kind === 'assemble' ||
    (item.kind === 'choice' && /^listen/.test(item.variant))
  );
}

/** Loại câu của nút “không … được lúc này”: nói (đọc câu, thanh điệu) hoặc nghe. */
export function holdKindOf(item: ExerciseItem): HoldKind | null {
  if (item.kind === 'tone' || item.kind === 'speak') return 'speak';
  return isListening(item) ? 'listen' : null;
}

export interface SessionRunnerProps {
  refs: readonly ExerciseRef[];
  seedKey: string;
  title: string;
  pack?: string;
  review?: boolean;
  maxRetries?: number;
  initialState?: SessionState;
  /** Bài học hoặc kiểm tra vượt được tính XP xác thực và chuỗi cùng bạn. */
  ranked?: Ranked;
  draftOwner?: LessonDraftOwner;
  draftKey?: string;
  onStateChange?: (state: SessionState) => void;
  onClose(): void;
  onFinish(outcome: SessionOutcome, finalState: SessionState): void;
}

export function SessionRunner({
  refs,
  seedKey,
  title,
  pack,
  review = false,
  maxRetries,
  initialState,
  ranked,
  draftOwner,
  draftKey,
  onStateChange,
  onClose,
  onFinish,
}: SessionRunnerProps) {
  const tp = pathFullMessages.useT();
  const te = exerciseMessages.useT();
  const lang = useUiLanguage();
  const [state, setState] = useState<SessionState>(
    () => initialState ?? startSession(refs, maxRetries),
  );
  const stateRef=useRef(state);
  stateRef.current=state;
  const active=useRef(true);
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
  const current=()=>active.current&&(!draftOwner||draftOwner.current());
  const [proofReady,setProofReady]=useState(!ranked||review);
  const [dialect, setDialect] = useState<Dialect>();
  const settings = useDeviceSettings();
  const settingsReady = useDeviceSettingsReady();
  useEffect(() => {
    let mounted = true;
    void getSpeechPreferences().then(prefs => { if (mounted) setDialect(prefs.dialect); });
    return () => { mounted = false; };
  }, []);
  const weakTones = useRef(new Set<string>((initialState?.legacyWeakTones ?? []).filter(
    tone => ['ngang', 'huyen', 'sac', 'hoi', 'nga', 'nang'].includes(tone),
  )));
  const finished = useRef(false);
  const submitted = useRef<number | undefined>(undefined);
  const [pictureListen, setPictureListen] = useState<number>();
  const firstAnswers = useRef<VerifiedAnswer[]>([...(initialState?.proofAnswers ?? [])]);
  const proofRun = useRef(initialState?.proofRun);
  const proof = useRef<LessonProof | undefined>(undefined);
  const rankedKind = ranked?.kind;
  const rankedTarget = ranked?.target;
  useEffect(() => {
    if (review || !rankedKind || !rankedTarget || !dialect || proof.current) return;
    if(!draftOwner||!draftKey||draftOwner.kind!=='account'){
      setProofReady(true); return;
    }
    const opened = openLessonProof({
      ranked: {kind:rankedKind,target:rankedTarget}, dialect, refs,
      lessonKey:draftKey, scope:draftOwner, resumed:Boolean(initialState), saved:proofRun.current,
      priorReceipts:listLessonProofReceipts(draftKey,draftOwner),
      onRun:async run=>{
        if(!current())return false;
        const saved=await persistRankedDraft(draftKey,{...stateRef.current,proofRun:run,
          proofAnswers:Array.from(firstAnswers.current,a=>a??null)},draftOwner);
        if(saved&&current()){proofRun.current=run;return true;}
        return false;
      },
      persist: receipt=>persistLessonProofReceipt(receipt,draftOwner),
      acknowledge: receipt=>acknowledgeLessonProofReceipt(receipt,draftOwner),
    });
    proof.current=opened;
    void opened.ready.then(()=>{if(current())setProofReady(true);});
  }, [dialect, rankedKind, rankedTarget, refs, review, draftOwner, draftKey, initialState]);


  const entry = currentEntry(state);

  let questionSlot = 0;
  let firstCount = 0;
  for (const [slot, ref] of refs.entries()) {
    if (!isCard(ref)) {
      firstCount++;
      if (slot < (entry?.slot ?? 0)) questionSlot++;
    }
  }

  const seed = seedOf(seedKey) + questionSlot;
  const item = useMemo<ExerciseItem | null>(() => {
    if (!entry || !dialect) return null;
    try {
      return buildItem(entry.ref, seed, 4, dialect, lang);
    } catch {
      return null;
    }
  }, [dialect, entry, lang, seed]);

  const number = Math.min(questionSlot + 1, Math.max(1, firstCount));
  const retry = Boolean(entry && entry.attempt > 1);
  const kind = item ? holdKindOf(item) ?? (pictureListen === state.pos ? 'listen' : null) : null;
  const held = Boolean(kind && state.off.includes(kind));
  const disabled = kind === 'listen' ? !settings.listening : kind === 'speak' && !settings.speaking;
  const autoSkip = settingsReady && (disabled || held);

  const advance = (
    r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped' | 'storyScore'> & {
      hold?: HoldKind;
    },
  ) => {
    if (!current() || !proofReady || submitted.current === state.pos) return;
    submitted.current = state.pos;
    stopSample();
    const answered = answerSession(state, r);
    const next: SessionState = {
      ...answered,
      ...(state.legacyWeakTones === undefined ? {} : { legacyWeakTones: [...weakTones.current] }),
      ...(ranked ? { proofAnswers: Array.from(firstAnswers.current, a => a ?? null), proofRun: proofRun.current } : {}),
    };
    setState(next);
    onStateChange?.(next);
    if (next.done && !finished.current) {
      finished.current = true;
      // Còn câu để dành thì bài chưa xong: vào lại làm nốt rồi mới nộp.
      const report=()=>{if(current())onFinish({ ...summarizeSession(next), weakTones: [...weakTones.current] },next);};
      if(isComplete(next)&&proof.current)void proof.current.finish(firstAnswers.current).then(report);
      else report();
    }
  };

  useEffect(() => {
    if (!current() || !proofReady || !entry || !dialect || !settingsReady || (item && !autoSkip)) return;
    advance({ key: entry.key, correct: false, skipped: true, hold: disabled ? undefined : kind ?? undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSkip, dialect, item, settingsReady, state.pos, proofReady]);

  const onDone = (r: ExerciseResult) => {
    if (!current() || !proofReady || !entry || !item || r.key !== entry.key || submitted.current === state.pos) return;
    if (!retry) firstAnswers.current[entry.slot] ??= r.selectedStory ?? r.selected;
    if (isCard(entry.ref) || retry || r.skipped) {
      advance(r);
      return;
    }
    if (!r.correct && r.tone) weakTones.current.add(r.tone);
    recordLearningAttempt({
      skill: entry.ref.type,
      itemRef: `path:${r.key}`,
      mistakeKey: r.key,
      front: r.front ?? ((item.kind === 'choice' && item.display) || (item as Exclude<ExerciseItem, { kind: 'teach' }>).prompt),
      back: r.answer,
      correct: r.correct,
      quality: r.quality,
      score: r.score,
      tone: r.tone,
    });
    advance(r);
  };

  const progressRatio = state.pos / Math.max(1, state.queue.length);
  const itemKind = item
    ? item.kind === 'choice'
      ? item.variant
      : item.kind
    : 'teach';
  const introChoice = itemKind === 'pickImage' || itemKind === 'listenPick';
  const label =
    entry && isCard(entry.ref)
      ? title
      : `${title} · ${tp('itemOf', { i: number, n: firstCount })}`;
  const kindKey = `kind.${itemKind}` as Parameters<typeof te>[0];
  const eyebrowText = (
    introChoice
      ? label
      : [te(kindKey) ?? KIND_LABELS[itemKind] ?? itemKind, label].filter(Boolean).join(' · ')
  ).toUpperCase();

  return (
    <View style={styles.paper}>
      <View style={[styles.qTop, item?.kind === 'assemble' && styles.assembleTop]}>
        <Pressable
          testID="lesson-close"
          accessibilityRole="button"
          accessibilityLabel={tp('close')}
          onPress={onClose}
          style={({ pressed }) => [
            styles.closeBtn,
            pressed && styles.closeBtnPressed,
          ]}
        >
          <Text style={styles.closeIcon}>←</Text>
        </Pressable>

        <View
          accessibilityRole="progressbar"
          accessibilityLabel={tp('progress')}
          accessibilityValue={{
            min: 0,
            max: state.queue.length,
            now: state.pos,
          }}
          style={styles.meter}
        >
          <View
            style={[
              styles.meterFill,
              { width: `${Math.max(0, Math.min(100, progressRatio * 100))}%` },
            ]}
          />
        </View>

        <Text style={styles.counter}>
          {retry ? tp('retry') : `${firstCount ? number : state.pos + 1} / ${firstCount || state.queue.length}`}
        </Text>
      </View>

      {item && entry && settingsReady && proofReady && !autoSkip ? (
        <View style={[styles.ex, item.kind === 'assemble' && styles.assembleEx]}>
          <Text style={styles.eyebrow}>{eyebrowText}</Text>

          {item.kind === 'teach' && (
            <TeachCardView key={state.pos} pack={pack} item={item} onDone={onDone} />
          )}
          {item.kind === 'trace' && (
            <TraceExerciseView key={state.pos} item={item} onDone={onDone} />
          )}
          {item.kind === 'choice' && (
            <ChoiceExerciseView
              pack={pack}
              key={state.pos}
              item={item}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
              onListenFallback={fallback => setPictureListen(current => fallback ? state.pos : current === state.pos ? undefined : current)}
              onSkip={() =>
                advance({
                  key: entry.key,
                  correct: false,
                  skipped: true,
                  hold: kind ?? 'listen',
                })
              }
            />
          )}
          {item.kind === 'tone' && (
            <ToneExerciseView
              pack={pack}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              key={state.pos}
              item={item}
              xpTone={retry ? undefined : clip => proof.current?.tone(questionSlot, clip)}
              onDone={onDone}
              onSkip={() =>
                advance({
                  key: entry.key,
                  correct: false,
                  skipped: true,
                  hold: 'speak',
                })
              }
            />
          )}
          {item.kind === 'assemble' && (
            <AssembleExerciseView
              pack={pack}
              key={state.pos}
              item={item}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
              onSkip={() =>
                advance({
                  key: entry.key,
                  correct: false,
                  skipped: true,
                  hold: 'listen',
                })
              }
            />
          )}
          {item.kind === 'build' && (
            <BuildExerciseView
              key={state.pos}
              item={item}
              seed={seed}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
            />
          )}
          {item.kind === 'speak' && (
            <SpeakExerciseView key={state.pos} item={item} pack={pack} onDone={onDone}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              xpSpeak={retry ? undefined : () => proof.current?.speak(questionSlot)}
              onSkip={why => advance({ key: entry.key, correct: false, skipped: true,
                hold: why === 'unavailable' ? undefined : 'speak' })} />
          )}
          {item.kind === 'story' && (
            <StoryExerciseView
              key={state.pos}
              item={item}
              pack={pack}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
              onSkip={() => advance({ key: entry.key, correct: false, skipped: true, hold: 'listen' })}
            />
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  paper: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderTopWidth: 4,
    borderTopColor: theme.colors.accentText,
    borderRadius: theme.radius.lg,
    padding: 13,
  },
  qTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 21,
  },
  assembleTop: { marginBottom: 12 },
  closeBtn: {
    minWidth: 44,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  closeIcon: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  meter: {
    flex: 1,
    height: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 20,
    backgroundColor: theme.colors.accentText,
  },
  counter: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
  },
  ex: {
    gap: 12,
  },
  assembleEx: { gap: 8 },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
});
