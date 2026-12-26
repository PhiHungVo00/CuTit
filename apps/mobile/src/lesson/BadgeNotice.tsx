/**
 * Thông báo nhẹ khi vừa đạt huy hiệu mới (một dòng, không pháo hoa, không âm thanh).
 * Khớp `BadgeNotice` trong `apps/mfe-path/src/motivation/Motivation.tsx`.
 */
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { motivationMessages } from '../i18n/lesson';
import { theme } from '../theme';
import { COURSE } from './contentData';
import { getUnseenBadges, markBadgesSeen, useLearningState } from './learningStore';

const CONTENT_UNITS = COURSE.units.filter(unit => unit.group !== 'intro');
const FIXED_BADGES = new Set([
  'tones80',
  'cards25',
  'cards100',
  'roleplay',
  'testout',
]);

export function BadgeNotice() {
  const tm = motivationMessages.useT();
  const learning = useLearningState();
  const fresh = getUnseenBadges(learning);
  if (fresh.length === 0) return null;

  const badgeName = (key: string): string => {
    if (key.startsWith('unit:')) {
      const idx = CONTENT_UNITS.findIndex(unit => `unit:${unit.id}` === key);
      return idx >= 0 ? tm('badge.unit', { n: idx + 1 }) : key;
    }
    if (FIXED_BADGES.has(key)) {
      return tm(`badge.${key}` as Parameters<typeof tm>[0]);
    }
    return key;
  };

  return (
    <View
      testID="badge-notice"
      accessibilityLiveRegion="polite"
      style={styles.banner}
    >
      <Text style={styles.text}>
        {tm('newBadge', { names: fresh.map(badgeName).join(' · ') })}
      </Text>
      <Pressable
        testID="badge-notice-seen"
        accessibilityRole="button"
        accessibilityLabel={tm('seen')}
        onPress={() => markBadgesSeen(fresh)}
        style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}
      >
        <Text style={styles.buttonText}>{tm('seen')}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderRadius: 12,
    backgroundColor: theme.colors.accentSoft,
    padding: 12,
    marginBottom: 12,
  },
  text: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.heading,
  },
  button: {
    minHeight: theme.spacing.touchMin,
    flexShrink: 0,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonPressed: {
    backgroundColor: theme.colors.surface2,
  },
  buttonText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 18,
    color: theme.colors.ink,
  },
});
