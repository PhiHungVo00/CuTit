/**
 * Tab Luyện tập — dựng theo web `/luyen-tap-chung`
 * (`apps/host-shell/src/screens/luyen-tap/PracticeHub.tsx`, `exploreI18n.ts`,
 * `packages/ui/src/cu/cu-practice.css` và ảnh mẫu `_ref/03-luyen-tap-chung.png`).
 */
import {
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Line } from 'react-native-svg';
import { theme } from '../theme';
import { CuIcon, type CuIconId } from '../ui/CuIcon';

const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

interface PracticeCardItem {
  key: string;
  tab: string;
  icon: CuIconId;
  title: string;
  desc: string;
}

const PRACTICE_CARDS: readonly PracticeCardItem[] = [
  {
    key: 'phat-am',
    tab: 'THANH ĐIỆU',
    icon: 'mic',
    title: 'Phát âm',
    desc: 'Luyện sáu thanh điệu với biểu đồ cao độ.',
  },
  {
    key: 'phong-thanh',
    tab: 'THANH ĐIỆU',
    icon: 'mic',
    title: 'Phòng thanh điệu',
    desc: 'Phân biệt thanh ngang, sắc và huyền.',
  },
  {
    key: 'luyen-tap',
    tab: 'LUYỆN CÂU',
    icon: 'flag',
    title: 'Luyện tập theo câu',
    desc: 'Tám bài mỗi lượt, bài sai quay lại để ôn.',
  },
  {
    key: 'ghep-cau',
    tab: 'GHÉP CÂU',
    icon: 'book',
    title: 'Ghép câu',
    desc: 'Xếp từ thành câu đúng trật tự, xem giải thích khi sai.',
  },
  {
    key: 'phuong-ngu',
    tab: 'TRA CỨU',
    icon: 'flag',
    title: 'Phương ngữ',
    desc: 'Khám phá cách gọi khác nhau giữa các miền.',
  },
  {
    key: 'xung-ho',
    tab: 'TRA CỨU',
    icon: 'book',
    title: 'Cách xưng hô',
    desc: 'Chọn người đối diện để xem lời chào.',
  },
  {
    key: 'van-hoa',
    tab: 'TRA CỨU',
    icon: 'stamp',
    title: 'Cẩm nang văn hóa',
    desc: 'Khám phá lời chào, phép lịch sự và phong tục Việt Nam.',
  },
];

const SPINE_BARS = Array.from({ length: 28 }, (_, i) => i);

export interface PracticeScreenProps {
  onOpenRoute?: (route: string) => void;
}

export function PracticeScreen({ onOpenRoute }: PracticeScreenProps = {}) {
  const notifyComingSoon = (title: string) => {
    Alert.alert(
      title,
      `Màn “${title}” đang được chuyển sang bản React Native.`,
      [{ text: 'Đóng' }],
    );
  };

  const openCard = (card: PracticeCardItem) => {
    if (onOpenRoute) {
      onOpenRoute(`/${card.key}`);
    } else {
      notifyComingSoon(card.title);
    }
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Đầu trang (.app-head) vùng practice */}
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowMark} />
            <Text style={styles.eyebrowText}>SỔ ÔN · XÓM CU TÍT</Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            Luyện tập
          </Text>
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
              <Text style={styles.heroKicker}>MỘT LƯỢT ÔN NGẮN</Text>
              <Text
                style={styles.heroTitle}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                Ôn tập hôm nay
              </Text>
              <Text style={styles.heroDesc}>
                Làm lại câu sai gần đây và ôn thẻ đến hạn.
              </Text>

              <Pressable
                testID="practice-review-cta"
                accessibilityRole="button"
                accessibilityLabel="Ôn ngay: Ôn tập hôm nay"
                onPress={() => {
                  if (onOpenRoute) {
                    onOpenRoute('/on-tap');
                  } else {
                    notifyComingSoon('Ôn tập hôm nay');
                  }
                }}
                style={({ pressed }) => [
                  styles.ctaBtn,
                  pressed && styles.ctaBtnPressed,
                ]}
              >
                <Text style={styles.ctaText}>Ôn ngay</Text>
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
          return (
            <View
              key={card.key}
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
                <Text style={styles.featureTabText}>{card.tab}</Text>
              </View>

              <Text style={styles.featureTitle}>{card.title}</Text>
              <Text style={styles.featureDesc}>{card.desc}</Text>

              <Pressable
                testID={`practice-card-${card.key}`}
                accessibilityRole="button"
                accessibilityLabel={`Mở: ${card.title}`}
                onPress={() => openCard(card)}
                style={({ pressed }) => [
                  styles.openBtn,
                  pressed && styles.openBtnPressed,
                ]}
              >
                <Text style={styles.openText}>Mở</Text>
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
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 11,
    paddingVertical: 10,
    gap: 6,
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
    lineHeight: 19.5,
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
