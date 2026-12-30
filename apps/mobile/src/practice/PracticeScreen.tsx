/**
 * Tab Luyện tập — dựng theo web `/luyen-tap-chung`
 * (`apps/host-shell/src/screens/luyen-tap/PracticeHub.tsx`, `exploreI18n.ts`,
 * `packages/ui/src/cu/cu-practice.css` và ảnh mẫu `_ref/03-luyen-tap-chung.png`).
 */
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { exploreMessages } from '../i18n/messages';
import { MoreIcon } from '../more/MoreParts';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

interface PracticeCardItem {
  key: 'phat-am' | 'phong-thanh' | 'luyen-tap' | 'ghep-cau' | 'phuong-ngu' | 'xung-ho' | 'van-hoa';
  tabKey: 'tabTone' | 'tabDrill' | 'tabBuild' | 'tabLookup';
  icon: CuIconId;
}

const PRACTICE_CARDS: readonly PracticeCardItem[] = [
  { key: 'phat-am', tabKey: 'tabTone', icon: 'mic' },
  { key: 'phong-thanh', tabKey: 'tabTone', icon: 'mic' },
  { key: 'luyen-tap', tabKey: 'tabDrill', icon: 'flag' },
  { key: 'ghep-cau', tabKey: 'tabBuild', icon: 'book' },
  { key: 'phuong-ngu', tabKey: 'tabLookup', icon: 'flag' },
  { key: 'xung-ho', tabKey: 'tabLookup', icon: 'book' },
  { key: 'van-hoa', tabKey: 'tabLookup', icon: 'stamp' },
];

const SPINE_BARS = Array.from({ length: 28 }, (_, i) => i);

export interface PracticeScreenProps {
  onOpenRoute?: (route: string) => void;
}

