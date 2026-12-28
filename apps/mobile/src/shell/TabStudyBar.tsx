/**
 * Thanh trên chung cho 5 tab: chuỗi ngày + điểm XP.
 * Khớp `apps/host-shell/src/shell/TabStudyBar.tsx`.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { tabStudyBarMessages } from '../i18n/shell';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

export interface TabStudyBarProps {
  streak?: number;
  xp?: number;
  topInset?: number;
  onOpenProgress: () => void;
}

export function TabStudyBar({
  streak = 0,
  xp = 0,
  topInset = 0,
  onOpenProgress,
}: TabStudyBarProps) {
  const t = tabStudyBarMessages.useT();
  const unit = t(streak === 1 ? 'one' : 'many');
  return (
    <View style={[styles.bar, { paddingTop: topInset }]}>
      <Pressable
        testID="tab-study-progress"
        accessibilityRole="button"
        accessibilityLabel={`${t('progress')}: ${streak} ${unit}, ${xp} XP`}
        onPress={onOpenProgress}
        style={({ pressed }) => [styles.inner, pressed && styles.pressed]}
      >
        <View style={styles.streak}>
          <CuIcon id="flag" size={20} />
          <Text style={styles.streakText}><Text testID="streak">{streak}</Text> {unit}</Text>
        </View>
        <View style={styles.xpPill}>
          <Text style={styles.xpText}><Text testID="xp">{xp}</Text> XP</Text>
        </View>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  inner: {
    minHeight: 44,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 12,
  },
  pressed: { backgroundColor: theme.colors.surface2 },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  streakText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  xpPill: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  xpText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    includeFontPadding: false,
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
  },
});
