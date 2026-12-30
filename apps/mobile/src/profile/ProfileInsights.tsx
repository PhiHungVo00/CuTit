/**
 * Sổ huy hiệu và biểu đồ XP 7 ngày qua cho tab Hồ sơ.
 * Khớp `apps/mfe-learner/src/profile/ProfileInsights.tsx` và `cu-profile.css`.
 */
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

interface BadgeItem {
  id: string;
  icon: CuIconId;
  key: 'badgeTones' | 'badgeCards25' | 'badgeCards100' | 'badgeChapter' | 'badgeRoleplay' | 'badgeTestout';
  n?: number;
}

const MILESTONES: readonly BadgeItem[] = [
  { id: 'tones80', icon: 'mic', key: 'badgeTones' },
  { id: 'cards25', icon: 'book', key: 'badgeCards25' },
  { id: 'cards100', icon: 'book', key: 'badgeCards100' },
  { id: 'roleplay', icon: 'chat', key: 'badgeRoleplay' },
  { id: 'testout', icon: 'flag', key: 'badgeTestout' },
];

function badgeList(earned: readonly string[]): BadgeItem[] {
  const unitIds = new Set(['u1', 'u2', 'u3', ...earned.filter(id => id.startsWith('unit:')).map(id => id.slice(5))]);
  const units = Array.from(unitIds, (id, i): BadgeItem => ({ id: 'unit:' + id, icon: 'stamp', key: 'badgeChapter', n: i + 1 }));
  return [...MILESTONES.slice(0, 3), ...units, ...MILESTONES.slice(3)]
    .sort((a, b) => Number(earned.includes(b.id)) - Number(earned.includes(a.id)));
}

function buildWeekDays(xpByDay: Record<string, number>) {
  const now = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    return { key, date: d, xp: xpByDay[key] ?? 0 };
  });
}

export interface ProfileInsightsProps {
  xpByDay?: Record<string, number>;
  badges?: readonly string[];
}

export function ProfileInsights({ xpByDay = {}, badges = [] }: ProfileInsightsProps) {
  const ts = settingsFullMessages.useT();
  const { width } = useWindowDimensions();
  // Giống Web: 3 thẻ trọn vẹn dưới 360px; 96–120px trên màn rộng.
  const stripWidth = Math.min(width, 640) - 26 - 28;
  const badgeWidth = width <= 359 ? Math.max(1, (stripWidth - 16) / 3) : Math.max(96, Math.min(120, stripWidth * .26));
  const vietnamese = useUiLanguage() === 'vi';
  const locale = vietnamese ? 'vi-VN' : 'en';
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const dateFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' });
  const days = buildWeekDays(xpByDay);
  const max = Math.max(1, ...days.map(d => d.xp));

  return (
    <>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>
          {ts('badgeCollection')}
        </Text>
        <ScrollView
          horizontal
          snapToInterval={badgeWidth + 8}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.badgeStrip}
        >
          {badgeList(badges).map(badge => {
            const earned = badges.includes(badge.id);
            const label = badge.n !== undefined ? ts(badge.key, { n: badge.n }) : ts(badge.key);
            return (
            <View
              key={badge.id}
              style={[
                styles.badgeItem,
                { width: badgeWidth },
                earned ? styles.badgeEarned : styles.badgeLocked,
              ]}
            >
              <CuIcon id={earned ? badge.icon : 'lock'} size={20} />
              <Text
                style={[
                  styles.badgeName,
                  earned && styles.badgeEarnedText,
                ]}
              >
                {label}
              </Text>
              <Text
                style={[
                  styles.badgeState,
                  earned && styles.badgeEarnedText,
                ]}
              >
                {ts(earned ? 'badgeEarned' : 'badgeLocked')}
              </Text>
            </View>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>
          {ts('weeklyXp')}
        </Text>
        <View style={styles.xpRow}>
          {days.map(day => {
            const barPct = (day.xp / max) * 100;
            // Bảng tên thứ của mỗi đời Android một khác ("Th 4", "Thứ 4"), nên ghi sẵn theo web.
            const weekday = day.date.getDay();
            const wdLabel = !vietnamese ? weekdayFormat.format(day.date) : weekday === 0 ? 'CN' : `Thứ ${weekday + 1}`;
            return (
              <View
                key={day.key}
                style={styles.xpCol}
                accessible
                accessibilityLabel={ts('xpOnDay', { day: dateFormat.format(day.date), n: day.xp })}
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
                <Text style={styles.xpLabel}>{wdLabel}</Text>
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
