/**
 * Màn Tiến độ học (`/tien-do`) — dựng theo web `ProgressScreen.tsx`
 * (`apps/mfe-learner/src/progress/`, `packages/ui/src/cu/cu-practice.css`, `cu-know.css`)
 * và ảnh mẫu `_ref/07-tien-do.png`.
 */
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { MoreIcon, MoreZoneHeader } from './MoreParts';
import type { SubRouteProps } from './index';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

const WEEKDAY_SHORT = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

export interface ProgressStatsSnapshot {
  streakDays: number;
  weekMinutes: number;
  levelLabel: string;
  dueCount: number;
  totalCards: number;
  dailyMinutes: number[];
}

const DEFAULT_SNAPSHOT: ProgressStatsSnapshot = {
  streakDays: 0,
  weekMinutes: 0,
  levelLabel: '—',
  dueCount: 0,
  totalCards: 0,
  dailyMinutes: [0, 0, 0, 0, 0, 0, 0],
};

function buildDayLabels() {
  const now = new Date();
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    return {
      key: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`,
      label: WEEKDAY_SHORT[d.getDay()],
      isToday: i === 6,
    };
  });
}

function MetricTile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.sampleRecord}>
      <Text style={styles.sampleValue}>{value}</Text>
      <Text style={styles.sampleLabel}>{label}</Text>
    </View>
  );
}

export function ProgressSubScreen({ open }: SubRouteProps) {
  const stats = DEFAULT_SNAPSHOT;
  const days = buildDayLabels();
  const maxMinutes = Math.max(10, ...stats.dailyMinutes);

  return (
    <ScrollView
      testID="progress-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="passport"
        eyebrow="NHẬT KÝ HỌC"
        title="Tiến độ học"
        marginBottom={12}
      />

      <View style={styles.stack}>
        {/* Thẻ hero .card.route-mock */}
        <View style={styles.mockCardEdge}>
          <View style={styles.mockCard}>
            <View style={styles.mockHero}>
              <View style={styles.mockHeroCopy}>
                <Text style={styles.heroEyebrow}>NHẬT KÝ HỌC</Text>
                <Text style={styles.heroTitle}>Nhịp học của bạn</Text>
                <Text style={styles.heroDesc}>
                  Chuỗi ngày, phút học, độ chính xác và thẻ cần ôn, tính ngay trên máy.
                </Text>
              </View>

              <View style={styles.mockArt} pointerEvents="none">
                <View style={styles.mockArtCircle} />
                <Image
                  source={cutitWave}
                  style={styles.mockCast}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <View style={styles.mockProp}>
                  <MoreIcon id="letter-note-prop" width={40} height={33} />
                </View>
              </View>
            </View>

            <View style={styles.metricsWrap}>
              <View style={styles.metricsRow}>
                <MetricTile value={`${stats.streakDays} ngày`} label="Chuỗi ngày học" />
                <MetricTile value={`${stats.weekMinutes} phút`} label="Học trong 7 ngày" />
              </View>
              <View style={styles.metricsRow}>
                <MetricTile value={stats.levelLabel} label="Trình độ" />
                <MetricTile value={String(stats.dueCount)} label="Thẻ cần ôn" />
              </View>
            </View>
          </View>
        </View>

        {/* Thẻ Ôn tập ngắt quãng */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>Ôn tập ngắt quãng</Text>
            <Text style={styles.sectionDesc}>
              Chưa có thẻ nào. Bài làm sai và từ bạn lưu sẽ vào đây để ôn đúng lúc sắp quên.
            </Text>
            <View style={styles.sectionActions}>
              <Pressable
                testID="progress-go-practice"
                accessibilityRole="button"
                accessibilityLabel="Đi luyện tập"
                onPress={() => open('/luyen-tap')}
                style={({ pressed }) => [
                  styles.quietBtn,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietBtnText}>Đi luyện tập</Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Thẻ Phút học 7 ngày qua */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>Phút học 7 ngày qua</Text>
            {stats.weekMinutes === 0 ? (
              <View style={styles.emptyWrap}>
                <Image
                  source={cutitThink}
                  style={styles.emptyCast}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <Text style={styles.emptyTitle}>Chưa có phút học nào</Text>
                <Text style={styles.emptyDesc}>
                  Học một bài ngắn, biểu đồ 7 ngày sẽ hiện ở đây.
                </Text>
                <Pressable
                  testID="progress-start-now"
                  accessibilityRole="button"
                  accessibilityLabel="Học ngay"
                  onPress={() => open('/')}
                  style={({ pressed }) => [
                    styles.ctaBtn,
                    pressed && styles.ctaBtnPressed,
                  ]}
                >
                  <Text style={styles.ctaText}>Học ngay</Text>
                </Pressable>
              </View>
            ) : (
              <View>
                <View style={styles.barsRow}>
                  {days.map((d, i) => {
                    const mins = stats.dailyMinutes[i] ?? 0;
                    const pct = (mins / maxMinutes) * 100;
                    return (
                      <View key={d.key} style={styles.barCol}>
                        {mins > 0 && (d.isToday || mins === maxMinutes) ? (
                          <Text style={styles.barVal}>{mins}</Text>
                        ) : null}
                        <View
                          style={[
                            styles.barFill,
                            {
                              height: `${pct}%`,
                              minHeight: mins > 0 ? 3 : 0,
                            },
                          ]}
                        />
                      </View>
                    );
                  })}
                </View>
                <View style={styles.barDaysRow}>
                  {days.map(d => (
                    <Text
                      key={d.key}
                      style={[styles.barDayLabel, d.isToday && styles.barDayToday]}
                    >
                      {d.label}
                    </Text>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>

        {/* Thẻ Độ chính xác theo kỹ năng */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>Độ chính xác theo kỹ năng</Text>
            <Text style={styles.sectionDesc}>
              Làm vài bài luyện tập để xem thống kê.
            </Text>
          </View>
        </View>

        {/* Nút Làm quen & xếp lớp */}
        <View style={styles.footerRow}>
          <Pressable
            testID="progress-placement"
            accessibilityRole="button"
            accessibilityLabel="Làm quen & xếp lớp"
            onPress={() => open('/bat-dau')}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>Làm quen & xếp lớp</Text>
          </Pressable>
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
  },
  stack: {
    gap: 14,
  },
  mockCardEdge: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  mockCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  mockHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.zonePassport,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.bookRim,
    borderStyle: 'dashed',
    paddingHorizontal: 12,
    paddingVertical: 12,
    minHeight: 137,
  },
  mockHeroCopy: {
    flex: 1,
    minWidth: 0,
  },
  heroEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: -0.7,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 6,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 12.5,
    lineHeight: 18.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  mockArt: {
    width: 82,
    height: 112,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    flexShrink: 0,
  },
  mockArtCircle: {
    position: 'absolute',
    top: 10,
    width: 62,
    height: 62,
    borderRadius: 31,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    borderStyle: 'dashed',
    backgroundColor: theme.colors.surface,
  },
  mockCast: {
    position: 'absolute',
    top: 6,
    left: 2,
    width: 58,
    height: 70,
  },
  mockProp: {
    position: 'absolute',
    right: 0,
    bottom: 2,
    width: 40,
    height: 33,
  },
  metricsWrap: {
    paddingHorizontal: 12,
    paddingTop: 12,
    paddingBottom: 14,
    gap: 6,
  },
  metricsRow: {
    flexDirection: 'row',
    gap: 6,
  },
  sampleRecord: {
    flex: 1,
    minWidth: 0,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 9,
    paddingHorizontal: 9,
    paddingVertical: 8,
  },
  sampleValue: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sampleLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 11,
    lineHeight: 15,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  mockSection: {
    paddingHorizontal: 12,
    paddingTop: 14,
    paddingBottom: 14,
    gap: 9,
  },
  sectionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    letterSpacing: -0.36,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  sectionDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  sectionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
    paddingTop: 4,
  },
  quietBtn: {
    alignSelf: 'flex-start',
    minHeight: 48,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  emptyWrap: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 4,
    paddingBottom: 4,
  },
  emptyCast: {
    width: 96,
    height: 96,
  },
  emptyTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  emptyDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    maxWidth: 280,
    includeFontPadding: false,
  },
  ctaBtn: {
    minHeight: 46,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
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
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    height: 128,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  barCol: {
    flex: 1,
    height: '100%',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 3,
  },
  barVal: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 15,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  barFill: {
    width: '100%',
    maxWidth: 28,
    backgroundColor: theme.colors.accentText,
    borderTopLeftRadius: 5,
    borderTopRightRadius: 5,
  },
  barDaysRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 5,
  },
  barDayLabel: {
    flex: 1,
    textAlign: 'center',
    fontFamily: theme.fonts.body,
    fontSize: 11,
    lineHeight: 15,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  barDayToday: {
    fontFamily: theme.fonts.bodyExtraBold,
    color: theme.colors.ink,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
});
