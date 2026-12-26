/**
 * Thanh trên chung cho 5 tab: chuỗi ngày + điểm XP.
 * Khớp `apps/host-shell/src/shell/TabStudyBar.tsx`.
 */
import { StyleSheet, Text, View } from 'react-native';
import { tabStudyBarMessages } from '../i18n/shell';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

export interface TabStudyBarProps {
  streak?: number;
  xp?: number;
  topInset?: number;
}

export function TabStudyBar({
  streak = 0,
  xp = 0,
  topInset = 0,
}: TabStudyBarProps) {
  const t = tabStudyBarMessages.useT();
  const unit = t(streak === 1 ? 'one' : 'many');
  return (
    <View style={[styles.bar, { paddingTop: topInset }]}>
      <View style={styles.inner}>
        <View
          style={styles.streak}
          accessible
          accessibilityLabel={`${t('progress')}: ${streak} ${unit}`}
        >
          <CuIcon id="flag" size={20} />
          <Text style={styles.streakText}>{streak} {unit}</Text>
        </View>
        <View style={styles.xpPill}>
          <Text style={styles.xpText}>{xp} XP</Text>
        </View>
      </View>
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
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  streakText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  xpPill: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  xpText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    fontVariant: ['tabular-nums'],
  },
});
