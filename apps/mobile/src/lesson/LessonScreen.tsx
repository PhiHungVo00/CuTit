/**
 * Màn phiên bài học `/bai-hoc/:lessonId` — dựng khớp `_ref/01-bai-hoc-u0al1.png`
 * và bản web (`apps/mfe-path/src/screens/LessonScreen.tsx`, `lesson.css`).
 */
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { OfflineDialogueRunner } from './OfflineDialogueRunner';
import { reviewedDialogueForLesson } from './dialogueLesson';
import { pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { celebrateFinish, currentStreak } from './answerFeedback';
import {
  nextLessonAfter,
  toneName,
  withTeachCards,
} from './buildExercise';
import {
  findLesson,
  findWord,
  isIntroUnit,
  lessonSupported,
  type ToneId,
} from './contentData';
import {
  completeLesson,
  getLearningState,
  loadLessonDraft,
  saveLessonDraft,
  useLearningState,
  useLearningReady,
} from './learningStore';
import { refKey, resumePending, type SessionState } from './lessonSession';
import { SessionRunner, type SessionOutcome } from './SessionRunner';
import { useLessonDraftOwner } from './lessonDraftOwner';
import { DAILY_QUEST_PREVIEW } from './DailyQuestReview';
import { BadgeNotice } from './BadgeNotice';
import { EarnedMoment, isFirstXpOfDay } from './EarnedMoment';

const cutitWave = require('../assets/cutit/cutit-chao.webp');
const cutitHappy = require('../assets/cutit/cutit-an-mung.webp');
const cutitCoach = require('../assets/cutit/cutit-dong-vien.webp');

interface Finished extends SessionOutcome {
  xp: number;
  freezeEarned: boolean;
  /** Lần nhận XP đầu tiên trong ngày: có cảnh diều giấy như web. */
  firstXpToday: boolean;
}

export interface LessonScreenProps {
  lessonId: string;
  topInset?: number;
  bottomInset?: number;
  onBack(): void;
  onOpen(route: string): void;
}

function LessonScene({ pose }: { pose?: 'happy' | 'coach' }) {
  const mascot =
    pose === 'happy'
      ? cutitHappy
      : pose === 'coach'
        ? cutitCoach
        : cutitWave;
  const width = pose ? 182 : 130;
  const height = Math.round((width * 168) / 260);
  return (
    <View style={[styles.scene, { width, height }]} pointerEvents="none">
      <CuIcon id="home-scene" width={width} height={height} />
      <Image
        source={mascot}
        style={styles.sceneMascot}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
      {pose === 'happy' && (
        <>
          <Text style={styles.sparkle1}>✦</Text>
          <Text style={styles.sparkle2}>✧</Text>
        </>
      )}
    </View>
  );
}

function PendingCard({
  lessonTitle,
  pending,
  speak,
  onResume,
  onLater,
  onSettings,
}: {
  lessonTitle: string;
  pending: number;
  speak: number;
  onResume(): void;
  onLater(): void;
  onSettings(): void;
}) {
  const t = pathFullMessages.useT();
  const whatKey = speak === 0 ? 'pendingWhat.listen' : speak === pending ? 'pendingWhat.speak' : 'pendingWhat.both';
  const canKey = speak === 0 ? 'pendingCan.listen' : speak === pending ? 'pendingCan.speak' : 'pendingCan.both';
  const what = t(whatKey);
  const can = t(canKey);

  return (
    <View style={styles.summaryCard}>
      <View style={styles.celebrate}>
        <LessonScene pose="coach" />
        <Text style={styles.sumTitle}>
          {pending ? t('pendingTitle', { n: pending, what }) : t('unscoredTitle')}
        </Text>
        <Text style={styles.sumBody}>
          {pending
            ? t('pendingBody', { what, lesson: lessonTitle, can, n: pending })
            : t('unscoredBody', { lesson: lessonTitle })}
        </Text>
        <Text style={styles.caption}>
          {pending ? `${t('pendingSettings')} ` : null}
          <Text accessibilityRole="link" onPress={onSettings} style={styles.inlineLink}>
            {t('pendingSettingsLink')}
          </Text>
        </Text>
      </View>

      <View style={styles.finishBar}>
        {pending > 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={onResume}
            style={styles.finishBtnFlex}
          >
            {({ pressed }) => (
              <View style={styles.ctaEdge}>
                <View style={[styles.ctaInner, pressed && styles.pressed]}>
                  <Text style={styles.ctaText}>{t('pendingResume')}</Text>
                </View>
              </View>
            )}
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={onLater}
          style={({ pressed }) => [
            styles.quietBtn,
            styles.finishQuiet,
            pressed && styles.quietPressed,
          ]}
        >
          <Text style={styles.quietText}>{t(pending ? 'pendingLater' : 'backToPath')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function LessonScreen({
  lessonId,
  topInset = 0,
  bottomInset = 0,
  onBack,
  onOpen,
}: LessonScreenProps) {
  const t = pathFullMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const learningReady = useLearningReady();
  const found = findLesson(lessonId);
  const dialogue = found ? reviewedDialogueForLesson(found.unit, found.lesson) : undefined;
  const hiddenDialogue = Boolean(found?.lesson.roleplay && !dialogue);
  const draftOwner=useLessonDraftOwner(false,hiddenDialogue?undefined:onBack);
  const [result, setResult] = useState<Finished | null>(null);
  const [summaryShown, setSummaryShown] = useState(false);
  const dialogueScroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const hiddenClosed = useRef(false);
  // Exact Web release visibility: no opening an inactive/unreviewed dialogue
  // by a saved/deep link, and no fallback to an online roleplay.
  useEffect(() => {
    if (hiddenDialogue && !hiddenClosed.current) {
      hiddenClosed.current = true;
      onBack();
    }
  }, [hiddenDialogue, onBack]);
  const [paused, setPaused] = useState<{
    pending: number;
    speak: number;
    state: SessionState;
  } | null>(null);
  const [resumedState, setResumedState] = useState<SessionState | undefined>(
    undefined,
  );
  const [round, setRound] = useState(0);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if(!draftOwner||hiddenDialogue)return;
    let mounted = true;
    void loadLessonDraft(lessonId,draftOwner).then(draft => {
      if (!mounted||!draftOwner.current()) return;
      const lesson = findLesson(lessonId)?.lesson;
      if (draft && lesson && Array.isArray(draft.queue) &&
          withTeachCards(lesson).every((ref, slot) => refKey(ref) === draft.queue[slot]?.key)) {
        // Vào lại bài còn câu nghe/nói thì làm nốt ngay, như web.
        if (draft.done && draft.pending.length) {
          setResumedState(resumePending(draft));
        } else if (!draft.done && draft.queue[draft.pos]) {
          setResumedState(draft);
        }
      }
      setReady(true);
    });
    return () => { mounted = false; };
  }, [lessonId,draftOwner,hiddenDialogue]);

  if (hiddenDialogue) return null;

  if (!found || !lessonSupported(found.lesson.id)) {
    return (
      <ScrollView
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          { paddingTop: 14 + topInset, paddingBottom: 24 + bottomInset },
        ]}
      >
        <View style={styles.summaryCard}>
          <Text style={styles.sumTitle}>
            {t(found ? 'updateForLessons' : 'notFound')}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onBack}
            style={styles.ctaEdge}
          >
            <View style={styles.ctaInner}>
              <Text style={styles.ctaText}>{t('backToPath')}</Text>
            </View>
          </Pressable>
        </View>
      </ScrollView>
    );
  }

  if (!ready||!draftOwner?.current()) return null;

  const { unit, lesson } = found;
  const unitTitle = lang === 'en' ? unit.titleEn : unit.title;
  const lessonTitle = lang === 'en' ? lesson.titleEn : lesson.title;
  if (dialogue && !learningReady) return null;
  if (dialogue && (!result || !summaryShown)) {
    return (
      <ScrollView
        ref={dialogueScroll}
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          { paddingTop: 14 + topInset, paddingBottom: 18 + bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.headShadow}>
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowMark} />
                <Text style={styles.eyebrowText}>{unitTitle.toUpperCase()}</Text>
              </View>
              <Text accessibilityRole="header" style={styles.heroTitle}>{lessonTitle}</Text>
            </View>
            <LessonScene />
          </View>
        </View>
        <OfflineDialogueRunner
          key={`${lessonId}:${dialogue.id}`}
          dialogue={dialogue}
          owner={draftOwner}
          onClose={onBack}
          onDone={outcome => {
            if (!draftOwner.current() || !learningReady) return false;
            // Already a completed real end-ok branch scored by the shared A6
            // engine. No online rank proof, no lesson progress from AI practice.
            const streakBefore = currentStreak();
            const firstXpToday = isFirstXpOfDay(learning.xpByDay);
            const before = getLearningState().lessons[lessonId]?.times ?? 0;
            const saved = completeLesson(lessonId, outcome, undefined, undefined, draftOwner);
            // The existing store can return without mutating when the owner is
            // stale/blocked. Do not display success unless the real local record advanced.
            if (!draftOwner.current() || saved.xp <= 0 ||
                getLearningState().lessons[lessonId]?.times !== before + 1) return false;
            celebrateFinish(streakBefore);
            setResult({ ...outcome, ...saved, firstXpToday });
            return true;
          }}
          onSeeSummary={result ? () => { if (draftOwner.current()) setSummaryShown(true); } : undefined}
          onPractice={id => {
            if (draftOwner.current()) onOpen(`/nhap-vai?tinh-huong=${encodeURIComponent(id)}`);
          }}
          onRevealFeedback={() => {
            if (draftOwner.current()) dialogueScroll.current?.scrollToEnd?.({ animated: true });
          }}
        />
      </ScrollView>
    );
  }
  const refs = withTeachCards(lesson);

  const handleFinish = (outcome: SessionOutcome, finalState: SessionState) => {
    if(!draftOwner.current())return;
    // pending = 0 mà total = 0 và có câu bị bỏ: chưa câu nào được chấm, cũng không tính là xong.
    // (total = 0 mà không bỏ câu nào là bài chỉ có thẻ dạy / tô chữ: vẫn xong.)
    if (outcome.pending > 0 || (!outcome.total && outcome.skipped)) {
      setPaused({
        pending: outcome.pending,
        speak: outcome.pendingSpeak,
        state: finalState,
      });
      return;
    }
    const quest = DAILY_QUEST_PREVIEW && unit.reviewed && !isIntroUnit(unit) && !lesson.roleplay
      ? { unitId: unit.id } : undefined;
    const streakBefore = currentStreak();
    const firstXpToday = isFirstXpOfDay(learning.xpByDay);
    const saved = completeLesson(lessonId, outcome, undefined, quest,draftOwner);
    if(draftOwner.current()){
      celebrateFinish(streakBefore);
      setResult({ ...outcome, ...saved, firstXpToday });
    }
  };

  if (paused) {
    return (
      <ScrollView
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          { paddingTop: 14 + topInset, paddingBottom: 24 + bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
      >
        <PendingCard
          lessonTitle={lessonTitle}
          pending={paused.pending}
          speak={paused.speak}
          onResume={() => {
            if(!draftOwner.current())return;
            setResumedState(resumePending(paused.state));
            setPaused(null);
            setRound(r => r + 1);
          }}
          onLater={onBack}
          onSettings={() => onOpen('/cai-dat/hoc')}
        />
      </ScrollView>
    );
  }

  if (!result) {
    return (
      <ScrollView
        style={styles.root}
        contentContainerStyle={[
          styles.content,
          { paddingTop: 14 + topInset, paddingBottom: 18 + bottomInset },
        ]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.headShadow}>
          <View style={styles.head}>
            <View style={styles.headLeft}>
              <View style={styles.eyebrowRow}>
                <View style={styles.eyebrowMark} />
                <Text style={styles.eyebrowText}>
                  {unitTitle.toUpperCase()}
                </Text>
              </View>
              <Text accessibilityRole="header" style={styles.heroTitle}>
                {lessonTitle}
              </Text>
            </View>
            <LessonScene />
          </View>
        </View>

        <SessionRunner
          key={`${lessonId}-${round}`}
          refs={refs}
          seedKey={lessonId}
          pack={unit.id}
          ranked={{ kind: 'lesson', target: lessonId }}
          draftOwner={draftOwner} draftKey={lessonId}
          title={lessonTitle}
          initialState={resumedState}
          onStateChange={draft => {
            if (!draft.done || draft.pending.length > 0) saveLessonDraft(lessonId, draft,draftOwner);
          }}
          onClose={onBack}
          onFinish={handleFinish}
        />
      </ScrollView>
    );
  }

  const pct = Math.round(result.accuracy * 100);
  const mistakes = result.mistakes.length;
  const words = [
    ...new Set(
      lesson.exercises
        .flatMap(r =>
          r.type === 'meaning' || r.type === 'listen'
            ? [findWord(r.word)?.vi ?? '']
            : [],
        )
        .filter(Boolean),
    ),
  ];
  const next = nextLessonAfter({
    ...learning.lessons,
    [lessonId]: { best: result.accuracy, times: 1, at: '' },
  }, learning.testedOut, learning.onboarding?.skipIntro);
  const showNext = Boolean(next && next.id !== lessonId);

  return (
    <ScrollView
      style={styles.root}
      contentContainerStyle={[
        styles.content,
        { paddingTop: 14 + topInset, paddingBottom: 24 + bottomInset },
      ]}
      showsVerticalScrollIndicator={false}
    >
      <View testID="lesson-summary" style={styles.summaryCard}>
        <View style={styles.celebrate}>
          <LessonScene pose={result.firstTryCorrect ? 'happy' : 'coach'} />
          <Text accessibilityRole="header" style={styles.sumTitle}>
            {t('summaryTitle', { lesson: lessonTitle })}
          </Text>
          {result.firstTryCorrect >= 1 ? (
            <Text style={styles.sumBody}>{t('summaryAccuracy', { pct })}</Text>
          ) : null}
        </View>

        <View style={styles.ticket}>
          <View style={[styles.ticketNotch, styles.ticketNotchLeft]} />
          <Text testID="xp-final" style={styles.ticketXp}>
            {t('summaryXp', { n: result.xp })}
          </Text>
          <View style={[styles.ticketNotch, styles.ticketNotchRight]} />
        </View>

        <View style={styles.sumNotes}>
          {result.skipped > 0 ? (
            <Text style={styles.caption}>
              {t('summarySkipped', { n: result.skipped })}
            </Text>
          ) : null}
          {result.freezeEarned ? (
            <View style={styles.unlocked}>
              <Text style={styles.unlockedText}>
                {t('summaryFreeze')}
              </Text>
            </View>
          ) : null}
          {mistakes > 0 && result.firstTryCorrect >= 1 ? (
            <Text style={styles.caption}>
              {t('summaryMistakes')}
            </Text>
          ) : null}
          {mistakes > 0 && result.firstTryCorrect < 1 ? (
            <>
              <View style={styles.unlocked}>
                <Text style={styles.unlockedText}>
                  {t('summaryReview', { n: mistakes })}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => onOpen('/on-tap')}
                style={({ pressed }) => [
                  styles.quietBtn,
                  pressed && styles.quietPressed,
                ]}
              >
                <Text style={styles.quietText}>{t('summaryReviewBtn')}</Text>
              </Pressable>
            </>
          ) : null}
        </View>

        {result.firstXpToday && result.xp > 0 ? <EarnedMoment /> : null}
        <BadgeNotice />

        {words.length > 0 ? (
          <View style={styles.sumBlock}>
            <Text style={styles.sumBlockTitle}>{t('summaryWords')}</Text>
            <View style={styles.wordPills}>
              {words.map(w => (
                <View key={w} style={styles.pill}>
                  <Text style={styles.pillText}>{w}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}

        {result.weakTones.length > 0 ? (
          <View style={styles.sumBlock}>
            <Text style={styles.sumBlockTitle}>{t('summaryTones')}</Text>
            <Text style={styles.sumBody}>
              {result.weakTones.map(id => toneName(id as ToneId, lang)).join(' · ')}
            </Text>
          </View>
        ) : null}

        <View style={styles.finishBar}>
          {showNext && next ? (
            <Pressable
              accessibilityRole="button"
              testID="lesson-summary-next"
              onPress={() => onOpen(`/bai-hoc/${next.id}`)}
              style={styles.finishBtnFlex}
            >
              {({ pressed }) => (
                <View style={styles.ctaEdge}>
                  <View style={[styles.ctaInner, pressed && styles.pressed]}>
                    <Text style={styles.ctaText}>
                      {t('nextLesson', { lesson: lang === 'en' ? next.titleEn : next.title })}
                    </Text>
                  </View>
                </View>
              )}
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            testID="lesson-summary-path"
            onPress={() => onOpen('/')}
            style={showNext ? styles.finishQuiet : styles.finishBtnFlex}
          >
            {({ pressed }) =>
              showNext ? (
                <View
                  style={[styles.quietBtn, pressed && styles.quietPressed]}
                >
                  <Text style={styles.quietText}>{t('backToPath')}</Text>
                </View>
              ) : (
                <View style={styles.ctaEdge}>
                  <View style={[styles.ctaInner, pressed && styles.pressed]}>
                    <Text style={styles.ctaText}>{t('backToPath')}</Text>
                  </View>
                </View>
              )
            }
          </Pressable>
        </View>
        {!unit.reviewed ? <Text style={styles.caption}>{t('draftContent')}</Text> : null}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 13,
  },
  // Header (.app-head)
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
    gap: 8,
    backgroundColor: theme.colors.zoneTrail,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 11,
    paddingVertical: 8,
  },
  headLeft: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingHorizontal: 2,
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
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 0.72,
    color: theme.colors.headerInk,
    includeFontPadding: false,
  },
  heroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 33,
    letterSpacing: -0.35,
    color: theme.colors.ink,
    includeFontPadding: false,
    paddingHorizontal: 2,
  },
  scene: {
    position: 'relative',
    flexShrink: 0,
  },
  sceneMascot: {
    position: 'absolute',
    width: '55%',
    height: '88%',
    left: '32%',
    bottom: '10%',
  },
  sparkle1: {
    position: 'absolute',
    top: '22%',
    right: '3%',
    fontSize: 22,
    color: '#916429',
  },
  sparkle2: {
    position: 'absolute',
    top: '3%',
    right: '62%',
    fontSize: 20,
    color: '#916429',
  },
  // Tổng kết / PendingCard
  summaryCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 16,
    gap: 12,
    // Thẻ cuối bài cao hết màn, hai nút nằm dưới đáy như web.
    flexGrow: 1,
  },
  celebrate: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.zoneTrail,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingVertical: 18,
    paddingHorizontal: 14,
    gap: 8,
  },
  sumTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 26,
    lineHeight: 31,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  sumBody: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  ticket: {
    position: 'relative',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.zonePassport,
    borderWidth: 1,
    borderColor: '#ae9661',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 18,
    marginVertical: 2,
  },
  ticketNotch: {
    position: 'absolute',
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: '#ae9661',
  },
  ticketNotchLeft: {
    left: -6,
    borderLeftColor: 'transparent',
  },
  ticketNotchRight: {
    right: -6,
    borderRightColor: 'transparent',
  },
  ticketXp: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 32,
    color: theme.colors.ink,
  },
  sumNotes: {
    alignItems: 'center',
    gap: 8,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  inlineLink: {
    fontFamily: theme.fonts.bodyBold,
    color: theme.colors.accentText,
    textDecorationLine: 'underline',
  },
  unlocked: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    width: '100%',
  },
  unlockedText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  sumBlock: {
    gap: 6,
  },
  sumBlockTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.inkMuted,
  },
  wordPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  pill: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 16,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  pillText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    color: theme.colors.ink,
  },
  finishBar: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 'auto',
  },
  finishQuiet: {
    flex: 0.85,
  },
  finishBtnFlex: {
    flex: 1,
  },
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
    paddingHorizontal: 16,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    transform: [{ translateY: 2 }],
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.accentInk,
    textAlign: 'center',
  },
  quietBtn: {
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietPressed: {
    backgroundColor: theme.colors.surface2,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.ink,
  },
});
