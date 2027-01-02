import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { FriendAvatar } from '../friends/FriendAvatar';
import { theme } from '../theme';

const CALL_ICON_PATHS = {
  mic: 'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.9V21h2v-2.1A7 7 0 0 0 19 12z',
  micOff: 'M19 11h-1.7c0 .74-.16 1.43-.43 2.05l1.23 1.23c.56-.98.9-2.09.9-3.28zm-4.02.17c0-.06.02-.11.02-.17V5c0-1.66-1.34-3-3-3S9 3.34 9 5v.18l5.98 5.99zM4.27 3L3 4.27l6.01 6.01V11c0 1.66 1.33 3 2.99 3 .22 0 .44-.03.65-.08l1.66 1.66c-.71.33-1.5.52-2.31.52-2.76 0-5.3-2.1-5.3-5.1H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c.91-.13 1.77-.45 2.54-.9L19.73 21 21 19.73 4.27 3z',
  video: 'M4 6h10a2 2 0 0 1 2 2v2.5l5-3v9l-5-3V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z',
  videoOff: 'M21 6.5l-4 4V7c0-.55-.45-1-1-1H9.82L21 17.18V6.5zM3.27 2L2 3.27 4.73 6H4c-.55 0-1 .45-1 1v10c0 .55.45 1 1 1h12c.21 0 .39-.08.54-.18L19.73 21 21 19.73 3.27 2z',
  phone: 'M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.6 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.6 3.6a1 1 0 0 1-.25 1z',
  chat: 'M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm1 3v2h14V7zm0 4v2h9v-2z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  bars: 'M4 20h3v-6H4zm6 0h3V9h-3zm6 0h3V4h-3z',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20a8 8 0 0 1 16 0z',
  flip: 'M19 8l-4 4h3a6 6 0 0 1-8.8 5.3l-1.46 1.46A8 8 0 0 0 20 12h3zM6 12a6 6 0 0 1 8.8-5.3l1.46-1.46A8 8 0 0 0 4 12H1l4 4 4-4z',
  speaker: 'M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z',
} as const;

export type CallIconName = keyof typeof CALL_ICON_PATHS;

/** Biểu tượng đặc tô theo `color`; `hang` = xoay tai nghe úp 135 độ (kết thúc cuộc gọi). */
export function CallIcon({
  name,
  size = 30,
  color = theme.colors.ink,
  hang = false,
}: {
  name: CallIconName;
  size?: number;
  color?: string;
  hang?: boolean;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      <Path
        d={CALL_ICON_PATHS[name]}
        fill={color}
        transform={hang ? 'rotate(135 12 12)' : undefined}
      />
    </Svg>
  );
}

export function avatarLetter(name: string | null | undefined): string {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return '?';
  const parts = trimmed.split(/\s+/);
  return (parts[parts.length - 1] ?? trimmed).charAt(0).toUpperCase();
}

const AVATAR_SIZE = 196;
const RING_OUTSET = 22;
const RING_SIZE = AVATAR_SIZE + RING_OUTSET * 2;
const RING_MS = 2400;

/** Hai vòng sóng lệch nhau 1.2s khớp `.pulse:before/.pulse:after` và `@keyframes cu-ring`. */
export function PulseRings({ active }: { active: boolean }) {
  const [reduceMotion, setReduceMotion] = useState(false);
  const ring1 = useRef(new Animated.Value(0)).current;
  const ring2 = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled?.().then(value => {
      if (mounted) setReduceMotion(Boolean(value));
    });
    const sub = AccessibilityInfo.addEventListener?.('reduceMotionChanged', value => {
      setReduceMotion(Boolean(value));
    });
    return () => {
      mounted = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (!active || reduceMotion) {
      ring1.stopAnimation();
      ring2.stopAnimation();
      ring1.setValue(0);
      ring2.setValue(0);
      return;
    }
    const animate = (value: Animated.Value) =>
      Animated.loop(
        Animated.sequence([
          Animated.timing(value, {
            toValue: 1,
            duration: RING_MS,
            easing: Easing.out(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(value, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      );
    const loop1 = animate(ring1);
    const loop2 = animate(ring2);
    loop1.start();
    const delayTimer = setTimeout(() => loop2.start(), RING_MS / 2);
    return () => {
      clearTimeout(delayTimer);
      loop1.stop();
      loop2.stop();
    };
  }, [active, reduceMotion, ring1, ring2]);

  if (!active || reduceMotion) return null;

  const ringStyle = (value: Animated.Value) => ({
    opacity: value.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0] }),
    transform: [{ scale: value.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.2] }) }],
  });

  return (
    <>
      <Animated.View
        pointerEvents="none"
        testID="call-pulse-ring-1"
        style={[styles.pulseRing, ringStyle(ring1)]}
      />
      <Animated.View
        pointerEvents="none"
        testID="call-pulse-ring-2"
        style={[styles.pulseRing, ringStyle(ring2)]}
      />
    </>
  );
}

