/** “💡 Giải thích thêm” sau câu sai, khớp `packages/exercises/src/explain/ExplainButton.tsx`. Chữ thuần từ AI. */
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { ExplainResponseSchema, type ExplainRequest, type ExplainResponse } from '@vietlearning/contracts/api/speech';
import { useUiLanguage } from '../i18n';
import { exerciseMessages } from '../i18n/lesson';
import { theme } from '../theme';

export type ExplainQuestion = Omit<ExplainRequest, 'language'>;

export function ExplainButton({ question }: { question: ExplainQuestion }) {
  const t = exerciseMessages.useT();
  const language = useUiLanguage();
  const [state, setState] = useState<'idle' | 'loading' | 'error' | ExplainResponse>('idle');
  const active = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => active.current?.abort(), []);

  const ask = async () => {
    const turn = new AbortController();
    active.current = turn;
    setState('loading');
    try {
      const answer = await request('/v1/practice/explain', {
        body: { ...question, language }, schema: ExplainResponseSchema, signal: turn.signal,
      });
      if (!turn.signal.aborted) setState(answer);
    } catch {
      if (!turn.signal.aborted) setState('error');
    }
  };

  if (typeof state === 'object') {
    return (
      <View accessibilityLiveRegion="polite" style={styles.answer} testID="lesson-explanation">
        <Text style={styles.text}>{state.explanation}</Text>
        {state.tip ? <Text style={styles.tip}>💡 {state.tip}</Text> : null}
      </View>
    );
  }
  const label = t(state === 'loading' ? 'explainLoading' : 'explainMore');
  return (
    <View accessibilityLiveRegion="polite" style={styles.wrap}>
      <Pressable
        testID="lesson-explain"
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled: state === 'loading', busy: state === 'loading' }}
        disabled={state === 'loading'}
        onPress={() => void ask()}
        style={[styles.button, state === 'loading' && styles.loading]}
      >
        <Text style={styles.label}>{label}</Text>
      </Pressable>
      {state === 'error' ? <Text accessibilityRole="alert" style={styles.text}>{t('explainError')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 8, gap: 4 },
  button: {
    minHeight: 44, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12,
  },
  loading: { opacity: 0.6 },
  label: { fontFamily: theme.fonts.bodyBold, fontSize: 14, color: theme.colors.ink, textAlign: 'center' },
  answer: { marginTop: 8, padding: 8, borderRadius: 8, backgroundColor: theme.colors.surface, gap: 4 },
  text: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.ink },
  tip: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.inkSoft },
});
