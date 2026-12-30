/**
 * Màn Tiến độ học (`/tien-do`) — dựng theo web `ProgressScreen.tsx`
 * (`apps/mfe-learner/src/progress/`, `packages/ui/src/cu/cu-practice.css`, `cu-know.css`)
 * và ảnh mẫu `_ref/07-tien-do.png`.
 */
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { theme } from '../theme';
import { dayKey, getCurrentStreak, getDueCards, getLearningState, useLearningState, type SrsCard } from '../lesson/learningStore';
import { onAccountLocked, session } from '../auth/session';
import { isDeletingAccount } from '../auth/deleteAccount';
import { stopSample } from '../audio/playSample';
import { CardReview } from '../lesson/ReviewScreen';
import { learnerFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { MoreIcon, MoreZoneHeader } from './MoreParts';
import { DAILY_QUEST_PREVIEW, DailyQuestPanel } from '../lesson/DailyQuestReview';
import type { SubRouteProps } from './index';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');

const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const WEEKDAYS = {
  vi: ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};
type ProgressSkill = 'pronunciation' | 'honorific' | 'drill' | 'sentence' | 'dialect' | 'vision' | 'conversation';
// RN stores exercise kinds; use the same displayed skill categories as Web without changing any recorded attempt.
const skillCategory: Record<string, ProgressSkill> = {
  pronunciation: 'pronunciation', tone: 'pronunciation', speak: 'pronunciation', assemble: 'pronunciation',
  honorific: 'honorific', pronoun: 'honorific', situation: 'honorific',
  drill: 'drill', meaning: 'drill', listen: 'drill', fill: 'drill', story: 'drill', pickImage: 'drill', listenPick: 'drill',
  sentence: 'sentence', build: 'sentence', dialect: 'dialect', vision: 'vision', conversation: 'conversation',
};

function nextDueLabel(srs: Record<string, SrsCard>, now: Date, lang: 'vi' | 'en'): string | null {
  let earliest = Infinity;
  for (const card of Object.values(srs)) {
    const due = Date.parse(card.dueAt);
    if (due > now.getTime() && due < earliest) earliest = due;
  }
  if (!Number.isFinite(earliest)) return null;
  const next = new Date(earliest);
  const days = Math.round(
    (new Date(next.getFullYear(), next.getMonth(), next.getDate()).getTime() -
      new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86_400_000,
  );
  if (lang === 'en') return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
  return days <= 0 ? 'hôm nay' : days === 1 ? 'ngày mai' : `${days} ngày nữa`;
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
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  // Snapshot chỉ sống trong lần ôn của đúng người học; ref là hàng rào
  // đồng bộ cho callback cũ trước khi React kịp gỡ thẻ khỏi màn.
  type Review = { cards: SrsCard[] };
  const [reviewing, setReviewing] = useState<Review | null>(null);
  const [reviewBlocked, setReviewBlocked] = useState(false);
  const activeReview = useRef<Review | null>(null);
  const mounted = useRef(false);
  const invalidated = useRef(false);
  const canStart = () => mounted.current && !invalidated.current && !session.blockedReason() && !isDeletingAccount();
  const canReview = (review: Review) => canStart() && activeReview.current === review;
  const closeReview = (review: Review) => {
    if (!canReview(review)) return false;
    activeReview.current = null;
    stopSample();
    setReviewing(null);
    return true;
  };
  const startReview = () => {
    if (!canStart() || activeReview.current) return;
    const cards = getDueCards(getLearningState().srs).slice(0, 20);
    if (!cards.length) return;
    const review = { cards };
    activeReview.current = review;
    setReviewing(review);
  };
  useEffect(() => {
    mounted.current = true;
    let owner: string | null | undefined;
    let boundarySeen = false;
    const invalidate = () => {
      invalidated.current = true;
      if (activeReview.current) stopSample();
      activeReview.current = null;
      if (mounted.current) {
        setReviewing(null);
        setReviewBlocked(true);
      }
    };
    const off = session.onUserChange(event => {
      boundarySeen = true;
      const alwaysEnd = event.reason === 'deleted' || event.reason === 'remote-deleted' ||
        event.reason === 'signed-out' || event.reason === 'merged-elsewhere' ||
        event.reason === 'pending-deletion' || event.reason === 'merged';
      // Đổi mật khẩu / nâng cấp cùng ID đã biết không đổi người học.
      if (alwaysEnd || !owner || event.userId !== owner) invalidate();
    });
    const offBeforeEnd = session.onBeforeEnd(async () => { invalidate(); });
    const offLocked = onAccountLocked(invalidate);
    // Chỉ đọc ID phiên trên máy, không tạo khách hay lấy token qua mạng.
    void session.info().then(info => {
      if (mounted.current && !boundarySeen) owner = info?.userId ?? null;
    }).catch(() => undefined);
    return () => {
      mounted.current = false;
      if (activeReview.current) stopSample();
      activeReview.current = null;
      off();
      offBeforeEnd();
      offLocked();
    };
  }, []);
  const visibleReview = reviewing && canReview(reviewing) ? reviewing : null;
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i - 6);
    const key = dayKey(d);
    const seconds = learning.studySecondsByDay[key] ?? 0;
    return {
      key,
      seconds,
      minutes: Math.round(seconds / 60),
      label: i === 6 ? (lang === 'vi' ? 'Nay' : 'Today') : WEEKDAYS[lang][d.getDay()],
      isToday: i === 6,
    };
  });
  // Match Web: aggregate actual seconds first; round only for display, and don't call a real sub-minute session empty.
  const weekSeconds = days.reduce((sum, day) => sum + day.seconds, 0);
  const due = getDueCards(learning.srs, now);
  const nextDue = due.length ? null : nextDueLabel(learning.srs, now, lang);
  const level = learning.onboarding?.level;
  const levelLabel = typeof level === 'number' && Number.isFinite(level) && level >= 1 && level <= 6
    ? levels[Math.round(level) - 1] : '—';
  const stats = {
    streakDays: getCurrentStreak(learning.xpByDay, now, learning.frozenDays),
    weekMinutes: Math.round(weekSeconds / 60),
    levelLabel,
    dueCount: due.length,
    totalCards: Object.keys(learning.srs).length,
  };
  const skills = new Map<string, { label: string; correct: number; total: number }>();
  for (const attempt of learning.attempts) {
    const category = Object.prototype.hasOwnProperty.call(skillCategory, attempt.skill) ? skillCategory[attempt.skill] : undefined;
    const key = category ?? attempt.skill;
    const label = category ? t(`skill.${category}`) : attempt.skill;
    const entry = skills.get(key) ?? { label, correct: 0, total: 0 };
    entry.total++;
    if (attempt.correct) entry.correct++;
    skills.set(key, entry);
  }
  const maxMinutes = Math.max(10, ...days.map(day => day.minutes));
  const placementLabel = levelLabel === '—' ? t('doPlacement') : t('redoPlacement');

  return (
    <ScrollView
      key={visibleReview ? 'reviewing' : 'stats'}
      testID={visibleReview ? 'progress-review-scroll' : 'progress-scroll'}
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

      {visibleReview ? (
        <CardReview
          cards={visibleReview.cards}
          onClose={() => { closeReview(visibleReview); }}
          onGoHome={() => { if (closeReview(visibleReview)) open('/'); }}
          canReview={() => canReview(visibleReview)}
          // Progress review on Web only reschedules real cards; it does not grant XP.
          onReviewed={() => undefined}
        />
      ) : (
      <View style={styles.stack}>
        {DAILY_QUEST_PREVIEW && <DailyQuestPanel open={open} />}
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
            {stats.totalCards === 0 ? (
              <>
                <Text style={styles.sectionDesc}>{t('srsEmpty')}</Text>
                <View style={styles.sectionActions}>
                  <Pressable
                    testID="progress-go-practice"
                    accessibilityRole="button"
                    accessibilityLabel={t('practiceLink')}
                    onPress={() => open('/luyen-tap-chung')}
                    style={({ pressed }) => [styles.quietBtn, pressed && styles.pressedSoft]}
                  >
                    <Text style={styles.quietBtnText}>{t('practiceLink')}</Text>
                  </Pressable>
                </View>
              </>
            ) : due.length > 0 ? (
              <>
                <Text style={styles.sectionDesc}>{t('dueToday', { due: due.length, total: stats.totalCards })}</Text>
                <View style={styles.sectionActions}>
                  <Pressable
                    testID="progress-review-due"
                    accessibilityRole="button"
                    accessibilityLabel={t('reviewN', { n: Math.min(20, due.length) })}
                    accessibilityState={{ disabled: reviewBlocked }}
                    disabled={reviewBlocked}
                    onPress={startReview}
                    style={({ pressed }) => [styles.ctaBtn, pressed && styles.ctaBtnPressed, reviewBlocked && { opacity: .5 }]}
                  >
                    <Text style={styles.ctaText}>{t('reviewN', { n: Math.min(20, due.length) })} →</Text>
                  </Pressable>
                </View>
              </>
            ) : (
              <Text testID="progress-srs-all-done" style={styles.sectionDesc}>
                {t('allDone', { n: stats.totalCards })}
                {nextDue ? t('nextDue', { when: nextDue }) : ''}
              </Text>
            )}
          </View>
        </View>

        {/* Thẻ Phút học 7 ngày qua */}
        <View style={styles.mockCardEdge}>
          <View style={[styles.mockCard, styles.mockSection]}>
            <Text style={styles.sectionTitle}>{t('weekTitle')}</Text>
            {weekSeconds === 0 ? (
              <View testID="progress-week-empty" style={styles.emptyWrap}>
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
              <View testID="progress-week-chart">
                <View style={styles.barsRow}>
                  {days.map(d => {
                    const mins = d.minutes;
                    const pct = (mins / maxMinutes) * 100;
                    return (
                      <View key={d.key} style={styles.barCol} accessible accessibilityLabel={`${d.label}: ${t('minutes', { n: mins })}`}>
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
            {skills.size ? (
              <View style={styles.skillRows}>
                {[...skills].map(([skill, result]) => {
                  const rate = Math.round(100 * result.correct / result.total);
                  const detail = t('accRow', { rate, correct: result.correct, total: result.total });
                  return (
                    <View key={skill} testID={`progress-skill-${skill}`} style={styles.skillRow}>
                      <View style={styles.skillHead}>
                        <Text style={styles.skillName}>{result.label}</Text>
                        <Text style={styles.sectionDesc}>{detail}</Text>
                      </View>
                      <View
                        testID={`progress-skill-meter-${skill}`}
                        accessibilityRole="progressbar"
                        accessibilityLabel={result.label}
                        accessibilityValue={{ min: 0, max: 100, now: rate, text: detail }}
                        style={styles.skillMeter}
                      >
                        <View style={[styles.skillFill, { width: `${rate}%` }]} />
                      </View>
                    </View>
                  );
                })}
              </View>
            ) : <Text style={styles.sectionDesc}>{t('accEmpty')}</Text>}
          </View>
        </View>

        {/* Nút Làm quen & xếp lớp */}
        <View style={styles.footerRow}>
          <Pressable
            testID="progress-placement"
            accessibilityRole="button"
            accessibilityLabel={placementLabel}
            onPress={() => open('/bat-dau')}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>{placementLabel}</Text>
          </Pressable>
        </View>
      </View>
      )}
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
  skillRows: {
    gap: 10,
  },
  skillRow: {
    gap: 5,
  },
  skillHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  skillName: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  skillMeter: {
    height: 8,
    borderRadius: 6,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  skillFill: {
    height: '100%',
    borderRadius: 6,
    backgroundColor: theme.colors.accent,
  },
  footerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
});
