/**
 * Thành phần dùng chung cho 5 màn con trong `src/more/`.
 * Giữ đúng token màu/phông/viền/SVG từ `cu-base.css`, `cu-settings.css`,
 * `cu-know.css`, `cu-practice.css` và `packages/ui/src/cu/sprite.ts`.
 */
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';

export type MoreExtraIconId =
  | 'sparkle'
  | 'update'
  | 'dial-control-prop'
  | 'letter-note-prop'
  | 'card-book-prop'
  | 'tone-staff-prop'
  | 'arrow-right'
  | 'chevron-right'
  | 'chat-outline'
  | 'speaker';

/** Icon SVG bổ sung từ `packages/ui/src/cu/sprite.ts` và `CuSprite.tsx`. */
export function MoreIcon({
  id,
  size = 24,
  width,
  height,
  color = '#67565e',
}: {
  id: MoreExtraIconId;
  size?: number;
  width?: number;
  height?: number;
  color?: string;
}) {
  const w = width ?? size;
  const h = height ?? size;

  switch (id) {
    case 'sparkle':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M12 2q1 8 9 10-8 2-9 10-1-8-9-10 8-2 9-10Z"
            fill="#ffe0a0"
            stroke="#67565e"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'update':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M9.6 4.2h4.8v5.8H17l-5 5.4L7 10h2.6Z"
            fill="#c4dce3"
            stroke="#67565e"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M4 14.5v2.5a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-2.5"
            fill="none"
            stroke="#67565e"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'dial-control-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M22 18h57v45H22z"
            fill="#dee8dc"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M31 31h39M31 50h39"
            fill="none"
            stroke="#67565e"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Circle
            cx={44}
            cy={31}
            r={5.5}
            fill="#f7deb0"
            stroke="#67565e"
            strokeWidth={2}
          />
          <Circle
            cx={57}
            cy={50}
            r={5.5}
            fill="#dfd4eb"
            stroke="#67565e"
            strokeWidth={2}
          />
        </Svg>
      );

    case 'letter-note-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M17 25h66v38q0 5-6 5H23q-6 0-6-5z"
            fill="#f3dfb3"
            stroke="#68545f"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m18 27 32 24 32-24"
            fill="#fff1d6"
            stroke="#68545f"
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="M47 44q-5-6-9 0-4 6 12 14 16-8 12-14-4-6-9 0l-3 3z"
            fill="#e9b2bd"
            stroke="#68545f"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <Path
            d="m67 13 5 4m12-6-1 6m9 7 5 1"
            fill="none"
            stroke="#ac9084"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'card-book-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M20 14h58q6 0 6 6v45q0 6-6 6H20q-5 0-5-6V20q0-6 5-6z"
            fill="#dfd4eb"
            stroke="#68545f"
            strokeWidth={2.5}
          />
          <Path
            d="M25 16v53M36 56h33M36 60h23"
            fill="none"
            stroke="#9a87a9"
            strokeWidth={2}
          />
          <Path
            d="M42 31H69v16H42z"
            fill="#fff6db"
            stroke="#68545f"
            strokeWidth={2}
          />
          <Path
            d="M15 25h8m-8 10h8m-8 10h8m-8 10h8"
            stroke="#68545f"
            strokeWidth={2.5}
            fill="none"
          />
        </Svg>
      );

    case 'tone-staff-prop':
      return (
        <Svg width={w} height={h} viewBox="0 0 100 82">
          <Path
            d="M15 24h70m-70 13h70m-70 13h70"
            stroke="#c4b4d3"
            strokeWidth={2}
            fill="none"
          />
          <Path
            d="M22 42h19m8-1 14-12m8 4 13 11"
            fill="none"
            stroke="#876b9a"
            strokeWidth={4}
            strokeLinecap="round"
          />
          <Path
            d="M25 62h45"
            stroke="#d0c5dc"
            strokeWidth={2}
            fill="none"
          />
        </Svg>
      );

    case 'arrow-right':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M13 5l7 7-7 7M20 12H4"
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'chevron-right':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M9.5 5.5L16 12l-6.5 6.5"
            fill="none"
            stroke={color}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'chat-outline':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M4.5 6.5a2 2 0 012-2h11a2 2 0 012 2v8a2 2 0 01-2 2H11l-4.5 3.5V16.5a2 2 0 01-2-2z"
            fill="none"
            stroke={color}
            strokeWidth={1.75}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );

    case 'speaker':
      return (
        <Svg width={w} height={h} viewBox="0 0 24 24">
          <Path
            d="M4 10v4h4l6 4V6l-6 4H4z"
            fill="#b8c9d1"
            stroke="#4c6470"
            strokeWidth={1.7}
            strokeLinejoin="round"
          />
          <Path
            d="M17.5 9.5a3.5 3.5 0 0 1 0 5M19.5 7.5a6.5 6.5 0 0 1 0 9"
            fill="none"
            stroke="#4c6470"
            strokeWidth={1.7}
            strokeLinecap="round"
          />
        </Svg>
      );
  }
}