export function CallAvatar({ name, id, blue = false, ring = false }: {
  name: string;
  id?: string | null;
  blue?: boolean;
  ring?: boolean;
}) {
  return (
    <View style={styles.avWrap}>
      <PulseRings active={ring} />
      <View style={[styles.av, blue && styles.avBlue, id && styles.avClip]}>
        {id ? (
          <FriendAvatar kind="user" id={id} name={name} px={AVATAR_SIZE - 10} />
        ) : (
          <Text style={styles.avText}>{avatarLetter(name)}</Text>
        )}
      </View>
    </View>
  );
}

/** Khung dùng chung cho gọi thoại, gọi video, chuẩn bị và cuộc gọi đến. */
export function CallStage({
  title,
  status,
  statusTestID,
  detail,
  avatar,
  avatarId,
  blue = false,
  ring = false,
  topInset = 0,
  bottomInset = 0,
  leftInset = 0,
  rightInset = 0,
  onBack,
  backLabel,
  onFlip,
  flipLabel,
  background,
  preview,
  accessibilityRole,
  accessibilityLabel,
  children,
  badges,
  bar,
}: {
  title: string;
  status?: string;
  statusTestID?: string;
  detail?: string | null;
  avatar?: string;
  avatarId?: string | null;
  blue?: boolean;
  ring?: boolean;
  topInset?: number;
  bottomInset?: number;
  leftInset?: number;
  rightInset?: number;
  onBack?: () => void;
  backLabel?: string;
  onFlip?: () => void;
  flipLabel?: string;
  background?: ReactNode;
  preview?: ReactNode;
  accessibilityRole?: 'alert';
  accessibilityLabel?: string;
  children?: ReactNode;
  badges?: ReactNode;
  bar?: ReactNode;
}) {
  const overVideo = Boolean(background);
  return (
    <View
      testID="call-stage"
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      style={styles.stage}
    >
      {background}
      <StatusBar barStyle={overVideo ? 'light-content' : 'dark-content'} />
      <View
        testID="call-header"
        pointerEvents="box-none"
        style={[
          styles.header,
          overVideo && styles.headerOverVideo,
          { paddingTop: topInset + 8, paddingLeft: leftInset + 12, paddingRight: rightInset + 12 },
        ]}
      >
        {onBack ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={backLabel}
            onPress={onBack}
            style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          >
            <CallIcon name="back" size={24} />
          </Pressable>
        ) : <View style={styles.headerButtonSpace} />}
        <View style={styles.identity}>
          <Text accessibilityRole="header" style={[styles.title, overVideo && styles.textOverVideo]} numberOfLines={2}>
            {title}
          </Text>
          {status ? (
            <Text testID={statusTestID} style={[styles.statusText, overVideo && styles.textOverVideo]}>
              {status}
            </Text>
          ) : null}
          {detail && detail !== status ? <Text style={[styles.detail, overVideo && styles.textOverVideo]}>{detail}</Text> : null}
        </View>
        {onFlip ? (
          <Pressable
            testID="call-flip-cam"
            accessibilityRole="button"
            accessibilityLabel={flipLabel}
            onPress={onFlip}
            style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}
          >
            <CallIcon name="flip" size={24} />
          </Pressable>
        ) : <View style={styles.headerButtonSpace} />}
      </View>

      <View pointerEvents="box-none" style={styles.center}>
        {avatar !== undefined ? (
          <CallAvatar name={avatar} id={avatarId} blue={blue} ring={ring} />
        ) : null}
        {preview ? (
          <View pointerEvents="none" style={[styles.previewCorner, { right: rightInset + 12 }]}>{preview}</View>
        ) : null}
        {children}
      </View>

      <View
        pointerEvents="box-none"
        testID="call-footer"
        style={[styles.footer, { paddingBottom: bottomInset + 16, marginLeft: leftInset + 8, marginRight: rightInset + 8 }]}
      >
        {badges ? <View pointerEvents="none" style={styles.badges}>{badges}</View> : null}
        {bar ? <View testID="call-controls" style={styles.bar}>{bar}</View> : null}
      </View>
    </View>
  );
}