export function PracticeScreen({ onOpenRoute }: PracticeScreenProps = {}) {
  const t = exploreMessages.useT();
  const { width } = useWindowDimensions();
  const tourScroll = useTourScroll(['practice-review', 'phat-am', 'ghep-cau']);
  const openCard = (card: PracticeCardItem) => {
    onOpenRoute?.(`/${card.key}`);
  };

  return (
    <ScrollView
      ref={tourScroll.scrollRef}
      onScroll={tourScroll.onScroll}
      scrollEventThrottle={32}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Đầu trang (.app-head) vùng practice */}
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <View style={styles.headCopy}>
            <View style={styles.eyebrowRow}>
              <View style={styles.eyebrowMark} />
              <Text style={styles.eyebrowText}>{t('practiceEyebrow')}</Text>
            </View>
            <Text accessibilityRole="header" style={styles.title}>
              {t('exploreTitle')}
            </Text>
          </View>
          {width > 600 ? (
            <View accessible={false} importantForAccessibility="no-hide-descendants" style={styles.folio}>
              <MoreIcon id="card-book-prop" width={40} height={33} />
              <Text style={styles.folioText}>{t('practiceFolio')}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Thẻ chính (.practice-hero.card.with-mascot.notebook) */}
      <View style={styles.heroEdge}>
        <View style={styles.heroOuterBorder}>
          <View style={styles.heroInner}>
            {/* Gáy sổ chấm dọc bên trái (.notebook:before) */}
            <View style={styles.notebookSpine} pointerEvents="none">
              {SPINE_BARS.map(i => (
                <View key={i} style={styles.spineDash} />
              ))}
            </View>

            {/* Nét chấm đôi góc phải trên (.notebook:after) */}
            <Svg
              width={39}
              height={12}
              viewBox="0 0 39 12"
              style={styles.notebookDots}
              pointerEvents="none"
            >
              <Line
                x1={0}
                y1={1}
                x2={39}
                y2={1}
                stroke={theme.colors.notebookDots}
                strokeWidth={2}
                strokeDasharray="2 3"
              />
              <Line
                x1={0}
                y1={11}
                x2={39}
                y2={11}
                stroke={theme.colors.notebookDots}
                strokeWidth={2}
                strokeDasharray="2 3"
              />
            </Svg>

            <View style={styles.heroCopy}>
              <Text style={styles.heroKicker}>{t('heroKicker')}</Text>
              <Text
                style={styles.heroTitle}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {t('on-tap.label')}
              </Text>
              <Text style={styles.heroDesc}>
                {t('on-tap.desc')}
              </Text>

              <Pressable
                ref={tourTarget('practice-review')}
                testID="practice-review-cta"
                accessibilityRole="button"
                accessibilityLabel={`${t('start')}: ${t('on-tap.label')}`}
                onPress={() => onOpenRoute?.('/on-tap')}
                style={({ pressed }) => [
                  styles.ctaBtn,
                  pressed && styles.ctaBtnPressed,
                ]}
              >
                <Text style={styles.ctaText}>{t('start')}</Text>
                <View style={styles.ctaArrow}>
                  <CuIcon
                    id="back"
                    size={16}
                    color={theme.colors.accentInk}
                  />
                </View>
              </Pressable>
            </View>

            <Image
              source={cutitThink}
              style={styles.mascot}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
          </View>
        </View>
      </View>

      {/* Lưới thẻ phụ (.grid > .feature.card.feature-leaf) */}
      <View style={styles.grid}>
        {PRACTICE_CARDS.map((card, index) => {
          const isEven = (index + 1) % 2 === 0;
          const title = t(`${card.key}.label`);
          const desc = t(`${card.key}.desc`);
          return (
            <View
              key={card.key}
              ref={card.key === 'phat-am' ? tourTarget('phat-am') : card.key === 'ghep-cau' ? tourTarget('ghep-cau') : undefined}
              collapsable={false}
              style={[
                styles.featureCard,
                isEven ? styles.featureTopGreen : styles.featureTopRim,
              ]}
            >
              {/* Nếp gấp góc phải trên (.feature:after) */}
              <View style={styles.cornerNotch} pointerEvents="none" />

              <View style={styles.featureTab}>
                <View style={styles.featureIconBox}>
                  <CuIcon id={card.icon} size={22} />
                </View>
                <Text style={styles.featureTabText}>{t(card.tabKey)}</Text>
              </View>

              <Text style={styles.featureTitle}>{title}</Text>
              <Text style={styles.featureDesc}>{desc}</Text>

              <Pressable
                testID={`practice-card-${card.key}`}
                accessibilityRole="button"
                accessibilityLabel={`${t('open')}: ${title}`}
                onPress={() => openCard(card)}
                style={({ pressed }) => [
                  styles.openBtn,
                  pressed && styles.openBtnPressed,
                ]}
              >
                <Text style={styles.openText}>{t('open')}</Text>
                <View style={styles.openArrow}>
                  <CuIcon
                    id="back"
                    size={13}
                    color={theme.colors.accentText}
                  />
                </View>
              </Pressable>
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 20,
  },
  // Đầu trang vùng practice
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
    marginBottom: 16,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    minHeight: 76,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  headCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
  },
  folio: {
    alignItems: 'center',
    gap: 2,
    flexShrink: 0,
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  folioText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 9.5,
    lineHeight: 12,
    color: theme.colors.headerInk,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 8,
    backgroundColor: theme.colors.zonePractice,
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
    fontSize: 9,
    lineHeight: 13,
    letterSpacing: 0.72,
    color: theme.colors.headerInk,
    includeFontPadding: false,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 31,
    letterSpacing: -0.5,
    color: theme.colors.ink,
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  // Thẻ chính notebook
  heroEdge: {
    borderRadius: 22,
    marginBottom: 14,
    boxShadow: `0 3px 0 ${theme.colors.notebookEdge}`,
  },
  heroOuterBorder: {
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.notebookBorder,
    borderLeftWidth: 1.5,
    borderLeftColor: theme.colors.accentText,
    borderRadius: 22,
    paddingLeft: 1.5,
    overflow: 'hidden',
  },
  heroInner: {
    position: 'relative',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.zonePractice,
    borderLeftWidth: 1.5,
    borderLeftColor: theme.colors.accentText,
    borderTopLeftRadius: 20,
    borderBottomLeftRadius: 20,
    borderTopRightRadius: 21,
    borderBottomRightRadius: 21,
    paddingTop: 13,
    paddingBottom: 13,
    paddingLeft: 21,
    paddingRight: 13,
    overflow: 'hidden',
  },
  notebookSpine: {
    position: 'absolute',
    left: 6.5,
    top: 13,
    bottom: 13,
    width: 5,
    gap: 7,
    overflow: 'hidden',
  },
  spineDash: {
    width: 5,
    height: 3,
    backgroundColor: theme.colors.notebookSpine,
  },
  notebookDots: {
    position: 'absolute',
    right: 12,
    top: 9,
  },
  heroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroKicker: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 15,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.9,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 5,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    marginBottom: 10,
    includeFontPadding: false,
  },
  ctaBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 9,
    minHeight: 46,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    marginBottom: 3,
  },
  ctaBtnPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaArrow: {
    transform: [{ rotate: '180deg' }],
  },
  mascot: {
    width: 93,
    height: 112,
    flexShrink: 0,
  },
  // Lưới thẻ phụ
  grid: {
    gap: 10,
  },
  featureCard: {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderTopWidth: 3,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 4,
    alignItems: 'flex-start',
  },
  featureTopRim: {
    borderTopColor: theme.colors.bookRim,
  },
  featureTopGreen: {
    borderTopColor: theme.colors.accentText,
  },
  cornerNotch: {
    position: 'absolute',
    width: 20,
    height: 20,
    right: -1,
    top: -1,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderBottomLeftRadius: 9,
    backgroundColor: theme.colors.canvas,
  },
  featureTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  featureIconBox: {
    width: 34,
    height: 34,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.zonePractice,
    alignItems: 'center',
    justifyContent: 'center',
  },
  featureTabText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.78,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  featureTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 25,
    letterSpacing: -0.35,
    color: theme.colors.ink,
    marginTop: 2,
    includeFontPadding: false,
  },
  featureDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  openBtn: {
    minWidth: 44,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingRight: 8,
  },
  openBtnPressed: {
    opacity: 0.7,
    transform: [{ translateY: 1 }],
  },
  openText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 16,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  openArrow: {
    transform: [{ rotate: '135deg' }],
  },
});
