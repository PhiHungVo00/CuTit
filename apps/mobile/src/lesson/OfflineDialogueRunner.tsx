/** React Native counterpart of packages/exercises/src/dialogue/DialogueRunner.tsx. */
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Dialogue } from '../../../../packages/content/src/course/dialogues';
import { localizeText } from '../../../../packages/content/src/dialects/dialectMap';
import { findNode, runStep, scoreRun } from '../../../../packages/exercises/src/dialogue/engine';
import { getCachedSpeechPreferences, getSpeechPreferences, subscribeSpeechPreferences } from '../audio/playSample';
import { playDialogueSpeech, stopDialogueSpeech } from '../audio/offlineDialogueAudio';
import { exerciseMessages, pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { appAlert } from '../ui/appAlert';
import { theme } from '../theme';
import { SpeakerIcon } from './LessonIcons';
import {
  advanceDialogue, chooseDialogueOption, dialogueSessionOutcome, dialogueStepCorrect, startDialogue,
} from './dialogueLesson';
import type { SessionOutcome } from './SessionRunner';

const portrait = require('../assets/cutit/cutit-chan-dung.webp');
const happy = require('../assets/cutit/cutit-an-mung.webp');
const think = require('../assets/cutit/cutit-suy-nghi.webp');
const praise = require('../assets/cutit/cutit-dong-vien.webp');

/** Structural subset of the authenticated, terminal LessonDraftOwner scope. */
export interface DialogueOwner { signal: AbortSignal; current(): boolean }

export interface OfflineDialogueRunnerProps {
  dialogue: Dialogue;
  owner: DialogueOwner;
  // Parent rechecks exact owner and commits the real local lesson completion.
  // A rejected/stale completion MUST NOT render a successful result.
  onDone(outcome: SessionOutcome): boolean;
  onClose(): void;
  onSeeSummary?: () => void;
  onPractice?: (scenarioId: string) => void;
  onRevealFeedback?: () => void;
}

function QuietAction({ label, onPress, testID, wide = false }: {
  label: string; onPress(): void; testID: string; wide?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
      onPress={onPress} style={[styles.quiet, wide && styles.full]}>
      <Text style={styles.quietText}>{label}</Text>
    </Pressable>
  );
}

function PrimaryAction({ label, onPress, testID }: { label: string; onPress(): void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
      onPress={onPress} style={styles.primaryEdge}>
      {({ pressed }) => <View style={[styles.primary, pressed && styles.primaryPressed]}>
        <Text style={styles.primaryText}>{label}</Text>
      </View>}
    </Pressable>
  );
}

function ListenButton({ label, onPress, testID }: { label: string; onPress(): void; testID: string }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} testID={testID}
      onPress={onPress} style={styles.listen}>
      <SpeakerIcon size={20} color={theme.colors.ink} />
    </Pressable>
  );
}

