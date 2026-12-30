/**
 * Diều giấy trên đồng lúa ở lần nhận XP đầu tiên trong ngày.
 * Hình và số đo lấy từ `apps/mfe-path/src/motivation/EarnedMoment.tsx`; app chỉ cho diều bay vào, không làm mặt trời mọc.
 */
import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import { pathFullMessages } from '../i18n/lesson';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import { dayKey, getCurrentStreak, useLearningState } from './learningStore';

/** Đọc trước khi ghi XP: chỉ lần nhận đầu ngày mới có cảnh này. */
export function isFirstXpOfDay(xpByDay: Record<string, number>, now = new Date()): boolean {
  return !xpByDay[dayKey(now)];
}

export function EarnedMoment() {
  const { xpByDay, frozenDays } = useLearningState();
  const days = getCurrentStreak(xpByDay, new Date(), frozenDays);
  const t = pathFullMessages.useT();
  const reduceMotion = useReduceMotion();
  const milestone = days % 7 === 0 || days === 30 || days === 100 || days === 365;
  const flight = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduceMotion || days < 1) {
      flight.setValue(1);
      return;
    }
    const animation = Animated.timing(flight, {
      toValue: 1, delay: 600, duration: milestone ? 1100 : 630, easing: Easing.out(Easing.quad), useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [days, flight, milestone, reduceMotion]);
  if (days < 1) return null;
  const from = milestone ? { x: -65, y: 42 } : { x: -8, y: 7 };
  return (
    <View testID="earned-moment" style={styles.card}>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="kite-sky" x1="0" y1="0" x2="1" y2="0.27">
            <Stop offset="0" stopColor="#fff2c6" />
            <Stop offset="0.54" stopColor="#fff8e2" />
            <Stop offset="1" stopColor="#d4f1eb" />
          </LinearGradient>
        </Defs>
        <Rect width={100} height={100} fill="url(#kite-sky)" />
      </Svg>
      <Text style={styles.text}>{t('streak', { n: days })}</Text>
      <View style={styles.scene} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width={124} height={58} viewBox="0 0 124 58">
          <Circle fill="#ffbd45" cx={40} cy={36} r={13} />
          <Path fill="#a7d2ad" d="M8 51Q25 29 57 41T96 37Q110 30 124 31V58H8Z" />
          <Path fill="#77ab77" d="M0 58Q30 31 84 49T124 44V58Z" />
          <Path fill="#f8d56e" d="M28 58Q76 35 124 40V58Z" />
          <Path fill="#427954" d="M62 58Q98 44 124 45V58Z" />
          <Path fill="#fffcdb" d="M31 58Q53 48 71 47Q52 52 45 58Z" />
        </Svg>
        <Animated.View style={[styles.kite, { transform: [
          { translateX: flight.interpolate({ inputRange: [0, 1], outputRange: [from.x, 0] }) },
          { translateY: flight.interpolate({ inputRange: [0, 0.6, 1], outputRange: [from.y, -2, 0] }) },
        ] }]}>
          <Svg width={124} height={58} viewBox="0 0 124 58">
            <G stroke="#673c29" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round" fill="none">
              <Path d="M29 49Q54 17 84 19" strokeWidth={1} />
              <Path d="M81 29q3 8-10 6T59 41" />
              <Path fill="#fa8a54" d="M74 34l-5-3v7l6-3z" />
              <Path fill="#e56240" d="M71 15L93 5l7 21-20 5Z" />
              <Path fill="#ffe38a" d="M71 15l14 5-5 11Zm22-10-8 15 15 6Z" />
            </G>
            {milestone && <Path fill="#c56b17" d="M58 8l1.7 5L65 15l-5.3 2-1.7 5-2-5-5-2 5-2zm52 9 1 3 4 2-4 1-1 4-1-4-4-1 4-2z" />}
          </Svg>
        </Animated.View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', alignSelf: 'center',
    width: '100%', maxWidth: 400, paddingLeft: 14, overflow: 'hidden', borderRadius: theme.radius.md,
    backgroundColor: '#fff8e2',
  },
  text: { flex: 1, fontFamily: theme.fonts.bodyExtraBold, fontSize: 15, lineHeight: 20, color: theme.colors.ink },
  scene: { width: 124, height: 58, alignSelf: 'flex-end' },
  kite: { ...StyleSheet.absoluteFill },
});
