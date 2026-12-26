import { Image, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { accountMessages } from '../i18n/account';
import { theme } from '../theme';
import { authColors, fonts } from './AuthParts';

export function AuthHero({ title, intro }: { title: string; intro?: string }) {
  const t = accountMessages.useT();
  return (
    <View style={intro ? styles.shadow : undefined}>
      <View style={[styles.hero, !intro && styles.simpleHero]}>
        <View style={styles.copy}>
          <View style={styles.eyebrow}>
            <View style={styles.mark} />
            <Text style={styles.eyebrowText}>{t('authEyebrow')}</Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {intro ? <Text style={styles.intro}>{intro}</Text> : null}
        </View>
        {intro ? (
          <View
            importantForAccessibility="no-hide-descendants"
            style={styles.art}
          >
            <Svg
              width={54}
              height={54}
              viewBox="0 0 54 54"
              style={styles.medallion}
            >
              <Circle
                cx={27}
                cy={27}
                r={26.5}
                fill={theme.colors.surface}
                stroke="#c4ccb7"
                strokeDasharray="3 2"
              />
            </Svg>
            <Image
              source={require('../assets/cutit/cutit-chao.webp')}
              resizeMode="contain"
              style={styles.mascot}
            />
            <Svg
              width={41.76}
              height={34.24}
              viewBox="0 0 100 82"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={styles.letter}
            >
              <Path
                d="M17 25h66v38q0 5-6 5H23q-6 0-6-5z"
                fill="#f3dfb3"
                stroke="#68545f"
                strokeWidth={2.5}
              />
              <Path
                d="m18 27 32 24 32-24"
                stroke="#68545f"
                strokeWidth={2.5}
                fill="#fff1d6"
              />
              <Path
                d="M47 44q-5-6-9 0-4 6 12 14 16-8 12-14-4-6-9 0l-3 3z"
                fill="#e9b2bd"
                stroke="#68545f"
                strokeWidth={2}
              />
              <Path
                d="m67 13 5 4m12-6-1 6m9 7 5 1"
                stroke="#ac9084"
                strokeWidth={2}
                fill="none"
              />
            </Svg>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shadow: {
    backgroundColor: authColors.layer,
    borderRadius: 20,
    paddingBottom: 2,
    marginBottom: -2,
  },
  hero: {
    minHeight: 114,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    paddingHorizontal: 9,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: authColors.panelEdge,
    backgroundColor: theme.colors.zonePassport,
  },
  simpleHero: { minHeight: 0 },
  copy: { flex: 1 },
  eyebrow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingLeft: 5,
  },
  mark: {
    width: 6,
    height: 6,
    borderRadius: 2,
    backgroundColor: authColors.headerInk,
    transform: [{ rotate: '17deg' }],
  },
  eyebrowText: {
    fontFamily: fonts.sansHeavy,
    fontSize: 8.5,
    lineHeight: 19,
    letterSpacing: 0.68,
    includeFontPadding: false,
    color: authColors.headerInk,
  },
  title: {
    fontFamily: fonts.display,
    fontSize: 26.75,
    lineHeight: 28,
    marginTop: 7,
    letterSpacing: -0.55,
    includeFontPadding: false,
    color: theme.colors.ink,
  },
  intro: {
    fontFamily: fonts.sans,
    fontSize: 12,
    lineHeight: 19,
    includeFontPadding: false,
    color: theme.colors.inkMuted,
  },
  art: {
    width: 72,
    minHeight: 85,
    alignSelf: 'stretch',
    justifyContent: 'center',
    alignItems: 'center',
  },
  medallion: { position: 'absolute' },
  mascot: {
    position: 'absolute',
    left: 0,
    bottom: 0,
    width: '70%',
    height: '100%',
    maxHeight: 135,
    alignSelf: 'flex-start',
  },
  letter: { position: 'absolute', right: 0, bottom: '1%' },
});
