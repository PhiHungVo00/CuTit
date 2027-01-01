/**
 * Tình huống rẽ nhánh cuối unit (`lesson.roleplay`) — khớp web:
 * - `apps/mfe-path/src/screens/LessonDialogue.tsx`
 * - `packages/exercises/src/dialogue/DialogueRunner.tsx`
 * Chạy hoàn toàn offline bằng dữ liệu `packages/content` và bộ máy `packages/exercises/src/dialogue/engine.ts`.
 */
import { useEffect, useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { localizeText, type Dialogue, type DialogueNode } from './contentData';

import { playSfx } from '../audio/appAudio';
import { getSpeechPreferences, playSample, stopSample, type Dialect } from '../audio/playSample';
import { useUiLanguage } from '../i18n';
import { exerciseMessages, pathFullMessages } from '../i18n/lesson';
import { theme } from '../theme';
import { SpeakerIcon } from './LessonIcons';
import type { SessionOutcome } from './SessionRunner';

/** Chép thuần từ `packages/exercises/src/dialogue/engine.ts` để tránh phụ thuộc gói `@vietlearning/content` trong tsconfig RN. */
interface StepResult {
  next: string;
  honorificOk: boolean;
  graded: boolean;
}

function findNode(d: Dialogue, nodeId: string): DialogueNode {
  const n = d.nodes.find(x => x.id === nodeId);
  if (!n) throw new Error(`Không có nút "${nodeId}" trong tình huống ${d.id}`);
  return n;
}

function runStep(d: Dialogue, nodeId: string, optionIndex: number): StepResult {
  const node = findNode(d, nodeId);
  const opt = node.options[optionIndex];
  if (!opt) throw new Error(`Nút "${nodeId}" không có lựa chọn số ${optionIndex}`);
  if (!node.a6) return { next: opt.next, honorificOk: true, graded: false };
  const honorificOk = opt.a6?.speaker === node.a6.speaker && opt.a6?.listener === node.a6.listener;
  return { next: opt.next, honorificOk, graded: true };
}

function scoreRun(steps: readonly Pick<StepResult, 'honorificOk' | 'graded'>[]) {
  const graded = steps.filter(s => s.graded);
  const ok = graded.filter(s => s.honorificOk).length;
  return { total: graded.length, ok, honorificScore: graded.length ? ok / graded.length : 1 };
}

const cutitPortrait = require('../assets/cutit/cutit-chan-dung.webp');
const cutitCelebrate = require('../assets/cutit/cutit-an-mung.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitPraise = require('../assets/cutit/cutit-dong-vien.webp');

const isRight = (result: StepResult) => result.honorificOk && result.next !== 'end-retry';

function ListenButton({ text, label, pack, testID }: { text: string; label: string; pack?: string; testID: string }) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        stopSample();
        void playSample(text, { pack });
      }}
      style={({ pressed }) => [styles.listenBtn, pressed && styles.pressed]}
    >
      <SpeakerIcon size={20} color={theme.colors.ink} />
    </Pressable>
  );
}

export interface LessonDialogueProps {
  dialogue: Dialogue;
  pack?: string;
  onClose(): void;
  onDone(outcome: SessionOutcome): void;
  onPractice?(aiScenarioId: string): void;
  onSeeSummary?: () => void;
  onFeedbackLayout?: () => void;
}

