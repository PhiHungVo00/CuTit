import { playSample, stopSample } from '../audio/playSample';
/**
 * Màn Ôn tập `/on-tap` — dựng khớp `_ref/02-on-tap.png` và bản web
 * (`apps/mfe-path/src/screens/ReviewScreen.tsx`, `cu-practice.css`, `cu-know.css`).
 */
import { useState } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { CuIcon } from '../ui/CuIcon';
import { answerFeedback, celebrateFinish, currentStreak } from './answerFeedback';
import { mistakeRefs, toneDrill } from './buildExercise';
import { getTone, type ExerciseRef } from './contentData';
import {
  addXp,
  getDueCards,
  getWeakestTone,
  lessonXp,
  reviewCard,
  reviewXp,
  useLearningState,
  type SrsCard,
} from './learningStore';
import { CardBookProp, SpeakerIcon } from './LessonIcons';
import { SessionRunner } from './SessionRunner';

const baNamImage = require('../assets/ba-nam.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitHappy = require('../assets/cutit/cutit-an-mung.webp');
const cutitCoach = require('../assets/cutit/cutit-dong-vien.webp');

const GRADES = [
  { q: 1, key: 'grade.1', danger: true },
  { q: 3, key: 'grade.3', danger: false },
  { q: 5, key: 'grade.5', danger: false },
] as const;

type ReviewMode =
  | { kind: 'menu' }
  | { kind: 'cards'; cards: SrsCard[] }
  | { kind: 'practice'; refs: ExerciseRef[]; seedKey: string }
  | { kind: 'practiceDone'; xp: number };

export interface ReviewScreenProps {
  topInset?: number;
  onBack(): void;
  onOpen(route: string): void;
}

function CardReview({
  cards,
  onClose,
  onGoHome,
  onReviewed,
  canReview,
}: {
  cards: SrsCard[];
  onClose(): void;
  onGoHome(): void;
  onReviewed?(): void;
  /** Thẻ ôn do màn Tiến độ giữ snapshot phải kiểm lại chủ phiên khi thao tác. */
  canReview?(): boolean;
}) {
  const t = pathFullMessages.useT();
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [remembered, setRemembered] = useState(0);
  const [xp, setXp] = useState(0);

  const cur = cards[index];
  const allowed = () => !canReview || canReview();

  const handleGrade = (q: number) => {
    if (!cur || !allowed()) return;
    reviewCard(cur.itemRef, q);
    const nextRemembered = remembered + (q >= 3 ? 1 : 0);
    setRemembered(nextRemembered);
    setFlipped(false);
    stopSample();
    if (index + 1 >= cards.length) {
      const gained = onReviewed ? 0 : reviewXp(nextRemembered);
      const streakBefore = currentStreak();
      if (onReviewed) onReviewed();
      else addXp(gained);
      celebrateFinish(streakBefore);
      setXp(gained);
    } else {
      // Câu cuối nhường tiếng hoàn thành ở trên.
      answerFeedback(q >= 3);
    }
    setIndex(index + 1);
  };

  if (!allowed()) return null;
  if (!cur) {
    return (
      <View style={styles.reviewCardBox}>
        <Image
          source={cutitHappy}
          style={styles.doneMascot}
          resizeMode="contain"
        />
        <Text style={styles.doneTitle}>
          {onReviewed
            ? t('reviewDone', { n: remembered, total: cards.length, xp: 0 }).replace(/ \(\+0 XP\)$/, '')
            : t('reviewDone', { n: remembered, total: cards.length, xp })}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={styles.ctaFull}
        >
          <View style={styles.ctaEdge}>
            <View style={styles.ctaInner}>
              <Text style={styles.ctaText}>{t('done')}</Text>
            </View>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={onGoHome}
          style={styles.quietFull}
        >
          <Text style={styles.quietText}>{t('backToPath')}</Text>
        </Pressable>
      </View>
    );
  }

  const pct = ((index + 1) / Math.max(1, cards.length)) * 100;

  return (
    <View style={styles.reviewCardBox}>
      <View style={styles.cardProgressWrap}>
        <Text style={styles.cardProgressLabel}>
          {t('cardOf', { i: index + 1, n: cards.length })}
        </Text>
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={t('reviewProgress')}
          accessibilityValue={{ min: 0, max: cards.length, now: index + 1 }}
          style={styles.cardMeter}
        >
          <View style={[styles.cardMeterFill, { width: `${pct}%` }]} />
        </View>
      </View>

      <Text style={styles.cardFront}>{cur.front}</Text>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('listenCard')}
        onPress={() => {
          if (!allowed()) return;
          const cardLang = cur.itemRef.startsWith('sentence:') ? 'en-US' : 'vi-VN';
          const cue = cur.itemRef.startsWith('path:assemble:') ? cur.back : cur.front;
          void playSample(cue, { lang: cardLang });
        }}
        style={[styles.quietFull, styles.listenFull]}
      >
        <SpeakerIcon size={20} color={theme.colors.ink} />
      </Pressable>

      {!flipped ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => { if (allowed()) setFlipped(true); }}
          style={styles.ctaFull}
        >
          <View style={styles.ctaEdge}>
            <View style={styles.ctaInner}>
              <Text style={styles.ctaText}>{t('flip')}</Text>
            </View>
          </View>
        </Pressable>
      ) : (
        <>
          <View style={styles.cardBackBox}>
            <Text style={styles.cardBackText}>{cur.back}</Text>
          </View>
          <View style={styles.gradeRow} accessibilityLabel={t('gradeQ')}>
            {GRADES.map(g => (
              <Pressable
                key={g.q}
                accessibilityRole="button"
                onPress={() => handleGrade(g.q)}
                style={[styles.gradeBtn, g.danger && styles.gradeDanger]}
              >
                <Text
                  style={[
                    styles.gradeText,
                    g.danger && styles.gradeDangerText,
                  ]}
                >
                  {t(g.key)}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      )}
    </View>
  );
}

export { CardReview };

export function ReviewScreen({
  topInset = 0,
  onBack,
  onOpen,
}: ReviewScreenProps) {
  const t = pathFullMessages.useT();
  const tourScroll = useTourScroll(['review-intro', 'review-cards', 'review-mistakes', 'review-tones']);
  const lang = useUiLanguage();
  const learning = useLearningState();
  const [mode, setMode] = useState<ReviewMode>({ kind: 'menu' });

  const due = getDueCards(learning.srs);
  const recent = mistakeRefs(learning.mistakes);
  const weak = getWeakestTone(learning.toneStats);
  const weakRef = weak ? getTone(weak) : undefined;
  const weakName = weakRef ? (lang === 'en' ? weakRef.nameEn : weakRef.name).toLowerCase() : '';
  const weakAvg = weak
    ? Math.round(learning.toneStats[weak].sum / learning.toneStats[weak].n)
    : 0;
  const nothingToReview = due.length === 0 && recent.length === 0 && !weak;
  const hasSrs = Object.keys(learning.srs).length > 0;

  if (mode.kind === 'cards') {
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { paddingTop: 14 + topInset },
        ]}
      >
        <CardReview
          cards={mode.cards}
          onClose={() => setMode({ kind: 'menu' })}
          onGoHome={() => onOpen('/')}
        />
      </ScrollView>
    );
  }

  if (mode.kind === 'practice') {
    return (
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.content,
          { flexGrow: 1, paddingTop: 14 + topInset },
        ]}
      >
        <SessionRunner
          review
          refs={mode.refs}
          seedKey={mode.seedKey}
          title={t('reviewTitle')}
          onClose={() => setMode({ kind: 'menu' })}
          onFinish={outcome => {
            // xp = 0: mọi câu đều bị bỏ qua (loại bài đang tắt) => không cộng, không ăn mừng.
            const xp = lessonXp(outcome);
            if (xp) {
              const streakBefore = currentStreak();
              addXp(xp);
              celebrateFinish(streakBefore);
            }
            setMode({ kind: 'practiceDone', xp });
          }}
        />
      </ScrollView>
    );
  }

  return (
    <ScrollView
      ref={tourScroll.scrollRef}
      onScroll={tourScroll.onScroll}
      scrollEventThrottle={32}
      testID="review-scroll"
      style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingTop: 14 + topInset }]}
      showsVerticalScrollIndicator={false}
    >
      {/* Đầu trang (.app-head) vùng practice */}
      <View style={styles.headShadow}>
        <View style={styles.head}>
          <View style={styles.eyebrowRow}>
            <View style={styles.eyebrowMark} />
            <Text style={styles.eyebrowText}>{t('reviewEyebrow')}</Text>
          </View>
          <Text accessibilityRole="header" style={styles.title}>
            {t('reviewTitle')}
          </Text>
        </View>
      </View>

      {/* Nút quay lại (← Luyện tập) */}
      <Pressable
        testID="review-back"
        accessibilityRole="button"
        accessibilityLabel={t('practiceBack').replace(/^←\s*/, '')}
        onPress={onBack}
        style={({ pressed }) => [
          styles.detailBack,
          pressed && styles.pressedSoft,
        ]}
      >
        <Text style={styles.detailBackText}>{t('practiceBack')}</Text>
      </Pressable>

      {mode.kind === 'practiceDone' ? (
        <View style={styles.banner}>
          <Image
            source={mode.xp ? cutitHappy : cutitCoach}
            style={styles.bannerMascot}
            resizeMode="contain"
          />
          <Text style={styles.bannerText}>
            {mode.xp ? t('practiceDone', { xp: mode.xp }) : t('reviewUnscored')}
          </Text>
        </View>
      ) : null}

      {/* Thẻ chính (.card.route-mock) */}
      <View style={styles.mockShadow}>
        <View style={styles.mockCard}>
          {/* Hero tím có nét đứt đáy (.mock-hero) */}
          <View ref={tourTarget('review-intro')} collapsable={false} style={styles.mockHero}>
            <View style={styles.mockHeroCopy}>
              <Text style={styles.heroEyebrow}>{t('reviewEyebrow')}</Text>
              <Text style={styles.heroTitle}>{t('reviewHeroTitle')}</Text>
              <Text style={styles.heroDesc}>
                {t('reviewIntro')}
              </Text>
            </View>

            <View style={styles.mockArt} pointerEvents="none">
              <View style={styles.artCircle} />
              <Image
                source={baNamImage}
                style={styles.artElder}
                resizeMode="contain"
                accessibilityIgnoresInvertColors
              />
              <View style={styles.artBook}>
                <CardBookProp width={40} height={33} />
              </View>
            </View>
          </View>

          {nothingToReview ? (
            <>
              <View style={styles.mockEmpty}>
                <Image
                  source={hasSrs ? cutitCoach : cutitThink}
                  style={styles.emptyMascot}
                  resizeMode="contain"
                  accessibilityIgnoresInvertColors
                />
                <Text style={styles.emptyTitle}>
                  {t(hasSrs ? 'reviewAllDoneTitle' : 'reviewEmptyTitle')}
                </Text>
                <Text style={styles.emptyBody}>
                  {t(hasSrs ? 'reviewAllDoneBody' : 'reviewEmptyBody')}
                </Text>
              </View>

              <View ref={tourTarget('review-cards')} collapsable={false} style={styles.mockActions}>
                <Pressable
                  testID="review-go-path"
                  accessibilityRole="button"
                  onPress={() => onOpen('/')}
                >
                  {({ pressed }) => (
                    <View style={styles.ctaEdge}>
                      <View
                        style={[
                          styles.ctaInner,
                          pressed && styles.ctaPressed,
                        ]}
                      >
                        <Text style={styles.ctaText}>{t('backToPath')}</Text>
                      </View>
                    </View>
                  )}
                </Pressable>

                <Pressable
                  testID="review-open-tone-lab"
                  accessibilityRole="button"
                  onPress={() => onOpen('/phat-am')}
                  style={({ pressed }) => [
                    styles.quietBtn,
                    pressed && styles.pressedSoft,
                  ]}
                >
                  <Text style={styles.quietText}>{t('toneLab')}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.sections}>
              {/* 1. Thẻ đến hạn */}
              <View style={styles.section}>
                <View style={styles.featureTab}>
                  <View style={styles.featureIcon}>
                    <CuIcon id="repeat" size={20} />
                  </View>
                  <Text style={styles.featureTabText}>{t('kickDue')}</Text>
                </View>
                <Text style={styles.sectionTitle}>
                  {t('dueTitle')} ({due.length})
                </Text>
                {due.length > 0 ? (
                  <>
                    <View style={styles.sampleDeck}>
                      <Text style={styles.sampleDeckLabel}>
                        {t('cardOf', { i: 1, n: due.length })}
                      </Text>
                      <Text style={styles.sampleDeckFront}>{due[0].front}</Text>
                    </View>
                    <View ref={tourTarget('review-cards')} collapsable={false} style={styles.sectionActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setMode({ kind: 'cards', cards: due })
                        }
                      >
                        {({ pressed }) => (
                          <View style={styles.ctaEdge}>
                            <View
                              style={[
                                styles.ctaInner,
                                pressed && styles.ctaPressed,
                              ]}
                            >
                              <Text style={styles.ctaText}>
                                {t('dueStart', { n: due.length })} →
                              </Text>
                            </View>
                          </View>
                        )}
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <Text style={styles.sectionDesc}>{t('dueEmpty')}</Text>
                )}
              </View>

              {/* 2. Lỗi gần đây */}
              <View style={[styles.section, styles.sectionBorder]}>
                <View style={styles.featureTab}>
                  <View style={styles.featureIcon}>
                    <CuIcon id="flag" size={20} />
                  </View>
                  <Text style={styles.featureTabText}>{t('kickMistakes')}</Text>
                </View>
                <Text style={styles.sectionTitle}>
                  {t('mistakesTitle')} ({recent.length})
                </Text>
                {recent.length > 0 ? (
                  <View ref={tourTarget('review-mistakes')} collapsable={false} style={styles.sectionActions}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        setMode({
                          kind: 'practice',
                          refs: recent,
                          seedKey: `mistakes-${learning.mistakes.length}`,
                        })
                      }
                      style={({ pressed }) => [
                        styles.quietBtn,
                        pressed && styles.pressedSoft,
                      ]}
                    >
                      <Text style={styles.quietText}>
                        {recent.length === 1
                          ? t('mistakesStartOne')
                          : t('mistakesStart', { n: recent.length })}
                      </Text>
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.sectionDesc}>
                    {t('mistakesEmpty')}
                  </Text>
                )}
              </View>

              {/* 3. Thanh điệu yếu nhất */}
              <View style={[styles.section, styles.sectionBorder]}>
                <View style={styles.featureTab}>
                  <View style={styles.featureIcon}>
                    <CuIcon id="mic" size={20} />
                  </View>
                  <Text style={styles.featureTabText}>{t('kickTone')}</Text>
                </View>
                <Text ref={tourTarget('review-tones')} style={styles.sectionTitle}>{t('toneTitle')}</Text>
                {weak ? (
                  <>
                    <Text style={styles.sectionDesc}>
                      {t('toneWeak', { tone: weakName, avg: weakAvg })}
                    </Text>
                    <View style={styles.sectionActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setMode({
                            kind: 'practice',
                            refs: toneDrill(weak),
                            seedKey: `tone-${weak}`,
                          })
                        }
                        style={({ pressed }) => [
                          styles.quietBtn,
                          pressed && styles.pressedSoft,
                        ]}
                      >
                        <Text style={styles.quietText}>{t('toneStart', { tone: weakName })}</Text>
                      </Pressable>
                    </View>
                  </>
                ) : (
                  <>
                    <Text style={styles.sectionDesc}>
                      {t('toneEmpty')}
                    </Text>
                    <View style={styles.sectionActions}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => onOpen('/phat-am')}
                        style={({ pressed }) => [
                          styles.quietBtn,
                          pressed && styles.pressedSoft,
                        ]}
                      >
                        <Text style={styles.quietText}>{t('toneLab')}</Text>
                      </Pressable>
                    </View>
                  </>
                )}
              </View>
            </View>
          )}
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
    paddingBottom: 24,
  },
  // Header vùng practice
  headShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 2,
    marginBottom: 14,
  },
  head: {
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    minHeight: 76,
    justifyContent: 'center',
    paddingHorizontal: 9,
    paddingVertical: 8,
    gap: 7,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 5,
    paddingVertical: 3,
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
    fontSize: 8.5,
    lineHeight: 13,
    letterSpacing: 0.72,
    color: theme.colors.headerInk,
    includeFontPadding: false,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 27,
    lineHeight: 28,
    letterSpacing: -0.5,
    color: theme.colors.ink,
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  // Nút ← Luyện tập
  detailBack: {
    alignSelf: 'flex-start',
    minHeight: 48,
    paddingHorizontal: 11,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 13,
  },
  detailBackText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  // Banner xong luyện tập
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 9,
    marginBottom: 14,
  },
  bannerMascot: {
    width: 48,
    height: 48,
  },
  bannerText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  // Thẻ route-mock
  mockShadow: {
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
    backgroundColor: theme.colors.zonePractice,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
    paddingHorizontal: 14,
    paddingVertical: 14,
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
    lineHeight: 32,
    letterSpacing: -0.7,
    color: theme.colors.ink,
    marginTop: 4,
    marginBottom: 6,
    includeFontPadding: false,
  },
  heroDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19.5,
    color: theme.colors.inkMuted,
  },
  mockArt: {
    position: 'relative',
    width: 82,
    height: 102,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  artCircle: {
    position: 'absolute',
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.surface,
    top: 12,
    left: 6,
  },
  artElder: {
    position: 'absolute',
    width: 60,
    height: 68,
    left: 2,
    top: 14,
  },
  artBook: {
    position: 'absolute',
    right: -2,
    bottom: 2,
  },
  // Trạng thái rỗng
  mockEmpty: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 18,
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 8,
  },
  emptyMascot: {
    width: 96,
    height: 96,
  },
  emptyTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    maxWidth: 300,
  },
  mockActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 16,
  },
  // Các mục có dữ liệu
  sections: {
    paddingBottom: 12,
  },
  section: {
    paddingHorizontal: 14,
    paddingTop: 14,
    paddingBottom: 6,
    gap: 9,
  },
  sectionBorder: {
    borderTopWidth: 1,
    borderStyle: 'dashed',
    borderTopColor: theme.colors.bookRim,
    marginTop: 8,
  },
  featureTab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  featureIcon: {
    width: 32,
    height: 32,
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
    letterSpacing: 0.78,
    color: theme.colors.accentText,
  },
  sectionTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  sectionDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  sectionActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingVertical: 4,
  },
  sampleDeck: {
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderRadius: 9,
    paddingHorizontal: 13,
    paddingVertical: 11,
    gap: 2,
  },
  sampleDeckLabel: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    color: theme.colors.accentText,
  },
  sampleDeckFront: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  // Nút chung
  ctaEdge: {
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaInner: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  quietBtn: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  // CardReview
  reviewCardBox: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 16,
    gap: 12,
  },
  cardProgressWrap: {
    gap: 6,
  },
  cardProgressLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.inkMuted,
    textTransform: 'uppercase',
    letterSpacing: 0.6,
  },
  cardMeter: {
    height: 8,
    borderRadius: 999,
    backgroundColor: theme.colors.surface2,
    overflow: 'hidden',
  },
  cardMeterFill: {
    height: '100%',
    backgroundColor: theme.colors.accent,
  },
  cardFront: {
    fontFamily: theme.fonts.display,
    fontSize: 26,
    lineHeight: 32,
    color: theme.colors.heading,
    textAlign: 'center',
    paddingVertical: 12,
  },
  cardBackBox: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
  },
  cardBackText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 18,
    lineHeight: 25,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  ctaFull: {
    width: '100%',
  },
  listenFull: {
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface2,
  },
  quietFull: {
    width: '100%',
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  gradeRow: {
    flexDirection: 'row',
    gap: 8,
  },
  gradeBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gradeDanger: {
    borderColor: theme.colors.danger,
    backgroundColor: theme.colors.dangerSoft,
  },
  gradeText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.ink,
  },
  gradeDangerText: {
    color: theme.colors.danger,
  },
  doneMascot: {
    width: 112,
    height: 112,
    alignSelf: 'center',
  },
  doneTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 28,
    color: theme.colors.heading,
    textAlign: 'center',
  },
});
