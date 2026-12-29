/** Biểu tượng hai lá cờ và tên hoạt động, khớp `apps/mfe-learner/src/friends/ActivityHeading.tsx`. */
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { theme } from '../theme';

export function ActivityHeading({ title }: { title: string }) {
  return (
    <View style={styles.row}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width={34} height={34} viewBox="0 0 48 48">
          <G stroke="#59453b" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
            <Path d="M14 39 33 6m-17 0 18 33" strokeWidth={3.5} fill="none" />
            <Path d="m32 7 10 12-17 1z" fill="#a1cbb1" />
            <Path d="M17 7 5 19l19 1z" fill="#facf70" />
            <Circle cx={24} cy={30} r={7} fill="#fff6e4" />
            <Path d="m21 30 2 2 4-5" fill="none" strokeWidth={2.3} />
          </G>
        </Svg>
      </View>
      <Text accessibilityRole="header" style={styles.title}>{title}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: {
    flex: 1,
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
});
