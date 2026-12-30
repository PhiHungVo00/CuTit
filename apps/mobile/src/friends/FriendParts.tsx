/**
 * Thành phần dùng chung cho tab Bạn bè — khớp `cu-social.css`, `AvatarCircle`,
 * `EmptyState` và icon `cu-letter-note-prop` trong `packages/ui/src/cu/sprite.ts`.
 */
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Image,
  StyleSheet,
  Text,
  View,
  type ImageSourcePropType,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { theme } from '../theme';

const CUTIT_MOODS = {
  chao: require('../assets/cutit/cutit-chao.webp'),
  'suy-nghi': require('../assets/cutit/cutit-suy-nghi.webp'),
  ngu: require('../assets/cutit/cutit-ngu.webp'),
  buon: require('../assets/cutit/cutit-buon.webp'),
} as const satisfies Record<string, ImageSourcePropType>;

export type FriendsMood = keyof typeof CUTIT_MOODS;

/** Icon `cu-letter-note-prop` lấy nguyên path từ `packages/ui/src/cu/sprite.ts`. */
export function LetterNoteIcon({
  width = 20,
  height = 20,
}: {
  width?: number;
  height?: number;
}) {
  return (
    <Svg width={width} height={height} viewBox="0 0 100 82">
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
}

/** Icon `cu-add-friend` lấy nguyên path từ `packages/ui/src/cu/CuSprite.tsx`. */
export function AddFriendIcon({ size = 20, color }: { size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={2} strokeLinecap="round">
      <Circle cx={8} cy={7} r={3} />
      <Path d="M2 20c0-8 12-8 12 0m4-12v8m-4-4h8" />
    </Svg>
  );
}

/** Chữ cái đầu trong vòng tròn (khớp `AvatarCircle` ở `packages/ui`). */
export function AvatarCircle({ name }: { name: string }) {
  const initial = Array.from(name.trim())[0]?.toUpperCase() || '?';
  return (
    <View style={styles.avatar} accessible={false}>
      <Text style={styles.avatarText}>{initial}</Text>
    </View>
  );
}

/** Trạng thái rỗng / đang tải / lỗi (khớp `EmptyState` ở `packages/ui`). */
export function FriendsEmptyState({
  mood,
  size = 80,
  title,
  tone = 'neutral',
  action,
}: {
  mood: FriendsMood;
  size?: number;
  title: string;
  tone?: 'neutral' | 'error';
  action?: ReactNode;
}) {
  return (
    <View
      style={styles.empty}
      accessibilityRole={tone === 'error' ? 'alert' : undefined}
      accessibilityLiveRegion="polite"
    >
      <Image
        source={CUTIT_MOODS[mood]}
        style={{ width: size, height: size }}
        resizeMode="contain"
        accessible={false}
        accessibilityIgnoresInvertColors
      />
      <Text style={styles.emptyTitle}>{title}</Text>
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
    </View>
  );
}

/** Nhãn kèm vòng quay nhỏ khi đang gửi yêu cầu (khớp `BusyLabel` trên web). */
export function BusyLabel({
  busy,
  label,
  busyLabel,
  color,
  textStyle,
}: {
  busy: boolean;
  label: string;
  busyLabel: string;
  color: string;
  textStyle: object;
}) {
  if (!busy) return <Text style={textStyle}>{label}</Text>;
  return (
    <View style={styles.busyRow}>
      <ActivityIndicator size="small" color={color} />
      <Text style={textStyle}>{busyLabel}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  avatarText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  empty: {
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 12,
  },
  emptyTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 18,
    lineHeight: 25,
    color: theme.colors.heading,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyAction: {
    width: '100%',
    maxWidth: 320,
    marginTop: 4,
    gap: 8,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
});
