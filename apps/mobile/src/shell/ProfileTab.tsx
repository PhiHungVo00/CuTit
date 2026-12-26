/**
 * Tab Hồ sơ: khung tiêu đề "Hồ sơ" theo bản web (`ProfileScreen.tsx`) và
 * mục "Thử nghiệm" ở cuối chứa 4 nút 01–04 được chuyển từ màn chính.
 */
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import type { SubScreen } from '../screens/HomeScreen';

interface MenuItem {
  key: SubScreen;
  title: string;
  subtitle: string;
  testID: string;
  marker: string;
  markerBg: string;
}

const TEST_ITEMS: readonly MenuItem[] = [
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

export interface ProfileTabProps {
  onOpen: (screen: SubScreen) => void;
}

export function ProfileTab({ onOpen }: ProfileTabProps) {
  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <Text style={styles.title}>Hồ sơ</Text>
        </View>
      </View>

      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Thử nghiệm</Text>
        <View style={styles.list}>
          {TEST_ITEMS.map(item => (
            <Pressable
              key={item.key}
              testID={item.testID}
              accessibilityRole="button"
              accessibilityLabel={item.title}
              onPress={() => onOpen(item.key)}
              style={({ pressed }) => [
                styles.card,
                pressed && styles.cardPressed,
              ]}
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
    paddingBottom: 24,
    gap: 20,
  },
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
  },
  head: {
    backgroundColor: theme.colors.zonePassport,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.3,
    color: theme.colors.ink,
  },
  section: {
    gap: 10,
  },
  sectionTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 16,
    lineHeight: 22,
    color: theme.colors.heading,
    paddingHorizontal: 2,
  },
  list: {
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 72,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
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
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.heading,
  },
  cardBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  cardTitle: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 16,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  cardSubtitle: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  chevron: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 24,
    color: theme.colors.accentText,
    paddingLeft: 4,
  },
});
