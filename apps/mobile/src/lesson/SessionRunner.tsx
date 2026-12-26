/**
 * Bộ chạy một phiên bài tập (khớp `apps/mfe-path/src/session/SessionRunner.tsx`):
 * thanh tiến độ trên cùng, nút quay lại, bộ đếm `1 / 6` (hoặc `Làm lại`),
 * câu sai quay lại cuối phiên và lưu lỗi/thẻ SM-2 vào `learningStore`.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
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
  UnsupportedExerciseView,
} from './ExerciseViews';
import {
  addCard,
  clearMistake,
  getLearningState,
  recordMistake,
  recordTone,
  reviewCard,
} from './learningStore';
import {
  answerSession,
  currentEntry,
  startSession,
  summarizeSession,
  type HoldKind,
  type SessionState,
} from './lessonSession';

export interface SessionOutcome extends ReturnType<typeof summarizeSession> {
  weakTones: string[];
}

function holdKindOf(item: ExerciseItem): HoldKind | null {
  if (item.kind === 'tone') return 'speak';
  if (item.kind === 'unsupported') {
    return item.originalType === 'speak' ? 'speak' : 'listen';
  }
  if (
    item.kind === 'choice' &&
    (item.variant === 'listen' ||
      item.variant === 'listenPick' ||
      item.variant === 'pickImage')
  ) {
    return 'listen';
  }
  return null;
}

export interface SessionRunnerProps {
  refs: readonly ExerciseRef[];
  seedKey: string;
  title: string;
  review?: boolean;
  maxRetries?: number;
  initialState?: SessionState;
  onStateChange?: (state: SessionState) => void;
  onClose(): void;
  onFinish(outcome: SessionOutcome, finalState: SessionState): void;
}

export function SessionRunner({
  refs,
  seedKey,
  title,
  review = false,
  maxRetries,
  initialState,
  onStateChange,
  onClose,
  onFinish,
}: SessionRunnerProps) {
  const [state, setState] = useState<SessionState>(
    () => initialState ?? startSession(refs, maxRetries),
  );
  const weakTones = useRef(new Set<string>());
  const finished = useRef(false);

  const entry = currentEntry(state);

  let questionSlot = 0;
  let firstCount = 0;
  for (const [slot, ref] of refs.entries()) {
    if (ref.type !== 'teach') {
      firstCount++;
      if (slot < (entry?.slot ?? 0)) questionSlot++;
    }
  }

  const seed = seedOf(seedKey) + questionSlot;
  const item = useMemo<ExerciseItem | null>(() => {
    if (!entry) return null;
    try {
      return buildItem(entry.ref, seed);
    } catch {
      return null;
    }
  }, [entry, seed]);

  const number = Math.min(questionSlot + 1, Math.max(1, firstCount));
  const retry = Boolean(entry && entry.attempt > 1);
  const kind = item ? holdKindOf(item) : null;
  const held = Boolean(kind && state.off.includes(kind));

  const advance = (
    r: Pick<ExerciseResult, 'key' | 'correct' | 'skipped'> & {
      hold?: HoldKind;
    },
  ) => {
    const next = answerSession(state, r);
    setState(next);
    onStateChange?.(next);
    if (next.done && !finished.current) {
      finished.current = true;
      onFinish(
        { ...summarizeSession(next), weakTones: [...weakTones.current] },
        next,
      );
    }
  };

  useEffect(() => {
    if (!held || !entry || !kind) return;
    advance({ key: entry.key, correct: false, skipped: true, hold: kind });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [held, state.pos]);

  const onDone = (r: ExerciseResult) => {
    if (!entry || !item || r.key !== entry.key) return;
    if (entry.ref.type === 'teach' || retry || r.skipped) {
      advance(r);
      return;
    }
    const itemRef = `path:${r.key}`;
    if (r.tone && typeof r.score === 'number') {
      recordTone(r.tone, r.score);
    }
    if (!r.correct) {
      if (r.tone) weakTones.current.add(r.tone);
      recordMistake(r.key);
      const prompt =
        item.kind === 'teach' ? item.text : item.prompt;
      const front =
        r.front ??
        ((item.kind === 'choice' && item.display) || prompt);
      addCard({
        itemRef,
        front,
        back: r.answer,
        source: entry.ref.type,
      });
    } else {
      clearMistake(r.key);
    }
    if (getLearningState().srs[itemRef]) {
      reviewCard(itemRef, r.quality);
    }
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
    entry?.ref.type === 'teach'
      ? title
      : `${title} · Câu ${number}/${firstCount}`;
  const eyebrowText = (
    introChoice
      ? label
      : [KIND_LABELS[itemKind] ?? itemKind, label].filter(Boolean).join(' · ')
  ).toUpperCase();

  return (
    <View style={styles.paper}>
      <View style={styles.qTop}>
        <Pressable
          testID="lesson-close"
          accessibilityRole="button"
          accessibilityLabel="Đóng bài học"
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
          accessibilityLabel="Tiến độ bài học"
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
          {retry ? 'Làm lại' : `${number} / ${Math.max(1, firstCount)}`}
        </Text>
      </View>

      {item && entry && !held ? (
        <View style={styles.ex}>
          <Text style={styles.eyebrow}>{eyebrowText}</Text>

          {item.kind === 'teach' && (
            <TeachCardView key={state.pos} item={item} onDone={onDone} />
          )}
          {item.kind === 'choice' && (
            <ChoiceExerciseView
              key={state.pos}
              item={item}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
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
              key={state.pos}
              item={item}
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
              key={state.pos}
              item={item}
              retryAtEnd={!review && state.maxRetries ? entry.attempt <= state.maxRetries : undefined}
              onDone={onDone}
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
          {item.kind === 'unsupported' && (
            <UnsupportedExerciseView
              key={state.pos}
              item={item}
              onSkip={() =>
                advance({
                  key: entry.key,
                  correct: false,
                  skipped: true,
                  hold: item.originalType === 'speak' ? 'speak' : 'listen',
                })
              }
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
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
});
