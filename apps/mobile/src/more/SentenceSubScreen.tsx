import { getDueCards, getLearningState, recordLearningAttempt, useLearningReady, useLearningState, type LearningState } from '../lesson/learningStore';
import { answerFeedback } from '../lesson/answerFeedback';
import { playSample } from '../audio/playSample';
/**
 * Màn Ghép câu (`/ghep-cau`) — dựng theo web `SentenceBuilderScreen.tsx`
 * (`apps/mfe-practice/src/sentence/`, `packages/ui/src/cu/cu-learn.css`, `cu-practice.css`),
 * dùng trực tiếp thuật toán A8 `checkSentenceOrder` từ `@vietlearning/contracts/a8`
 * và ảnh mẫu `_ref/06-ghep-cau.png`.
 */
import { useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { contentRevision, subscribeContent } from '../content/source';
import { getSentenceItems } from '../../../../packages/content/src/source';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  checkSentenceOrder,
  type OrderCheckResult,
  type SentenceItem,
} from '@vietlearning/contracts/a8';
import Svg, { Path } from 'react-native-svg';
import { theme } from '../theme';
import { tourTarget, useTourScroll } from '../shell/tourTargets';
import { practiceMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { MoreBackButton, MoreZoneHeader } from './MoreParts';
import type { SentenceBankItem } from './practiceData';
import type { SubRouteProps } from './index';

const baNamImage = require('../assets/ba-nam.webp');
const cutitHappy = require('../assets/cutit/cutit-an-mung.webp');
const cutitCoach = require('../assets/cutit/cutit-dong-vien.webp');

/** Chủ đề câu (dữ liệu tiếng Việt) => nhãn tiếng Anh, cùng bảng với `SentenceBuilderScreen.tsx` của web. */
const TOPIC_EN: Record<string, string> = {
  'Ăn uống': 'Food & drink',
  'Học tập': 'Study',
  'Thời tiết': 'Weather',
  'Gia đình': 'Family',
  'Chào hỏi': 'Greetings',
  'Du lịch': 'Travel',
  'Mua sắm': 'Shopping',
  'Đường phố': 'Getting around',
  'Thời gian': 'Time',
  'Thể thao': 'Sport',
  'Công việc': 'Work',
};

/** Khớp `shuffledIndices` trong `packages/exercises/src/sentence/useSentenceBuilder.ts`. */
function shuffledIndices(
  item: Pick<SentenceBankItem, 'tokens' | 'accepted'>,
  seed: number,
): number[] {
  const n = item.tokens.length;
  let s = seed || 1;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let attempt = 0; attempt < 20; attempt++) {
    const a = [...Array(n).keys()];
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    if (!item.accepted.some(acc => acc.every((v, i) => v === a[i]))) return a;
  }
  return [...Array(n).keys()].reverse();
}