export function OfflineDialogueRunner({
  dialogue, owner, onDone, onClose, onSeeSummary, onPractice, onRevealFeedback,
}: OfflineDialogueRunnerProps) {
  const t = exerciseMessages.useT();
  const tp = pathFullMessages.useT();
  const en = useUiLanguage() === 'en';
  const [prefs, setPrefs] = useState(getCachedSpeechPreferences);
  const [run, setRun] = useState(() => startDialogue(dialogue));
  const runRef = useRef(run);
  const mounted = useRef(true);
  const captured = useRef({ owner, dialogue });
  const latest = useRef({ owner, dialogue });
  latest.current = { owner, dialogue };
  const navigating = useRef(false);
  const audioOwner = useRef({}).current;
  const current = () => mounted.current && captured.current.owner === owner &&
    captured.current.dialogue === dialogue && latest.current.owner === owner && latest.current.dialogue === dialogue &&
    dialogue.reviewed && !owner.signal.aborted && owner.current();

  useEffect(() => {
    mounted.current = true;
    const invalidated = () => {
      stopDialogueSpeech(audioOwner);
      // This mount is terminal after owner/content invalidation.
      runRef.current = null;
      if (mounted.current) setRun(null);
    };
    owner.signal.addEventListener('abort', invalidated);
    if (owner.signal.aborted) invalidated();
    const update = () => {
      void getSpeechPreferences().then(value => { if (mounted.current && !owner.signal.aborted) setPrefs(value); });
    };
    update();
    const off = subscribeSpeechPreferences(update);
    return () => {
      mounted.current = false;
      owner.signal.removeEventListener('abort', invalidated);
      off();
      stopDialogueSpeech(audioOwner);
    };
    // Capture one terminal session; parent remounts for a different lesson/owner.
  }, [audioOwner, owner]);

  if (!run || !current()) return null;
  const updateRun = (next: typeof runRef.current) => {
    runRef.current = next; // synchronous double-tap/stale-node fence
    setRun(next);
  };
  const close = () => {
    if (!current() || navigating.current) return;
    navigating.current = true;
    stopDialogueSpeech(audioOwner);
    updateRun(null);
    onClose();
  };
  const listen = (text: string) => {
    if (!current() || runRef.current !== run) return;
    void playDialogueSpeech(audioOwner, text, prefs.speed).then(status => {
      if (status !== 'unavailable' || !current() || runRef.current !== run) return;
      // Same truthful device-audio failure copy used elsewhere, no cloud fallback.
      appAlert(en ? 'Could not play audio' : 'Chưa phát được âm thanh',
        en ? 'Try again or check Vietnamese voices on this device.' : 'Hãy thử lại hoặc kiểm tra giọng tiếng Việt trên thiết bị.');
    });
  };
  const choose = (index: number) => {
    if (!current() || runRef.current !== run) return;
    const next = chooseDialogueOption(dialogue, run, index);
    if (!next) return;
    stopDialogueSpeech(audioOwner);
    updateRun(next);
  };
  const advance = () => {
    if (!current() || runRef.current !== run) return;
    const next = advanceDialogue(run);
    if (!next) return;
    stopDialogueSpeech(audioOwner);
    // Lock the transition before parent completion (synchronous UI event race).
    runRef.current = next;
    if (next.end === 'end-ok') {
      const outcome = dialogueSessionOutcome(dialogue, next);
      let saved = false;
      if (outcome && current()) {
        try { saved = onDone(outcome); } catch { /* No fabricated completion. */ }
      }
      if (!saved || !current()) {
        updateRun(null);
        if (current()) onClose();
        return;
      }
    }
    setRun(next);
  };
  const restart = () => {
    if (!current() || runRef.current !== run || run.end !== 'end-retry' || navigating.current) return;
    stopDialogueSpeech(audioOwner);
    updateRun(startDialogue(dialogue));
  };
  const practice = onPractice && (
    <View style={styles.practice}>
      <QuietAction label={t('dlgPractice')} wide testID="dialogue-practice" onPress={() => {
        if (!current() || runRef.current !== run || !run.end || navigating.current) return;
        navigating.current = true;
        stopDialogueSpeech(audioOwner);
        // Separate AI practice ONLY; never a lesson completion or a lessonId.
        onPractice(dialogue.aiScenarioId);
      }} />
      <Text style={styles.caption}>{t('dlgPracticeHint')}</Text>
    </View>
  );
  const back = (
    <Pressable testID="dialogue-close" accessibilityRole="button" accessibilityLabel={tp('close')}
      onPress={close} style={styles.back}>
      <Text style={styles.quietText}>←</Text>
    </Pressable>
  );

  if (run.end === 'end-ok') {
    const score = scoreRun(run.steps);
    return (
      <View style={styles.card}>
        {back}
        <View style={styles.terminal}>
          <Image source={happy} resizeMode="contain" style={styles.terminalMascot} accessibilityIgnoresInvertColors />
          <Text accessibilityRole="header" style={styles.title}>{t('dlgDoneTitle')}</Text>
          {score.total > 0 && <Text style={styles.terminalBody}>
            {t('dlgDoneScore', { ok: score.ok, total: score.total })}
          </Text>}
          {practice}
        </View>
        {onSeeSummary && <PrimaryAction label={tp('seeSummary')} testID="dialogue-summary" onPress={() => {
          if (!current() || runRef.current !== run || run.end !== 'end-ok' || navigating.current) return;
          navigating.current = true;
          stopDialogueSpeech(audioOwner);
          onSeeSummary();
        }} />}
      </View>
    );
  }

  if (run.end === 'end-retry') {
    return (
      <View style={styles.card}>
        {back}
        <View style={styles.terminal}>
          <Image source={think} resizeMode="contain" style={styles.terminalMascot} accessibilityIgnoresInvertColors />
          <Text accessibilityRole="header" style={styles.title}>{t('dlgRetryTitle')}</Text>
          <Text style={styles.terminalBody}>{t('dlgRetryBody')}</Text>
          <PrimaryAction label={t('dlgRetry')} testID="dialogue-retry" onPress={restart} />
          {practice}
        </View>
      </View>
    );
  }

  // Current node and marks come from the real shared A6 engine.
  const node = findNode(dialogue, run.nodeId);
  const sceneText = localizeText(node.cutit, prefs.dialect);
  const choices = node.options.map((option, index) => ({
    text: localizeText(option.text, prefs.dialect), textEn: option.textEn,
    result: runStep(dialogue, run.nodeId, index),
  }));
  const correct = run.pending !== null && dialogueStepCorrect(run.pending.result);
  const feedback = !run.pending ? undefined : node.a6 && !run.pending.result.honorificOk
    ? t('dlgHonorFix', { speaker: node.a6.speaker, listener: node.a6.listener })
    : correct ? t(run.pending.result.graded ? 'dlgHonorOk' : 'right')
      : t('wrong', { answer: choices.find(choice => dialogueStepCorrect(choice.result))?.text ?? '' });

  return (
    <View style={styles.card}>
      {back}
      <View style={styles.scene}>
        <Image source={portrait} resizeMode="contain" style={styles.portrait} accessibilityIgnoresInvertColors />
        <View style={styles.textColumn}>
          <Text style={styles.sceneText} accessibilityLanguage="vi-VN">{sceneText}</Text>
          {en && <Text style={styles.translation} accessibilityLanguage="en">{node.cutitEn}</Text>}
        </View>
        <ListenButton label={t('listenSentence')} testID="dialogue-listen-scene" onPress={() => listen(sceneText)} />
      </View>
      <View accessibilityLabel={t('dlgChoose')} style={styles.choices}>
        {choices.map(({ text, textEn, result }, index) => {
          const letter = String.fromCharCode(65 + index);
          const selected = run.pending?.index === index;
          const right = run.pending !== null && dialogueStepCorrect(result);
          const wrong = !!run.pending && selected && !right;
          return (
            <View key={`${run.nodeId}-${index}`} style={styles.optionRow}>
              <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!run.pending, selected }}
                disabled={!!run.pending} testID={`dialogue-choice-${index}`} onPress={() => choose(index)}
                style={[styles.choice, right && styles.choiceRight, wrong && styles.choiceWrong]}>
                <View style={[styles.letter, right && styles.letterRight, wrong && styles.letterWrong]}>
                  <Text style={styles.letterText}>{letter}</Text>
                </View>
                <View style={styles.textColumn}>
                  <Text style={styles.optionText} accessibilityLanguage="vi-VN">{text}</Text>
                  {en && <Text style={styles.translation} accessibilityLanguage="en">{textEn}</Text>}
                </View>
              </Pressable>
              <ListenButton label={t('storyLine', { i: letter })} testID={`dialogue-listen-${index}`}
                onPress={() => listen(text)} />
            </View>
          );
        })}
      </View>
      {run.pending && (
        <View accessibilityRole="alert" accessibilityLiveRegion="polite"
          onLayout={() => { if (current() && runRef.current === run) onRevealFeedback?.(); }}
          style={[styles.feedback, !correct && styles.feedbackWrong]}>
          <View style={styles.reaction}>
            <Image source={correct ? praise : think} resizeMode="contain" style={styles.reactionMascot}
              accessibilityLabel={t(correct ? 'mascotPraise' : 'mascotCoach')} />
            <Text style={[styles.feedbackText, !correct && styles.feedbackWrongText]}>{feedback}</Text>
          </View>
          <PrimaryAction label={t('dlgNext')} testID="dialogue-next" onPress={advance} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: theme.colors.surface, borderColor: theme.colors.line, borderWidth: 1,
    borderRadius: theme.radius.lg, padding: 13, gap: 12 },
  back: { minWidth: 48, minHeight: 48, alignSelf: 'flex-start', alignItems: 'center',
    justifyContent: 'center', borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.line },
  quiet: { minHeight: 48, borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  quietText: { fontFamily: theme.fonts.display, color: theme.colors.accentText, fontSize: 16, textAlign: 'center' },
  full: { width: '100%' },
  scene: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: theme.colors.surface2,
    borderRadius: 16, padding: 12 },
  portrait: { width: 56, height: 56, flexShrink: 0 },
  textColumn: { flex: 1, minWidth: 0, gap: 3 },
  sceneText: { fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, color: theme.colors.ink },
  optionText: { fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 22, color: theme.colors.ink },
  translation: { fontFamily: theme.fonts.body, fontSize: 13, lineHeight: 19, color: theme.colors.inkSoft },
  listen: { width: 48, minHeight: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center',
    backgroundColor: theme.colors.surface, borderRadius: theme.radius.sm, borderWidth: 1, borderColor: theme.colors.line },
  choices: { gap: 10 },
  optionRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minWidth: 0 },
  choice: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10,
    minHeight: 49, paddingVertical: 8, paddingHorizontal: 13, borderRadius: theme.radius.md,
    borderWidth: 1, borderColor: theme.colors.line, backgroundColor: theme.colors.surface },
  choiceRight: { backgroundColor: theme.colors.surface2, borderColor: theme.colors.accentText, borderWidth: 2 },
  choiceWrong: { backgroundColor: theme.colors.dangerSoft, borderColor: theme.colors.dangerInk, borderWidth: 2 },
  letter: { minWidth: 27, paddingVertical: 3, paddingHorizontal: 5, borderRadius: 8, borderWidth: 1,
    borderColor: theme.colors.line, backgroundColor: theme.colors.surface2, alignItems: 'center' },
  letterRight: { borderColor: theme.colors.accentText },
  letterWrong: { borderColor: theme.colors.dangerInk, backgroundColor: theme.colors.surface },
  letterText: { fontFamily: theme.fonts.bodyBold, fontSize: 12, lineHeight: 16, color: theme.colors.ink },
  feedback: { borderRadius: theme.radius.md, backgroundColor: theme.colors.surface2, borderWidth: 1,
    borderColor: theme.colors.lineStrong, padding: 12, gap: 10 },
  feedbackWrong: { backgroundColor: theme.colors.dangerSoft, borderColor: theme.colors.dangerInk },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  reactionMascot: { width: 56, height: 56, flexShrink: 0 },
  feedbackText: { flex: 1, fontFamily: theme.fonts.bodyBold, fontSize: 15, lineHeight: 22, color: theme.colors.accentText },
  feedbackWrongText: { color: theme.colors.dangerInk },
  primaryEdge: { width: '100%', borderRadius: theme.radius.md, backgroundColor: theme.colors.btnEdge, paddingBottom: 3 },
  primary: { minHeight: 48, borderRadius: theme.radius.md, backgroundColor: theme.colors.accent,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 8 },
  primaryPressed: { transform: [{ translateY: 2 }] },
  primaryText: { fontFamily: theme.fonts.display, color: theme.colors.accentInk, fontSize: 18, textAlign: 'center' },
  terminal: { alignItems: 'center', gap: 12 },
  terminalMascot: { width: 96, height: 96 },
  title: { fontFamily: theme.fonts.display, color: theme.colors.heading, fontSize: 22, textAlign: 'center' },
  terminalBody: { fontFamily: theme.fonts.body, color: theme.colors.ink, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  practice: { width: '100%', gap: 4 },
  caption: { fontFamily: theme.fonts.body, color: theme.colors.inkSoft, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