export type MoreHeaderZone = 'passport' | 'practice' | 'trail' | 'story' | 'friends';

const ZONE_BG: Record<MoreHeaderZone, string> = {
  passport: theme.colors.zonePassport,
  practice: theme.colors.zonePractice,
  trail: theme.colors.zoneTrail,
  story: theme.colors.zoneStory,
  friends: theme.colors.zoneFriends,
};

/** Đầu trang `.app-head` theo vùng màu của bản web. */
export function MoreZoneHeader({
  zone,
  eyebrow,
  title,
  subtitle,
  right,
  marginBottom = 12,
}: {
  zone: MoreHeaderZone;
  eyebrow: string;
  title: string;
  subtitle?: string;
  right?: ReactNode;
  marginBottom?: number;
}) {
  const bg = ZONE_BG[zone];
  return (
    <View style={[styles.headShadow, { marginBottom }]}>
      <View style={[styles.head, eyebrow ? styles.headWithEyebrow : null, { backgroundColor: bg }]}>
        <View style={styles.headCopy}>
          {eyebrow ? (
            <View style={[styles.eyebrowRow, { backgroundColor: bg }]}>
              <View style={styles.eyebrowMark} />
              <Text style={styles.eyebrowText}>{eyebrow}</Text>
            </View>
          ) : null}
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
        {right}
      </View>
    </View>
  );
}

/** Nút quay lại `.quiet.detail-back` đúng kiểu web. */
export function MoreBackButton({
  label,
  onPress,
  testID,
  withArrowIcon = false,
}: {
  label: string;
  onPress: () => void;
  testID?: string;
  withArrowIcon?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [
        styles.backBtn,
        pressed && styles.backBtnPressed,
      ]}
    >
      {withArrowIcon ? (
        <CuIcon id="back" size={18} color={theme.colors.ink} />
      ) : null}
      <Text style={styles.backText}>{label}</Text>
    </Pressable>
  );
}

/** Chip chuỗi ngày `.pill.amber.streak-button` góc phải đầu trang `/luyen-tap`. */
export function MoreStreakPill({ days = 0 }: { days?: number }) {
  const tp = pathFullMessages.useT();
  const lang = useUiLanguage();
  const unit = tp(days === 1 ? 'streakWordOne' : 'streakWord');
  return (
    <View
      style={styles.streakPill}
      accessible
      accessibilityLabel={lang === 'en' ? tp('streak', { n: days }) : `Chuỗi ${days} ngày`}
    >
      <CuIcon id="flag" size={17} />
      <Text style={styles.streakText}>{days} {unit}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  headWithEyebrow: {
    minHeight: 76,
  },
  headCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    borderRadius: 8,
    paddingHorizontal: 5,
    paddingVertical: 3,
  },
  eyebrowMark: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: theme.colors.headerInk,
    transform: [{ rotate: '17deg' }],
  },
  eyebrowText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 8.5,
    lineHeight: 11,
    letterSpacing: 0.72,
    textTransform: 'uppercase',
    color: theme.colors.headerInk,
    includeFontPadding: false,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.5,
    color: theme.colors.ink,
    paddingHorizontal: 2,
    includeFontPadding: false,
  },
  subtitle: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    paddingHorizontal: 2,
  },
  backBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  backBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  backText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: theme.radius.chip,
    backgroundColor: theme.colors.rewardBg,
    borderWidth: 1,
    borderColor: theme.colors.rewardBorder,
    flexShrink: 0,
  },
  streakText: {
    fontFamily: theme.fonts.display,
    fontSize: 11,
    lineHeight: 14,
    color: '#634731',
    includeFontPadding: false,
  },
});
