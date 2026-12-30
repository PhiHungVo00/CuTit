/**
 * Bộ câu hỏi từ vựng 5 câu — chuyển từ `apps/mfe-learner/src/friends/VocabularyQuiz.tsx`
 * và lớp `.pref-choice` trong `packages/ui/src/cu/cu-social.css`.
 */
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { vocabularyQuizMessages } from '../i18n/social';
import { theme } from '../theme';

export interface VocabularyQuizQuestion {
  prompt: string;
  options: string[];
}

export interface VocabularyQuizProps {
  round: { questions: VocabularyQuizQuestion[] };
  busy: boolean;
  submit: (answers: number[]) => void;
}

export function VocabularyQuiz({ round, busy, submit }: VocabularyQuizProps) {
  const t = vocabularyQuizMessages.useT();
  const [answers, setAnswers] = useState<number[]>([]);
  const [i, setIndex] = useState(0);
  const current = round.questions[i];
  const last = i === round.questions.length - 1;
  const disabledNext = busy || answers[i] === undefined;

  if (!current) return null;

  return (
    <View style={styles.container}>
      <View
        testID="quiz-progress"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={styles.progress}
      >
        <View style={[styles.progressFill, { width: `${((i + 1) / round.questions.length) * 100}%` }]} />
      </View>
      <Text
        accessibilityRole="header"
        accessibilityLiveRegion="polite"
        style={styles.prompt}
      >
        {current.prompt}
      </Text>
      <View
        accessibilityRole="radiogroup"
        accessibilityLabel={t('question', { i: i + 1, n: round.questions.length })}
        style={styles.choiceGroup}
      >
        <Text style={styles.legend}>
          {t('question', { i: i + 1, n: round.questions.length })}
        </Text>
        {current.options.map((option, at) => {
          const selected = answers[i] === at;
          return (
            <Pressable
              key={at}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: busy }}
              disabled={busy}
              onPress={() => {
                const next = [...answers];
                next[i] = at;
                setAnswers(next);
              }}
              style={({ pressed }) => [
                styles.option,
                selected && styles.optionOn,
                pressed && !busy && styles.optionPressed,
                busy && styles.optionDisabled,
              ]}
            >
              <View style={[styles.radio, selected && styles.radioOn]}>
                {selected ? <View style={styles.radioDot} /> : null}
              </View>
              <Text style={styles.optionText}>{option}</Text>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.actions}>
        {i > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => setIndex(i - 1)}
            style={({ pressed }) => [
              styles.quietBtn,
              styles.btnFlex,
              pressed && !busy && styles.pressedSoft,
              busy && styles.btnDisabledOpacity,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('back')}</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: disabledNext }}
          disabled={disabledNext}
          onPress={() => (last ? submit(answers) : setIndex(i + 1))}
          style={({ pressed }) => [
            styles.ctaBtn,
            styles.btnFlex,
            disabledNext && styles.ctaDisabled,
            pressed && !disabledNext && styles.ctaPressed,
          ]}
        >
          <Text
            style={[styles.ctaText, disabledNext && styles.ctaTextDisabled]}
          >
            {t(last ? 'submit' : 'next')}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 10,
  },
  progress: {
    height: 6,
    borderRadius: 8,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 8,
    backgroundColor: theme.colors.accent,
  },
  prompt: {
    fontFamily: theme.fonts.display,
    fontSize: 25.6,
    lineHeight: 32,
    textAlign: 'center',
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  choiceGroup: {
    gap: 8,
    minWidth: 0,
  },
  legend: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    marginBottom: 0,
    includeFontPadding: false,
  },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 49,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
  },
  optionOn: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
  },
  optionPressed: {
    opacity: 0.9,
  },
  optionDisabled: {
    opacity: 0.65,
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: theme.colors.lineStrong,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
    backgroundColor: theme.colors.surface,
  },
  radioOn: {
    borderColor: theme.colors.accentText,
  },
  radioDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: theme.colors.accentText,
  },
  optionText: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  actions: {
    flexDirection: 'row',
    gap: 8,
  },
  btnFlex: {
    flex: 1,
  },
  ctaBtn: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 3,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
    boxShadow: 'none',
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 19.55,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
  },
  quietBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 11,
    paddingVertical: 7,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 15.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  btnDisabledOpacity: {
    opacity: 0.6,
  },
});