function SpeakerIcon({ color = theme.colors.ink }: { color?: string }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24">
      <Path
        d="M11 5 6 9H3v6h3l5 4V5Z"
        fill="none"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"
        fill="none"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function SentenceExercise({
  item,
  seed,
  onNext,
  revision,
}: {
  item: SentenceBankItem;
  seed: number;
  onNext: () => void;
  revision: number;
}) {
  const t = practiceMessages.useT();
  const lang = useUiLanguage();
  const pool = useMemo(() => shuffledIndices(item, seed), [item, seed]);
  const [placed, setPlaced] = useState<number[]>([]);
  const [result, setResult] = useState<OrderCheckResult | null>(null);
  const historyRef = useRef<number[][]>([]);

  const commit = (next: number[]) => {
    historyRef.current.push([...placed]);
    setPlaced(next);
    setResult(null);
  };

  const place = (tokIdx: number) => {
    if (placed.includes(tokIdx) || result?.valid) return;
    commit([...placed, tokIdx]);
  };

  const remove = (pos: number) => {
    if (result?.valid) return;
    commit(placed.filter((_, i) => i !== pos));
  };

  const undo = () => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    setPlaced(prev);
    setResult(null);
  };

  const lastChecked = useRef<number[] | null>(null);
  const check = () => {
    if (contentRevision() !== revision || lastChecked.current === placed || placed.length !== item.tokens.length) return;
    lastChecked.current = placed;
    const r = checkSentenceOrder(
      item as unknown as SentenceItem,
      placed.map(i => item.tokens[i].text),
      lang,
    );
    setResult(r);
    answerFeedback(r.valid);
    recordLearningAttempt({
      skill: 'sentence', itemRef: `sentence:${item.id}`, front: item.translation,
      back: r.correctOrder.join(' '), correct: r.valid, quality: r.valid ? 4 : 1,
    });
  };

  const sentence = placed.map(i => item.tokens[i].text).join(' ');
  const total = item.tokens.length;
  const complete = placed.length === total;
  const canUndo = historyRef.current.length > 0;
  const wrongText = Boolean(result && !result.valid);

  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>
        {t('levelTag', { topic: lang === 'en' ? TOPIC_EN[item.topic] ?? item.topic : item.topic, level: item.level }).toUpperCase()}
      </Text>
      <Text ref={tourTarget('sentence-prompt')} style={styles.question}>{item.translation}</Text>
      {!item.reviewed && <Text style={styles.eyebrow}>{t('unreviewed')}</Text>}

      {/* Khối lời nhắn Bà Năm (.encounter) */}
      <View style={styles.encounter}>
        <View style={styles.person}>
          <Image
            source={baNamImage}
            style={styles.elderImg}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
        </View>
        <View style={styles.encounterCopy}>
          <Text style={styles.encounterEyebrow}>{t('elderName')}</Text>
          <Text style={styles.encounterLine}>
            {t('elderLine')}
          </Text>
        </View>
      </View>

      {/* Hàng câu đang ghép */}
      <View style={styles.trayHeader}>
        <Text style={styles.trayLabel}>{t('yourSentence')}</Text>
        <Text style={styles.trayCount}>
          {t('wordCount', { n: placed.length, total })}
        </Text>
      </View>
      <View
        ref={tourTarget('sentence-build')}
        collapsable={false}
        accessibilityLabel={t('yourSentence')}
        style={styles.phraseTray}
      >
        {placed.length === 0 ? (
          <Text style={styles.placeholder}>
            {t('tapWords')}
          </Text>
        ) : (
          placed.map((tokIdx, pos) => {
            const isMisplaced =
              wrongText && result?.misplaced.includes(pos);
            return (
              <Pressable
                key={tokIdx}
                accessibilityRole="button"
                accessibilityLabel={t('remove', { word: item.tokens[tokIdx].text })}
                onPress={() => remove(pos)}
                style={[
                  styles.wordChip,
                  isMisplaced && styles.wordChipWrong,
                ]}
              >
                <Text
                  style={[
                    styles.wordChipText,
                    isMisplaced && styles.wordChipTextWrong,
                  ]}
                >
                  {item.tokens[tokIdx].text}
                </Text>
              </Pressable>
            );
          })
        )}
      </View>

      {/* Kho từ để ghép */}
      <Text style={styles.bankLabel}>{t('wordBank')}</Text>
      <View ref={tourTarget('sentence-words')} collapsable={false} accessibilityLabel={t('wordBank')} style={styles.bankRow}>
        {pool.map(tokIdx => {
          const used = placed.includes(tokIdx);
          return (
            <Pressable
              key={tokIdx}
              testID={`sentence-word-${tokIdx}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: used }}
              disabled={used}
              onPress={() => place(tokIdx)}
              style={({ pressed }) => [
                styles.wordChip,
                used && styles.wordChipUsed,
                pressed && !used && styles.wordChipPressed,
              ]}
            >
              <Text style={styles.wordChipText}>
                {item.tokens[tokIdx].text}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {/* Đáy thẻ (.sb-dock) */}
      <View style={styles.dock}>
        {result?.valid ? (
          <View accessibilityLiveRegion="polite" style={[styles.resultBox, styles.resultOk]}>
            <Image
              source={cutitHappy}
              style={styles.resultCast}
              resizeMode="contain"
            />
            <View style={styles.resultCopy}>
              <Text style={styles.resultOkTitle}>
                {t('correct', { sentence })}
              </Text>
              <View style={styles.listenRow}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('listenSentence')}
                  onPress={() => void playSample(sentence)}
                  style={styles.miniQuietBtn}
                >
                  <SpeakerIcon color={theme.colors.accentText} />
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('listenSlow')}
                  onPress={() => void playSample(sentence, { slow: true })}
                  style={styles.miniQuietBtn}
                >
                  <Text style={styles.miniQuietText}>🐢</Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}

        {wrongText && result ? (
          <View accessibilityRole="alert" style={[styles.resultBox, styles.resultBad]}>
            <Image
              source={cutitCoach}
              style={styles.resultCast}
              resizeMode="contain"
            />
            <View style={styles.resultCopy}>
              <Text style={styles.resultBadTitle}>{t('notYet')}</Text>
              <Text style={styles.resultBadText}>
                {result.errors.join(' ')} {result.hint ?? ''}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={onNext}
                style={styles.skipBtn}
              >
                <Text style={styles.skipText}>{t('skip')}</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          <Pressable
            testID="sentence-undo"
            accessibilityRole="button"
            accessibilityState={{ disabled: !canUndo || Boolean(result?.valid) }}
            disabled={!canUndo || Boolean(result?.valid)}
            onPress={undo}
            style={({ pressed }) => [
              styles.undoBtn,
              pressed && canUndo && !result?.valid && styles.pressedSoft,
            ]}
          >
            <Text style={styles.undoText}>{t('undo')}</Text>
          </Pressable>

          {result?.valid ? (
            <Pressable
              testID="sentence-next"
              accessibilityRole="button"
              onPress={onNext}
              style={({ pressed }) => [
                styles.checkBtn,
                styles.checkBtnEnabled,
                pressed && styles.checkBtnPressed,
              ]}
            >
              <Text style={styles.checkTextEnabled}>{t('nextSentence')}</Text>
            </Pressable>
          ) : (
            <Pressable
              testID="sentence-check"
              accessibilityRole="button"
              accessibilityState={{ disabled: !complete }}
              disabled={!complete}
              onPress={check}
              style={({ pressed }) => [
                styles.checkBtn,
                complete ? styles.checkBtnEnabled : styles.checkBtnDisabled,
                pressed && complete && styles.checkBtnPressed,
              ]}
            >
              <Text
                style={
                  complete ? styles.checkTextEnabled : styles.checkTextDisabled
                }
              >
                {t('check')}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

/** Same queue as Web: existing due SRS references first, then published
 * learner-visible sentences up to actual learner level + 1. */
export function buildSentenceQueue(learning: LearningState, items = getSentenceItems()): SentenceBankItem[] {
  const level = learning.onboarding?.level ?? 1;
  const due = getDueCards(learning.srs).filter(c => c.itemRef.startsWith('sentence:'))
    .map(c => items.find(s => `sentence:${s.id}` === c.itemRef))
    .filter((s): s is SentenceBankItem => Boolean(s));
  return [...due, ...items.filter(s => s.level <= Math.max(1, level + 1) && !due.includes(s))];
}

export function SentenceSubScreen({ onBack }: SubRouteProps) {
  const t = practiceMessages.useT();
  const tourScroll = useTourScroll(['sentence-prompt', 'sentence-words', 'sentence-build']);
  const language = useUiLanguage();
  const ready = useLearningReady();
  const level = useLearningState().onboarding?.level;
  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const queue = useMemo(() => ready ? buildSentenceQueue(getLearningState()) : [], [level, revision, ready]);
  const [index, setIndex] = useState(0);
  const item = queue.length ? queue[index % queue.length] : undefined;
  const pos = queue.length ? (index % queue.length) + 1 : 0;
  const pct = queue.length ? (pos / queue.length) * 100 : 0;

  return (
    <ScrollView
      ref={tourScroll.scrollRef}
      onScroll={tourScroll.onScroll}
      scrollEventThrottle={32}
      testID="sentence-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="practice"
        eyebrow={t('practiceEyebrow')}
        title={t('sentenceTitle')}
        marginBottom={12}
      />

      {/* Hàng nút quay lại + tiến độ */}
      <View style={styles.topRow}>
        <MoreBackButton
          testID="sentence-back"
          label={t('practiceLink')}
          onPress={onBack}
        />
        {item ? <View style={styles.progressCol}>
          <Text style={styles.progressLabel}>
            {t('sentenceIntro', { i: pos, n: queue.length })}
          </Text>
          <View
            style={styles.meter}
            accessibilityRole="progressbar"
            accessibilityLabel={t('sessionProgress')}
            accessibilityValue={{ min: 0, max: queue.length, now: pos }}
          >
            <View style={[styles.meterFill, { width: `${pct}%` }]} />
          </View>
        </View> : null}
      </View>

      {item ? <SentenceExercise
        key={`${revision}-${item.id}-${index}`}
        item={item}
        seed={index + 7}
        revision={revision}
        onNext={() => { if (contentRevision() === revision) setIndex(i => i + 1); }}
      /> : <Text style={styles.placeholder}>{ready
        ? language === 'en' ? 'No published practice content is available.' : 'Chưa có nội dung luyện tập đã phát hành.'
        : language === 'en' ? 'Loading…' : 'Đang tải…'}</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 16,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  progressCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  progressLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  meter: {
    height: 8,
    borderRadius: 20,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  meterFill: {
    height: '100%',
    borderRadius: 20,
    backgroundColor: theme.colors.accentText,
  },
  card: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  question: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 31.6,
    letterSpacing: -0.98,
    color: theme.colors.ink,
    marginTop: 5,
    marginBottom: 10,
    includeFontPadding: false,
  },
  encounter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.bookRim,
    borderRadius: theme.radius.md,
    paddingHorizontal: 8,
    paddingVertical: 6,
    marginVertical: 4,
  },
  person: {
    width: 44,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  elderImg: {
    width: 43,
    height: 46,
  },
  encounterCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  encounterEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 9.5,
    lineHeight: 13,
    letterSpacing: 1,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  encounterLine: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  trayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 7,
    marginTop: 10,
    marginBottom: 6,
  },
  trayLabel: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  trayCount: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  phraseTray: {
    minHeight: 58,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    alignContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.accentText,
    borderRadius: 10,
    backgroundColor: theme.colors.canvas,
    padding: 8,
    marginBottom: 6,
  },
  placeholder: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  bankLabel: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    marginTop: 8,
    marginBottom: 6,
    includeFontPadding: false,
  },
  bankRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  wordChip: {
    minWidth: 53,
    minHeight: 44,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    boxShadow: `0 2px 0 ${theme.colors.line}`,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordChipUsed: {
    opacity: 0.4,
  },
  wordChipPressed: {
    backgroundColor: theme.colors.surface2,
  },
  wordChipWrong: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerInk,
  },
  wordChipText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  wordChipTextWrong: {
    color: theme.colors.dangerInk,
  },
  dock: {
    marginTop: 'auto',
    paddingTop: 12,
    gap: 10,
  },
  resultBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  resultOk: {
    backgroundColor: theme.colors.surface2,
  },
  resultBad: {
    backgroundColor: theme.colors.dangerSoft,
  },
  resultCast: {
    width: 64,
    height: 64,
    flexShrink: 0,
  },
  resultCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  resultOkTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  resultBadTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  resultBadText: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  listenRow: {
    flexDirection: 'row',
    gap: 7,
    marginTop: 2,
  },
  miniQuietBtn: {
    minHeight: 38,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniQuietText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 16,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  skipBtn: {
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  skipText: {
    fontFamily: theme.fonts.display,
    fontSize: 13,
    lineHeight: 16,
    color: theme.colors.dangerInk,
    textDecorationLine: 'underline',
    includeFontPadding: false,
  },
  actionsRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  undoBtn: {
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
  undoText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  checkBtn: {
    flex: 1,
    minHeight: 48,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBtnDisabled: {
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.line,
  },
  checkBtnEnabled: {
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    marginBottom: 3,
  },
  checkBtnPressed: {
    transform: [{ translateY: 2 }],
    boxShadow: `0 1px 0 ${theme.colors.btnEdge}`,
  },
  checkTextDisabled: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  checkTextEnabled: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 20,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
});
