import { Pressable, StyleSheet, Text, View } from 'react-native';
import { conversationMessages } from '../i18n/tools';
import { dayKey, useLearningState } from '../lesson/learningStore';
import { useDeviceSettings } from '../more/deviceSettings';
import { theme } from '../theme';

/** Cột phụ phải trên màn rộng (≥1180 px), khớp `apps/mfe-conversation/src/chat/ChatAside.tsx`. */
export function ChatAside({ onOpenRoute }: { onOpenRoute?: (route: string) => void }) {
  const t = conversationMessages.useT();
  const learning = useLearningState();
  const { dailyGoal } = useDeviceSettings();
  const goal = Math.max(1, dailyGoal ?? 10);
  const minutes = Math.round((learning?.studySecondsByDay?.[dayKey(new Date())] ?? 0) / 60);
  const pct = Math.min(100, Math.round((minutes / goal) * 100));

  return (
    <View testID="chat-aside" accessibilityLabel={t('asideToday')} style={styles.aside}>
      <View style={styles.card}>
        <Text style={styles.eyebrow}>{t('asideToday')}</Text>
        <Text style={styles.score}>
          <Text style={styles.scoreNum}>{minutes}</Text>
          <Text style={styles.scoreGoal}> {t('asideMinutes', { goal })}</Text>
        </Text>
        <View style={styles.meter} accessible={false}>
          <View style={[styles.meterFill, { width: `${pct}%` }]} />
        </View>
        <Text style={styles.body}>{t('asideHint')}</Text>
        {onOpenRoute ? (
          <Pressable accessibilityRole="link" onPress={() => onOpenRoute('/')} style={styles.linkBtn}>
            <Text style={styles.link}>{t('asideTasks')}</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={styles.card}>
        <Text style={styles.eyebrow}>{t('asideTipEyebrow')}</Text>
        <Text style={styles.title}>{t('asideTipTitle')}</Text>
        <Text style={styles.body}>{t('asideTipText')}</Text>
        {onOpenRoute ? (
          <Pressable accessibilityRole="link" onPress={() => onOpenRoute('/xung-ho')} style={styles.linkBtn}>
            <Text style={styles.link}>{t('asideTipLink')}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  aside: {
    width: 280,
    gap: 12,
    padding: 12,
    borderLeftWidth: 1,
    borderLeftColor: theme.colors.line,
    backgroundColor: theme.colors.canvas,
  },
  card: {
    gap: 8,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    textTransform: 'uppercase',
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  score: {
    includeFontPadding: false,
  },
  scoreNum: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 32,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  scoreGoal: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  meter: {
    height: 8,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: theme.colors.surface2,
  },
  meterFill: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: theme.colors.accent,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  linkBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
  },
  link: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.accent,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
});
