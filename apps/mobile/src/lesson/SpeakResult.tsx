/**
 * Kết quả chấm câu theo từng tiếng, khớp `SpeakResult` ở `packages/exercises/src/speak/SpeakExercise.tsx`:
 * tô màu đúng / sai thanh / sai / thiếu, từ nói thêm và danh sách thanh lệch.
 * Chỉ dùng khi máy chủ đã chấm thật; chưa chấm được thì màn nói báo riêng.
 */
import { StyleSheet, Text, View } from 'react-native';
import type { AssessResponse, AssessWord } from '@vietlearning/contracts/api/speech';
import { exerciseMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { toneName } from './buildExercise';

type Status = Exclude<AssessWord['status'], 'extra'>;
const MARK: Record<Status, string> = { correct: '✓', tone: '〜', wrong: '✗', missing: '∅' };

export function SpeakResult({ result }: { result: AssessResponse }) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const tone = (id?: AssessWord['expectedTone']) => (id ? toneName(id, lang) : '?');
  const shown = result.words.filter(word => word.status !== 'extra' && word.expected);
  const extras = result.words.filter(word => word.status === 'extra').map(word => word.heard);
  const slips = [
    ...shown.filter(word => word.status === 'tone')
      .map(word => t('speakToneItem', { w: word.expected!, need: tone(word.expectedTone), got: tone(word.heardTone) })),
    ...shown.filter(word => word.pitch && word.expectedTone && word.pitch.bestMatch !== word.expectedTone && word.status !== 'tone')
      .map(word => t('speakPitch', { w: word.expected!, need: tone(word.expectedTone), got: tone(word.pitch!.bestMatch) })),
  ];

  return (
    <View style={styles.wrap}>
      {shown.length ? (
        <View accessibilityLabel={t('speakWords')} style={styles.words}>
          {shown.map((word, index) => {
            const status = word.status as Status;
            return (
              <View
                key={index}
                testID={`speak-word-${status}`}
                accessible
                accessibilityLabel={t(`speak.${status}`, {
                  w: word.expected!, need: tone(word.expectedTone), got: tone(word.heardTone), heard: word.heard ?? '',
                })}
                style={[styles.word, styles[status]]}
              >
                <Text style={[styles.wordText, styles[`${status}Text`]]}>{word.expected}</Text>
                <Text style={[styles.mark, styles[`${status}Mark`]]}>{MARK[status]}</Text>
              </View>
            );
          })}
        </View>
      ) : null}
      {extras.length ? <Text style={styles.note}>{t('speakExtra', { words: extras.join(', ') })}</Text> : null}
      {slips.length ? (
        <View style={styles.slips}>
          <Text style={styles.slipsTitle}>{t('speakToneList')}</Text>
          {slips.map((line, index) => <Text key={index} style={styles.slip}>{`•  ${line}`}</Text>)}
        </View>
      ) : null}
      {result.transcript ? <Text style={styles.note}>{t('speakHeard', { t: result.transcript })}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8, marginTop: 8 },
  words: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  word: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  wordText: { fontFamily: theme.fonts.bodyBold, fontSize: 18, lineHeight: 26, color: theme.colors.ink },
  mark: { fontFamily: theme.fonts.body, fontSize: 12, lineHeight: 16, color: theme.colors.ink },
  correct: { backgroundColor: theme.colors.accentSoft },
  correctText: { color: theme.colors.heading },
  correctMark: { color: theme.colors.heading },
  tone: { backgroundColor: theme.colors.dangerSoft, borderColor: theme.colors.danger },
  // Android không vẽ được gạch lượn sóng, dùng gạch liền cùng màu.
  toneText: { textDecorationLine: 'underline', textDecorationColor: theme.colors.danger },
  toneMark: { color: theme.colors.danger },
  wrong: { backgroundColor: theme.colors.dangerSoft },
  wrongText: { fontFamily: theme.fonts.bodyExtraBold, color: theme.colors.dangerInk },
  wrongMark: { color: theme.colors.dangerInk },
  missing: { borderStyle: 'dashed', borderColor: theme.colors.lineStrong },
  missingText: { color: theme.colors.inkMuted, textDecorationLine: 'line-through' },
  missingMark: { color: theme.colors.inkMuted },
  note: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.inkSoft },
  slips: {
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    padding: 8,
  },
  slipsTitle: { fontFamily: theme.fonts.bodyBold, fontSize: 12, lineHeight: 16, color: theme.colors.inkMuted, textTransform: 'uppercase', letterSpacing: 0.3 },
  slip: { fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 20, color: theme.colors.ink },
});
