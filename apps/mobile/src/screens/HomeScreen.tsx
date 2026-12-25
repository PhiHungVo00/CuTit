import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { theme } from '../theme';

export type SubScreen = 'login' | 'remote' | 'record' | 'call';

export interface HomeScreenProps {
  onOpen: (screen: SubScreen) => void;
}

interface MenuItem {
  key: SubScreen;
  title: string;
  subtitle: string;
  testID: string;
  marker: string;
  markerBg: string;
}

const MENU_ITEMS: readonly MenuItem[] = [
  {
    key: 'login',
    title: 'Đăng nhập',
    subtitle: 'Tài khoản khách và phiên làm việc',
    testID: 'nav-login',
    marker: '01',
    markerBg: theme.colors.zonePassport,
  },
  {
    key: 'remote',
    title: 'Bài tập nạp động',
    subtitle: 'Thử tải màn bài tập từ xa',
    testID: 'nav-remote',
    marker: '02',
    markerBg: theme.colors.zonePractice,
  },
  {
    key: 'record',
    title: 'Ghi âm',
    subtitle: 'Thử thu âm giọng nói trên máy',
    testID: 'nav-record',
    marker: '03',
    markerBg: theme.colors.zoneStory,
  },
  {
    key: 'call',
    title: 'Gọi thử',
    subtitle: 'Thử màn gọi với Bé Cu Tít',
    testID: 'nav-call',
    marker: '04',
    markerBg: theme.colors.zoneFriends,
  },
];

// Nguồn gốc ảnh: packages/ui/assets/cutit/cutit-chao.webp
// Cần chép sang apps/mobile/src/assets/cutit-chao.webp trước khi chạy bundler.
const cutitChaoImage = require('../assets/cutit-chao.webp');

export function HomeScreen({ onOpen }: HomeScreenProps) {
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.hero}>
        <Image
          source={cutitChaoImage}
          style={styles.mascot}
          resizeMode="contain"
          accessibilityLabel="Bé Cu Tít đang chào bạn"
        />
        <View style={styles.heroText}>
          <Text style={styles.title}>Bé Cu Tít</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText}>Bản làm thử React Native</Text>
          </View>
        </View>
      </View>

      <View style={styles.list}>
        {MENU_ITEMS.map(item => (
          <Pressable
            key={item.key}
            testID={item.testID}
            accessibilityRole="button"
            accessibilityLabel={item.title}
            onPress={() => onOpen(item.key)}
            style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
          >
            <View style={[styles.marker, { backgroundColor: item.markerBg }]}>
              <Text style={styles.markerText}>{item.marker}</Text>
            </View>
            <View style={styles.cardBody}>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardSubtitle}>{item.subtitle}</Text>
            </View>
            <Text style={styles.chevron} accessible={false}>
              ›
            </Text>
          </Pressable>
        ))}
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
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.xxl,
    paddingBottom: theme.spacing.xxl,
    gap: theme.spacing.xl,
  },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.lg,
    backgroundColor: theme.colors.zoneTrail,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
  },
  mascot: {
    width: 88,
    height: 88,
    flexShrink: 0,
  },
  heroText: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing.sm,
    alignItems: 'flex-start',
  },
  title: {
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  badge: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  badgeText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '700',
    color: theme.colors.accentText,
  },
  list: {
    gap: theme.spacing.md,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: 76,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  cardPressed: {
    backgroundColor: theme.colors.surface2,
    borderBottomWidth: 1,
    transform: [{ translateY: 2 }],
  },
  marker: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  markerText: {
    fontSize: 15,
    fontWeight: '800',
    color: theme.colors.heading,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  cardSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  chevron: {
    fontSize: 24,
    lineHeight: 24,
    fontWeight: '600',
    color: theme.colors.accentText,
    paddingLeft: theme.spacing.xs,
  },
});
