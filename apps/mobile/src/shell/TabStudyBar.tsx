/**
 * Thanh trên chung cho 5 tab: chuông thông báo (trái) + chuỗi ngày và điểm XP (phải).
 * Khớp `apps/host-shell/src/shell/TabStudyBar.tsx` và `NotificationCount.tsx`.
 */
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tabStudyBarMessages } from '../i18n/shell';
import { clearXpArrival, getXpArrival } from '../lesson/xpArrival';
import { getDeviceSettings } from '../more/deviceSettings';
import { useInbox } from '../notifications/useInbox';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

export interface TabStudyBarProps {
  streak?: number;
  xp?: number;
  topInset?: number;
  onOpenProgress: () => void;
  onOpenNotifications?: () => void;
  refreshKey?: string;
}

export function TabStudyBar({
  streak = 0,
  xp = 0,
  topInset = 0,
  onOpenProgress,
  onOpenNotifications,
  refreshKey,
}: TabStudyBarProps) {
  const t = tabStudyBarMessages.useT();
  const [displayedXp, setDisplayedXp] = useState(xp);
  useEffect(() => {
    const arrival = getXpArrival(xp);
    const reduceMotion = Boolean(getDeviceSettings().reducedMotion);
    if (!arrival || reduceMotion) {
      if (arrival) clearXpArrival(arrival);
      setDisplayedXp(xp);
      return;
    }
    clearXpArrival(arrival);
    const start = Date.now();
    const duration = 650;
    const from = arrival.from;
    const to = arrival.to;
    setDisplayedXp(from);
    const timer = setInterval(() => {
      const progress = Math.min(1, (Date.now() - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplayedXp(Math.round(from + (to - from) * eased));
      if (progress >= 1) clearInterval(timer);
    }, 32);
    return () => clearInterval(timer);
  }, [xp]);
  const unit = t(streak === 1 ? 'one' : 'many');
  const { items } = useInbox(refreshKey);
  const unreadCount = items.filter(item => item.unread).length;
  const bellLabel = unreadCount > 0
    ? `${t('notifications')}, ${t('unreadCount', { n: unreadCount })}`
    : t('notifications');

  return (
    <View style={[styles.bar, { paddingTop: topInset }]}>
      <View style={styles.row}>
        {onOpenNotifications ? (
          <Pressable
            testID="tab-study-notifications"
            accessibilityRole="button"
            accessibilityLabel={bellLabel}
            onPress={onOpenNotifications}
            style={({ pressed }) => [styles.bellWrap, pressed && styles.pressed]}
          >
            <View style={styles.bellBox}>
              <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="#5c4338" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
                <Path d="M18 8a6 6 0 0 0-12 0c0 7-3 8-3 9h18c0-1-3-2-3-9Z" fill="#f7d06b" />
                <Path d="M10 19a2.2 2.2 0 0 0 4 0" />
                <Path d="M12 2v1.5" />
              </Svg>
            </View>
            {unreadCount > 0 ? (
              <View testID="tab-study-notif-count" style={styles.badge} accessible={false}>
                <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
              </View>
            ) : null}
          </Pressable>
        ) : null}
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
            <Text style={styles.xpText}><Text testID="xp">{displayedXp}</Text> XP</Text>
          </View>
        </Pressable>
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
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 6,
  },
  bellWrap: {
    position: 'relative',
    minWidth: 44,
    minHeight: 44,
    paddingHorizontal: 8,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bellBox: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#fdf1cf',
    borderWidth: 1.5,
    borderColor: '#e2c574',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {
    position: 'absolute',
    top: 2,
    right: 2,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#b83a28',
    borderWidth: 1.5,
    borderColor: '#fffefd',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 1px 3px rgba(0,0,0,0.22)',
  },
  badgeText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 11,
    color: '#fffdf4',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  inner: {
    flex: 1,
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
