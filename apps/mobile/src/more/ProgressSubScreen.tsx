/**
 * Màn Tiến độ học (`/tien-do`) — dựng theo web `ProgressScreen.tsx`
 * (`apps/mfe-learner/src/progress/`, `packages/ui/src/cu/cu-practice.css`, `cu-know.css`)
 * và ảnh mẫu `_ref/07-tien-do.png`.
 */
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { dayKey, getCurrentStreak, getDueCards, useLearningState } from '../lesson/learningStore';
import { learnerFullMessages } from '../i18n/learner';
import { exerciseMessages, pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { MoreIcon, MoreZoneHeader } from './MoreParts';
import { DailyQuestPanel } from '../lesson/DailyQuestReview';
import { debugNetwork } from '../networkUrls';
import type { SubRouteProps } from './index';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const skillLabels: Record<string, string> = {
  meaning: 'Từ vựng', listen: 'Nghe', fill: 'Điền từ', build: 'Ghép câu',
  tone: 'Thanh điệu', pronoun: 'Xưng hô', dialect: 'Phương ngữ', speak: 'Phát âm',
  situation: 'Tình huống', story: 'Nghe truyện', pickImage: 'Chọn hình',
  listenPick: 'Nghe và chọn', assemble: 'Ghép tiếng',
};

function MetricTile({ value, label }: { value: string; label: string }) {
  return (
    <View style={styles.sampleRecord}>
      <Text style={styles.sampleValue}>{value}</Text>
      <Text style={styles.sampleLabel}>{label}</Text>
    </View>
  );
}

export function ProgressSubScreen({ open }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const tp = pathFullMessages.useT();
  const te = exerciseMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    const wdKey = `wd.${d.getDay()}` as Parameters<typeof tp>[0];
    return {
      key: dayKey(d),
      label: tp(wdKey),
      isToday: i === 6,
    };
  });
  const dailySeconds = days.map(day => learning.studySecondsByDay[day.key] ?? 0);
  const stats = {
    streakDays: getCurrentStreak(learning.xpByDay, new Date(), learning.frozenDays),
    weekMinutes: Math.floor(dailySeconds.reduce((sum, sec) => sum + sec, 0) / 60),
    dailyMinutes: dailySeconds.map(sec => Math.floor(sec / 60)),
    levelLabel: levels[(learning.onboarding?.level ?? 0) - 1] ?? '—',
    dueCount: getDueCards(learning.srs).length,
    totalCards: Object.keys(learning.srs).length,
  };
  const skills = new Map<string, { correct: number; total: number }>();
  for (const attempt of learning.attempts) {
    const kindKey = `kind.${attempt.skill}` as Parameters<typeof te>[0];
    const label = lang === 'en' ? (te(kindKey) ?? attempt.skill) : (skillLabels[attempt.skill] ?? attempt.skill);
    const entry = skills.get(label) ?? { correct: 0, total: 0 };
    entry.total++;
    if (attempt.correct) entry.correct++;
    skills.set(label, entry);
  }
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
        eyebrow={t('progressEyebrow')}
        title={t('progressTitle')}
        marginBottom={12}
      />

      <View style={styles.stack}>
        {debugNetwork && <DailyQuestPanel open={open} />}
        {/* Thẻ hero .card.route-mock */}
        <View style={styles.mockCardEdge}>
          <View style={styles.mockCard}>
            <View style={styles.mockHero}>
              <View style={styles.mockHeroCopy}>
                <Text style={styles.heroEyebrow}>{t('progressEyebrow')}</Text>
                <Text style={styles.heroTitle}>{t('progressHeroTitle')}</Text>
                <Text style={styles.heroDesc}>
                  {t('progressHeroCopy')}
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
                <MetricTile value={t(stats.streakDays === 1 ? 'dayOne' : 'days', { n: stats.streakDays })} label={t('streak')} />
                <MetricTile value={t('minutes', { n: stats.weekMinutes })} label={t('week')} />
              </View>
              <View style={styles.metricsRow}>
                <MetricTile value={stats.levelLabel} label={t('level')} />
                <MetricTile value={String(stats.dueCount)} label={t('dueTile')} />
              </View>
            </View>
          </View>
        </View>

        {/* Thẻ Ôn tập ngắt quãng */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>{t('srsTitle')}</Text>
            <Text style={styles.sectionDesc}>
              {stats.totalCards
                ? (lang === 'en' ? t('dueToday', { due: stats.dueCount, total: stats.totalCards }) : `${stats.dueCount} thẻ đến hạn · ${stats.totalCards} thẻ đã lưu`)
                : t('srsEmpty')}
            </Text>
            <View style={styles.sectionActions}>
              <Pressable
                testID="progress-go-practice"
                accessibilityRole="button"
                accessibilityLabel={stats.totalCards ? tp('reviewTitle') : t('practiceLink')}
                onPress={() => open(stats.totalCards ? '/on-tap' : '/luyen-tap')}
                style={({ pressed }) => [
                  styles.quietBtn,
                  pressed && styles.pressedSoft,
                ]}
              >
                <Text style={styles.quietBtnText}>{stats.totalCards ? tp('reviewTitle') : t('practiceLink')}</Text>
              </Pressable>
            </View>
          </View>
        </View>

        {/* Thẻ Phút học 7 ngày qua */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>{t('weekTitle')}</Text>
            {stats.weekMinutes === 0 ? (
              <View style={styles.emptyWrap}>
                <Image
                  source={cutitThink}
                  style={styles.emptyCast}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <Text style={styles.emptyTitle}>{t('weekEmptyTitle')}</Text>
                <Text style={styles.emptyDesc}>
                  {t('weekEmptyBody')}
                </Text>
                <Pressable
                  testID="progress-start-now"
                  accessibilityRole="button"
                  accessibilityLabel={t('startNow')}
                  onPress={() => open('/')}
                  style={({ pressed }) => [
                    styles.ctaBtn,
                    pressed && styles.ctaBtnPressed,
                  ]}
                >
                  <Text style={styles.ctaText}>{t('startNow')}</Text>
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
            <Text style={styles.sectionTitle}>{t('accTitle')}</Text>
            {skills.size ? [...skills].map(([label, result]) => <Text key={label} style={styles.sectionDesc}>
              {label} · {Math.round(100 * result.correct / result.total)}% ({result.correct}/{result.total})
            </Text>) : <Text style={styles.sectionDesc}>
              {t('accEmpty')}
            </Text>}
          </View>
        </View>

        {/* Nút Làm quen & xếp lớp */}
        <View style={styles.footerRow}>
          <Pressable
            testID="progress-placement"
            accessibilityRole="button"
            accessibilityLabel={t('doPlacement')}
            onPress={() => open('/bat-dau')}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{t('doPlacement')}</Text>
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
    fontSize: 20,
    lineHeight: 24,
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
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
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
    fontSize: 15,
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