export function LessonDialogue({
  dialogue,
  pack,
  onClose,
  onDone,
  onPractice,
  onSeeSummary,
  onFeedbackLayout,
}: LessonDialogueProps) {
  const te = exerciseMessages.useT();
  const tp = pathFullMessages.useT();
  const lang = useUiLanguage();
  const en = lang === 'en';
  const [dialect, setDialect] = useState<Dialect>('north');
  const [nodeId, setNodeId] = useState(dialogue.start);
  const [pending, setPending] = useState<{ index: number; result: StepResult } | null>(null);
  const [steps, setSteps] = useState<StepResult[]>([]);
  const [end, setEnd] = useState<'end-ok' | 'end-retry' | null>(null);

  useEffect(() => {
    let mounted = true;
    void getSpeechPreferences().then(prefs => {
      if (mounted) setDialect(prefs.dialect);
    });
    return () => {
      mounted = false;
      stopSample();
    };
  }, []);

  const node = findNode(dialogue, nodeId);
  const score = scoreRun(steps);

  const choose = (index: number, result: StepResult) => {
    stopSample();
    setSteps(prev => [...prev, result]);
    setPending({ index, result });
  };

  const advance = (r: StepResult) => {
    stopSample();
    setPending(null);
    if (r.next === 'end-ok') {
      setEnd('end-ok');
      playSfx('hoan_thanh');
      const total = 10;
      const firstTryCorrect = Math.round(score.honorificScore * total);
      onDone({
        total,
        firstTryCorrect,
        accuracy: score.honorificScore,
        skipped: 0,
        pending: 0,
        pendingSpeak: 0,
        mistakes: [],
        weakTones: [],
      });
    } else if (r.next === 'end-retry') {
      setEnd('end-retry');
    } else {
      setNodeId(r.next);
    }
  };

  const restart = () => {
    stopSample();
    setNodeId(dialogue.start);
    setSteps([]);
    setPending(null);
    setEnd(null);
  };

  const practiceNode = onPractice ? (
    <View style={styles.practiceBlock}>
      <Pressable
        testID="dialogue-practice"
        accessibilityRole="button"
        onPress={() => {
          stopSample();
          onPractice(dialogue.aiScenarioId);
        }}
        style={({ pressed }) => [styles.quietBtn, pressed && styles.pressed]}
      >
        <Text style={styles.quietText}>{te('dlgPractice')}</Text>
      </Pressable>
      <Text style={styles.practiceHint}>{te('dlgPracticeHint')}</Text>
    </View>
  ) : null;

  let content = null;
  if (end === 'end-ok') {
    content = (
      <View testID="dialogue-end-ok" style={styles.endBox}>
        <Image source={cutitCelebrate} style={styles.endMascot} resizeMode="contain" />
        <Text accessibilityRole="header" style={styles.endTitle}>{te('dlgDoneTitle')}</Text>
        {score.total > 0 ? (
          <Text style={styles.endBody}>{te('dlgDoneScore', { ok: score.ok, total: score.total })}</Text>
        ) : null}
        {practiceNode}
      </View>
    );
  } else if (end === 'end-retry') {
    content = (
      <View testID="dialogue-end-retry" style={styles.endBox}>
        <Image source={cutitThink} style={styles.endMascot} resizeMode="contain" />
        <Text accessibilityRole="header" style={styles.endTitle}>{te('dlgRetryTitle')}</Text>
        <Text style={styles.endBody}>{te('dlgRetryBody')}</Text>
        <Pressable
          testID="dialogue-retry"
          accessibilityRole="button"
          onPress={restart}
          style={styles.ctaEdge}
        >
          {({ pressed }) => (
            <View style={[styles.ctaInner, pressed && styles.pressed]}>
              <Text style={styles.ctaText}>{te('dlgRetry')}</Text>
            </View>
          )}
        </Pressable>
        {practiceNode}
      </View>
    );
  } else {
    const sceneText = localizeText(node.cutit, dialect);
    const options = node.options.map((option, index) => ({
      text: localizeText(option.text, dialect),
      textEn: option.textEn,
      result: runStep(dialogue, nodeId, index),
    }));
    const correct = pending !== null && isRight(pending.result);
    let feedback: string | undefined;
    if (pending) {
      if (node.a6 && !pending.result.honorificOk) {
        feedback = te('dlgHonorFix', { speaker: node.a6.speaker, listener: node.a6.listener });
      } else if (correct) {
        feedback = te(pending.result.graded ? 'dlgHonorOk' : 'right');
      } else {
        feedback = te('wrong', { answer: options.find(option => isRight(option.result))?.text ?? '' });
      }
    }

    content = (
      <View style={styles.body}>
        <View style={styles.sceneBox}>
          <Image source={cutitPortrait} style={styles.avatar} resizeMode="contain" />
          <View style={styles.sceneTextWrap}>
            <Text style={styles.sceneText}>{sceneText}</Text>
            {en && node.cutitEn ? <Text style={styles.sceneEn}>{node.cutitEn}</Text> : null}
          </View>
          <ListenButton
            testID="dialogue-listen"
            text={sceneText}
            label={te('listenSentence')}
            pack={pack}
          />
        </View>

        <View accessibilityLabel={te('dlgChoose')} style={styles.choices}>
          {options.map(({ text, textEn, result }, index) => {
            const letter = String.fromCharCode(65 + index);
            const selected = pending?.index === index;
            const mark = pending ? (isRight(result) ? 'right' : selected ? 'wrong' : undefined) : undefined;
            return (
              <View key={`${nodeId}-${index}`} style={styles.choiceRow}>
                <Pressable
                  testID={`dialogue-opt-${index}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected, disabled: pending !== null }}
                  disabled={pending !== null}
                  onPress={() => choose(index, result)}
                  style={[
                    styles.choice,
                    mark === 'right' && styles.choiceRight,
                    mark === 'wrong' && styles.choiceWrong,
                  ]}
                >
                  <View style={styles.letter}>
                    <Text style={styles.letterText}>{letter}</Text>
                  </View>
                  <View style={styles.choiceTextWrap}>
                    <Text style={[styles.choiceText, mark === 'right' && styles.rightText, mark === 'wrong' && styles.wrongText]}>
                      {text}
                    </Text>
                    {en && textEn ? <Text style={styles.choiceEn}>{textEn}</Text> : null}
                  </View>
                </Pressable>
              <ListenButton testID={`dialogue-listen-${index}`} text={text} label={te('storyLine', { i: letter })} pack={pack} />
              </View>
            );
          })}
        </View>

        {pending && feedback ? (
          <View
            testID="dialogue-feedback"
            onLayout={onFeedbackLayout}
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
            style={[styles.feedback, !correct && styles.feedbackWrong]}
          >
            <View style={styles.reaction}>
              <Image source={correct ? cutitPraise : cutitThink} style={styles.mascot} resizeMode="contain" />
              <Text style={[styles.feedbackText, !correct && styles.wrongText]}>{feedback}</Text>
            </View>
            <Pressable
              testID="dialogue-next"
              accessibilityRole="button"
              onPress={() => advance(pending.result)}
              style={styles.ctaEdge}
            >
              {({ pressed }) => (
                <View style={[styles.ctaInner, pressed && styles.pressed]}>
                  <Text style={styles.ctaText}>{te('dlgNext')}</Text>
                </View>
              )}
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.paper}>
      <View style={styles.topRow}>
        <Pressable
          testID="lesson-close"
          accessibilityRole="button"
          accessibilityLabel={tp('close')}
          onPress={onClose}
          style={({ pressed }) => [styles.closeBtn, pressed && styles.pressed]}
        >
          <Text style={styles.closeIcon}>←</Text>
        </Pressable>
      </View>

      {content}

      {onSeeSummary ? (
        <Pressable
          testID="dialogue-see-summary"
          accessibilityRole="button"
          onPress={onSeeSummary}
          style={[styles.ctaEdge, styles.summaryBtn]}
        >
          {({ pressed }) => (
            <View style={[styles.ctaInner, pressed && styles.pressed]}>
              <Text style={styles.ctaText}>{tp('seeSummary')}</Text>
            </View>
          )}
        </Pressable>
      ) : null}

      {!dialogue.reviewed ? <Text style={styles.draft}>{tp('draftContent')}</Text> : null}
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
    gap: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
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
  closeIcon: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    color: theme.colors.ink,
  },
  body: {
    gap: 12,
  },
  sceneBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 16,
    backgroundColor: theme.colors.surface2,
    padding: 12,
  },
  avatar: {
    width: 56,
    height: 56,
    flexShrink: 0,
  },
  sceneTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  sceneText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  sceneEn: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  listenBtn: {
    width: 44,
    height: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  choices: {
    gap: 8,
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  choice: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  choiceRight: {
    backgroundColor: theme.colors.accentSoft,
    borderColor: theme.colors.accentText,
  },
  choiceWrong: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerInk,
  },
  letter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  letterText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    color: theme.colors.ink,
  },
  choiceTextWrap: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  choiceText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  choiceEn: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  rightText: {
    color: theme.colors.heading,
  },
  wrongText: {
    color: theme.colors.dangerInk,
  },
  feedback: {
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.accentSoft,
    padding: 12,
    gap: 10,
  },
  feedbackWrong: {
    backgroundColor: theme.colors.dangerSoft,
  },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  mascot: {
    width: 48,
    height: 48,
    flexShrink: 0,
  },
  feedbackText: {
    flex: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.heading,
  },
  endBox: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
  },
  endMascot: {
    width: 96,
    height: 96,
  },
  endTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: theme.colors.heading,
    textAlign: 'center',
  },
  endBody: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  practiceBlock: {
    width: '100%',
    gap: 4,
    marginTop: 4,
  },
  practiceHint: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  ctaEdge: {
    width: '100%',
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaInner: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.accentInk,
  },
  quietBtn: {
    width: '100%',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.ink,
  },
  summaryBtn: {
    marginTop: 4,
  },
  draft: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    fontStyle: 'italic',
    textAlign: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
});