/** Nút tròn, có thể kèm nhãn cho màn chuẩn bị và cuộc gọi đến. */
export function CallCtl({
  caption,
  tone = 'neutral',
  selected,
  accessibilityLabel,
  disabled = false,
  testID,
  onPress,
  icon,
  hang = false,
}: {
  caption?: string;
  tone?: 'neutral' | 'on' | 'go' | 'no';
  selected?: boolean;
  accessibilityLabel: string;
  disabled?: boolean;
  testID?: string;
  onPress: () => void;
  icon: CallIconName;
  hang?: boolean;
}) {
  const iconColor = tone === 'neutral' ? theme.colors.ink : '#fff';
  return (
    <View style={caption ? styles.ctl : undefined}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityState={disabled ? { disabled, selected } : selected === undefined ? undefined : { selected }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.ctlBtn,
          tone === 'neutral' && styles.toneNeutral,
          tone === 'on' && styles.toneOn,
          tone === 'go' && styles.toneGo,
          tone === 'no' && styles.toneNo,
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <CallIcon name={icon} size={26} color={iconColor} hang={hang} />
      </Pressable>
      {caption !== undefined ? (
        <Text style={styles.ctlCaption} accessible={false}>
          {caption}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingBottom: 8,
    gap: 8,
  },
  headerOverVideo: { backgroundColor: 'rgba(12, 20, 16, 0.76)' },
  headerButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonSpace: { width: 44 },
  identity: { flex: 1, alignItems: 'center', gap: 2 },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 30,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  statusText: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  detail: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  textOverVideo: { color: theme.colors.accentInk },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  previewCorner: { position: 'absolute', top: 8 },
  avWrap: {
    width: RING_SIZE,
    height: RING_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pulseRing: {
    position: 'absolute',
    width: RING_SIZE,
    height: RING_SIZE,
    borderRadius: RING_SIZE / 2,
    borderWidth: 2,
    borderColor: theme.colors.lineStrong,
  },
  av: {
    width: AVATAR_SIZE,
    height: AVATAR_SIZE,
    borderRadius: AVATAR_SIZE / 2,
    backgroundColor: theme.colors.surface2,
    borderWidth: 5,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 2px 12px rgba(22, 70, 46, 0.12)',
  },
  avBlue: {
    backgroundColor: theme.colors.zoneFriends,
  },
  avClip: {
    overflow: 'hidden',
  },
  avText: {
    fontFamily: theme.fonts.display,
    fontSize: 88,
    lineHeight: 96,
    color: theme.colors.accentText,
  },
  footer: { alignItems: 'center' },
  badges: {
    position: 'absolute',
    bottom: '100%',
    alignItems: 'center',
    gap: 4,
    paddingBottom: 8,
    maxWidth: '92%',
  },
  bar: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'flex-start',
    justifyContent: 'center',
    gap: 12,
    maxWidth: '100%',
    padding: 8,
    borderRadius: 36,
    backgroundColor: 'rgba(255, 253, 244, 0.92)',
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  ctl: {
    flexBasis: 110,
    flexShrink: 1,
    alignItems: 'center',
    gap: 4,
  },
  ctlBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.5,
  },
  toneNeutral: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
  },
  toneOn: {
    backgroundColor: theme.colors.accent,
  },
  toneGo: {
    backgroundColor: theme.colors.accent,
  },
  toneNo: {
    backgroundColor: '#d8453b',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.96 }],
  },
  ctlCaption: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
    textAlign: 'center',
  },
});
