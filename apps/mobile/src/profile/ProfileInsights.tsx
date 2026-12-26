/**
 * Sổ huy hiệu và biểu đồ XP 7 ngày qua cho tab Hồ sơ.
 * Khớp `apps/mfe-learner/src/profile/ProfileInsights.tsx` và `cu-profile.css`.
 */
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

interface BadgeItem {
  id: string;
  icon: CuIconId;
  label: string;
  earned: boolean;
}

const BADGES: readonly BadgeItem[] = [
  { id: 'tones80', icon: 'mic', label: 'Sáu thanh vững', earned: false },
  { id: 'cards25', icon: 'book', label: 'Trí nhớ bền', earned: false },
  { id: 'cards100', icon: 'book', label: 'Kho từ vững chắc', earned: false },
  { id: 'unit:u1', icon: 'stamp', label: 'Hoàn thành chương 1', earned: false },
  { id: 'unit:u2', icon: 'stamp', label: 'Hoàn thành chương 2', earned: false },
  { id: 'unit:u3', icon: 'stamp', label: 'Hoàn thành chương 3', earned: false },
  { id: 'roleplay', icon: 'chat', label: 'Nói được tình huống', earned: false },
  { id: 'testout', icon: 'flag', label: 'Vượt rào', earned: false },
];

const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function buildWeekDays(xpByDay: Record<string, number>) {
  const now = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const label = WEEKDAY_SHORT[d.getDay()];
    return { key, label, xp: xpByDay[key] ?? 0 };
  });
}

export interface ProfileInsightsProps {
  xpByDay?: Record<string, number>;
}

export function ProfileInsights({ xpByDay = {} }: ProfileInsightsProps) {
  const days = buildWeekDays(xpByDay);
  const max = Math.max(1, ...days.map(d => d.xp));

  return (
    <>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>
          Sổ huy hiệu
        </Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.badgeStrip}
        >
          {BADGES.map(badge => (
            <View
              key={badge.id}
              style={[
                styles.badgeItem,
                badge.earned ? styles.badgeEarned : styles.badgeLocked,
              ]}
            >
              <CuIcon id={badge.earned ? badge.icon : 'lock'} size={20} />
              <Text
                style={[
                  styles.badgeName,
                  badge.earned && styles.badgeEarnedText,
                ]}
              >
                {badge.label}
              </Text>
              <Text
                style={[
                  styles.badgeState,
                  badge.earned && styles.badgeEarnedText,
                ]}
              >
                {badge.earned ? 'Đã mở' : 'Còn khóa'}
              </Text>
            </View>
          ))}
        </ScrollView>
      </View>

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>
          XP trong 7 ngày qua
        </Text>
        <View style={styles.xpRow}>
          {days.map(day => {
            const barPct = (day.xp / max) * 100;
            return (
              <View
                key={day.key}
                style={styles.xpCol}
                accessible
                accessibilityLabel={`${day.label}: ${day.xp} XP`}
              >
                <Text style={styles.xpValue}>{day.xp}</Text>
                <View style={styles.xpTrack}>
                  {day.xp > 0 ? (
                    <View
                      style={[
                        styles.xpBar,
                        { height: `${barPct}%` },
                      ]}
                    />
                  ) : null}
                </View>
                <Text style={styles.xpLabel}>{day.label}</Text>
              </View>
            );
          })}
        </View>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    marginBottom: 16,
  },
  heading: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.2,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  badgeStrip: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
    paddingBottom: 4,
  },
  badgeItem: {
    width: 98,
    borderRadius: 10,
    padding: 8,
    alignItems: 'center',
    justifyContent: 'flex-start',
    gap: 3,
  },
  badgeLocked: {
    backgroundColor: theme.colors.badgeLockedBg,
  },
  badgeEarned: {
    backgroundColor: theme.colors.badgeEarnedBg,
  },
  badgeName: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  badgeState: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    includeFontPadding: false,
  },
  badgeEarnedText: {
    color: theme.colors.badgeEarnedInk,
  },
  xpRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 8,
  },
  xpCol: {
    flex: 1,
    alignItems: 'center',
    gap: 4,
  },
  xpValue: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  xpTrack: {
    width: '100%',
    height: 34,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  xpBar: {
    width: '65%',
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
    backgroundColor: theme.colors.accentText,
  },
  xpLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
});
