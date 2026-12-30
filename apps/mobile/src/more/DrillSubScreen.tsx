import {
  getCurrentStreak, getDueCards, getLearningState, recordLearningAttempt,
  useLearningReady, useLearningState, type LearningState,
} from '../lesson/learningStore';
import { useCompletedSessionStudyTimer } from '../lesson/useStudyTimer';
import { playSample, stopSample } from '../audio/playSample';
import { playSfx, triggerHaptic } from '../audio/appAudio';
import { answerFeedback } from '../lesson/answerFeedback';
/**
 * Màn Luyện tập theo câu (`/luyen-tap`) — dựng theo web `DrillScreen.tsx` + `generateDrills.ts`
 * (`apps/mfe-practice/src/drills/`, `packages/ui/src/cu/cu-learn.css`, `cu-practice.css`)
 * và ảnh mẫu `_ref/05-luyen-tap.png`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { contentRevision, subscribeContent } from '../content/source';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { theme } from '../theme';
import { practiceMessages } from '../i18n/lesson';
import { shellMessages } from '../i18n/messages';
import { useUiLanguage } from '../i18n';
import { MoreBackButton, MoreStreakPill, MoreZoneHeader } from './MoreParts';
import {
  getPracticeContent,
  type PracticeContent,
  type DialectRegion,
  type DialectEntry,
  type HonorificPair,
  type SentenceBankItem,
} from './practiceData';
import type { SubRouteProps } from './index';

const cutitPraise = require('../assets/cutit/cutit-dong-vien.webp');
const cutitCoach = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitCelebrate = require('../assets/cutit/cutit-an-mung.webp');

type DrillType = 'quiz' | 'fill' | 'listen' | 'match' | 'repeat';

interface DrillBase {
  key: string;
  type: DrillType;
  prompt: string;
}
interface ChoiceDrill extends DrillBase {
  type: 'quiz' | 'fill' | 'listen';
  speak?: string;
  options: string[];
  answer: string;
  explanation: string;
}
interface MatchDrill extends DrillBase {
  type: 'match';
  pairs: { left: string; right: string }[];
}
interface RepeatDrill extends DrillBase {
  type: 'repeat';
  text: string;
  translation: string;
}
type Drill = ChoiceDrill | MatchDrill | RepeatDrill;

const TYPE_LABEL: Record<DrillType, string> = {
  quiz: 'Trắc nghiệm',
  fill: 'Điền từ',
  listen: 'Nghe chọn',
  match: 'Ghép từ',
  repeat: 'Đọc lại',
};

const REGION_LABEL: Record<DialectRegion, string> = {
  north: 'Bắc',
  central: 'Trung',
  south: 'Nam',
};

function rng(seed: number) {
  let s = Math.abs(Math.floor(seed)) % 2147483646 || 1;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

function shuffle<T>(arr: readonly T[], r: () => number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick<T>(arr: readonly T[], r: () => number): T {
  return arr[Math.floor(r() * arr.length)];
}

function makeOptions(
  answer: string,
  pool: string[],
  n: number,
  r: () => number,
): string[] {
  const distractors = shuffle(
    [...new Set(pool.filter(p => p !== answer))],
    r,
  ).slice(0, n - 1);
  return shuffle([answer, ...distractors], r);
}

type TranslateFn = ReturnType<typeof practiceMessages.useT>;

function meaningFor(meaning: string, lang: 'vi' | 'en'): string {
  if (lang === 'vi') return meaning;
  const m = /\(([^()]+)\)\s*$/.exec(meaning);
  return m ? m[1] : meaning;
}

function makeDialectQuiz(content: PracticeContent, r: () => number, n: number, t: TranslateFn, lang: 'vi' | 'en', fixed?: { entry: DialectEntry; region: 'south' | 'central' }): ChoiceDrill | null {
  const differing = content.dictionary.filter(e => e.north !== e.south);
  if (!fixed && !differing.length) return null;
  const e = fixed?.entry ?? pick(differing, r);
  const regions = (['south', 'central'] as const).filter(d => e[d] !== e.north);
  const target: DialectRegion = fixed?.region ?? pick(regions, r);
  const answer = e[target];
  return {
    key: `dialect:${e.id}:${target}`,
    type: 'quiz',
    prompt: lang === 'en'
      ? t('qDialect', { region: t(`region.${target}`), word: e.north })
      : `Người miền ${REGION_LABEL[target]} gọi “${e.north}” là gì?`,
    options: makeOptions(
      answer,
      content.dictionary.map(x => x[target]).concat(
        content.dictionary.map(x => x.north),
      ),
      n,
      r,
    ),
    answer,
    explanation: lang === 'en'
      ? t('qDialectExplain', { meaning: meaningFor(e.meaning, lang), north: e.north, central: e.central, south: e.south })
      : `${e.meaning}: Bắc “${e.north}”, Trung “${e.central}”, Nam “${e.south}”.`,
  };
}

function makeHonorificQuiz(content: PracticeContent, r: () => number, n: number, t: TranslateFn, lang: 'vi' | 'en', fixed?: HonorificPair): ChoiceDrill | null {
  if (!fixed && !content.pairs.length) return null;
  const p = fixed ?? pick(content.pairs, r);
  return {
    key: `honorific:${p.id}`,
    type: 'quiz',
    prompt: lang === 'en'
      ? t('qHonorific', { relation: p.relationNameEn || p.relationName, listener: p.listener })
      : `${p.relationName}: người nói xưng là gì và gọi người nghe là “${p.listener}”?`,
    options: makeOptions(
      p.speaker,
      content.pairs.map(x => x.speaker),
      n,
      r,
    ),
    answer: p.speaker,
    explanation: `${p.example} — ${lang === 'en' ? p.explanationEn || p.explanation : p.explanation}`,
  };
}

function makeFill(content: PracticeContent, r: () => number, n: number, maxLevel: number, t: TranslateFn, lang: 'vi' | 'en', fixed?: { sentence: SentenceBankItem; index: number }): ChoiceDrill | null {
  const items = content.sentences.filter(
    s => s.level <= maxLevel && s.tokens.length >= 3,
  );
  if (!fixed && !items.length) return null;
  const s = fixed?.sentence ?? pick(items, r);
  const candidates = s.tokens
    .map((tok, i) => ({ tok, i }))
    .filter(({ tok }) => ['V', 'O', 'N', 'ADJ', 'MOD', 'QW'].includes(tok.tag));
  const { tok: pickedTok, i } = fixed
    ? { tok: s.tokens[fixed.index], i: fixed.index }
    : pick(candidates.length ? candidates : s.tokens.map((tok, idx) => ({ tok, i: idx })), r);
  const order = s.accepted[0];
  const shown = order
    .map(idx => (idx === i ? '____' : s.tokens[idx].text))
    .join(' ');
  const sameTag = content.sentences.flatMap(x =>
    x.tokens.filter(k => k.tag === pickedTok.tag).map(k => k.text),
  );
  const sentence = order.map(idx => s.tokens[idx].text).join(' ');
  return {
    key: `fill:${s.id}:${i}`,
    type: 'fill',
    prompt: lang === 'en'
      ? t('qFill', { shown, translation: s.translation })
      : `Điền từ thích hợp: “${shown}” (${s.translation})`,
    options: makeOptions(pickedTok.text, sameTag, n, r),
    answer: pickedTok.text,
    explanation: lang === 'en'
      ? t('qFillExplain', { sentence })
      : `Câu đúng: “${sentence}”.`,
  };
}

const TONES = ['ma', 'mà', 'má', 'mả', 'mã', 'mạ'];

function makeListen(content: PracticeContent, r: () => number, n: number, t: TranslateFn, lang: 'vi' | 'en', fixed?: { tone: string } | { entry: DialectEntry }): ChoiceDrill | null {
  if (fixed ? 'tone' in fixed : r() < 0.5) {
    const answer = fixed && 'tone' in fixed ? fixed.tone : pick(TONES, r);
    return {
      key: `listen:tone:${answer}`,
      type: 'listen',
      prompt: t('qTone'),
      speak: answer,
      options: makeOptions(answer, TONES, n, r),
      answer,
      explanation: lang === 'en'
        ? t('qToneExplain')
        : 'Sáu thanh: ma (ngang), mà (huyền), má (sắc), mả (hỏi), mã (ngã), mạ (nặng).',
    };
  }
  if (!fixed && !content.dictionary.length) return null;
  const e = fixed && 'entry' in fixed ? fixed.entry : pick(content.dictionary, r);
  return {
    key: `listen:word:${e.id}`,
    type: 'listen',
    prompt: t('qWord'),
    speak: e.north,
    options: makeOptions(
      e.north,
      content.dictionary.map(x => x.north),
      n,
      r,
    ),
    answer: e.north,
    explanation: `“${e.north}”: ${meaningFor(e.meaning, lang)}.`,
  };
}

function makeMatch(content: PracticeContent, r: () => number, fixed?: readonly DialectEntry[]): MatchDrill | null {
  // Cùng luật Web: một phía chỉ có một từ, tránh cặp trùng khiến bài không hoàn tất được.
  const chosen: DialectEntry[] = [];
  for (const entry of shuffle(fixed ?? content.dictionary.filter(e => e.north !== e.south), r)) {
    if (chosen.some(e => e.north === entry.north || e.south === entry.south)) continue;
    chosen.push(entry);
    if (chosen.length === 4) break;
  }
  if (chosen.length < 2) return null;
  return {
    key: `match:${chosen
      .map(e => e.id)
      .sort()
      .join('-')}`,
    type: 'match',
    prompt: 'Ghép từ miền Bắc với từ miền Nam cùng nghĩa',
    pairs: chosen.map(e => ({ left: e.north, right: e.south })),
  };
}

function makeRepeat(content: PracticeContent, r: () => number, maxLevel: number, fixed?: SentenceBankItem): RepeatDrill | null {
  const items = content.sentences.filter(x => x.level <= maxLevel);
  if (!fixed && !items.length) return null;
  const s = fixed ?? pick(items, r);
  return {
    key: `repeat:${s.id}`,
    type: 'repeat',
    prompt: 'Nghe rồi đọc to câu sau, sau đó tự đánh giá',
    text: s.accepted[0].map(i => s.tokens[i].text).join(' '),
    translation: s.translation,
  };
}

/** Dựng lại nội dung thật từ khóa ổn định của thẻ SM-2; bỏ khóa cũ không còn hợp lệ. */
function validDrill(drill: Drill | null): Drill | null {
  // No exercise that has only the answer or an empty matching grid.
  if (!drill || ('options' in drill && drill.options.length < 2) ||
    ('pairs' in drill && drill.pairs.length < 2)) return null;
  return drill;
}

export function drillFromKey(key: string, level: number, seed: number, t: TranslateFn, lang: 'vi' | 'en', content = getPracticeContent()): Drill | null {
  return validDrill(buildDrillFromKey(key, level, seed, t, lang, content));
}

function buildDrillFromKey(key: string, level: number, seed: number, t: TranslateFn, lang: 'vi' | 'en', content: PracticeContent): Drill | null {
  const r = rng(seed);
  const n = level <= 1 ? 3 : 4;
  const [kind, a, b, ...rest] = key.split(':');
  if (!a || rest.length) return null;
  if (kind === 'dialect' && (b === 'south' || b === 'central')) {
    const entry = content.dictionary.find(e => e.id === a && e[b] !== e.north);
    return entry ? makeDialectQuiz(content, r, n, t, lang, { entry, region: b }) : null;
  }
  if (kind === 'honorific' && b === undefined) {
    const pair = content.pairs.find(e => e.id === a);
    return pair ? makeHonorificQuiz(content, r, n, t, lang, pair) : null;
  }
  if (kind === 'fill' && b !== undefined && /^(0|[1-9]\d*)$/.test(b)) {
    const sentence = content.sentences.find(s => s.id === a);
    const index = Number(b);
    return Number.isSafeInteger(index) && sentence?.tokens[index] && sentence.accepted[0]?.includes(index)
      ? makeFill(content, r, n, level + 1, t, lang, { sentence, index }) : null;
  }
  if (kind === 'listen' && a === 'tone' && b && TONES.includes(b)) {
    return makeListen(content, r, n, t, lang, { tone: b });
  }
  if (kind === 'listen' && a === 'word' && b) {
    const entry = content.dictionary.find(e => e.id === b);
    return entry ? makeListen(content, r, n, t, lang, { entry }) : null;
  }
  if (kind === 'match' && b === undefined) {
    // Admin-allocated dialect IDs contain hyphens (de-...). Decode the
    // existing sorted key against exact active IDs, not split('-'). Ambiguous
    // historical keys are not graded against a guessed group.
    const candidates = content.dictionary.filter(e => e.north !== e.south);
    const matches: DialectEntry[][] = [];
    const walk = (rest: string, selected: DialectEntry[]) => {
      if (matches.length > 1 || selected.length >= 4) return;
      for (const entry of candidates) {
        if (selected.length && entry.id <= selected[selected.length - 1].id) continue;
        if (rest === entry.id) {
          if (selected.length >= 1) matches.push([...selected, entry]);
        } else if (rest.startsWith(entry.id + '-')) {
          walk(rest.slice(entry.id.length + 1), [...selected, entry]);
        }
        if (matches.length > 1) return;
      }
    };
    walk(a, []);
    if (matches.length !== 1) return null;
    const entries = matches[0];
    const match = makeMatch(content, r, entries);
    return match?.key === key && match.pairs.length === entries.length ? match : null;
  }
  if (kind === 'repeat' && b === undefined) {
    const sentence = content.sentences.find(s => s.id === a);
    return sentence ? makeRepeat(content, r, level + 1, sentence) : null;
  }
  return null;
}

export function drillPlanFromLearning(learning: LearningState, seed: number) {
  const level = learning.onboarding?.level;
  return {
    seed,
    content: getPracticeContent(),
    level: typeof level === 'number' && Number.isFinite(level) && level >= 1 ? level : 1,
    dueKeys: getDueCards(learning.srs)
      .filter(c => c.itemRef.startsWith('drill:'))
      .map(c => c.itemRef.slice('drill:'.length)),
  };
}

export function generateSession(seed: number, level: number, size: number, t: TranslateFn, lang: 'vi' | 'en', dueKeys: readonly string[] = [], content = getPracticeContent()): Drill[] {
  const r = rng(seed);
  const n = level <= 1 ? 3 : 4;
  const maxLevel = Math.max(1, level + 1);
  const out: Drill[] = [];
  const keys = new Set<string>();
  const push = (candidate: Drill | null) => {
    const d = validDrill(candidate);
    if (d && !keys.has(d.key) && out.length < size) {
      keys.add(d.key);
      out.push(d);
    }
  };
  for (let i = 0; i < dueKeys.length && out.length < size; i++) {
    push(drillFromKey(dueKeys[i], level, seed + i, t, lang, content));
  }
  const makers: (() => Drill | null)[] = [
    () => makeDialectQuiz(content, r, n, t, lang),
    () => makeFill(content, r, n, maxLevel, t, lang),
    () => makeListen(content, r, n, t, lang),
    () => makeMatch(content, r),
    () => makeHonorificQuiz(content, r, n, t, lang),
    () => makeRepeat(content, r, maxLevel),
  ];
  for (let i = 0, guard = 0; out.length < size && guard < 200; i++, guard++) {
    push(makers[i % makers.length]());
  }
  return out;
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

function ChoiceView({
  drill,
  onDone,
}: {
  drill: ChoiceDrill;
  onDone: (correct: boolean, quality?: number) => void;
}) {
  const t = practiceMessages.useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const correct = chosen === drill.answer;

  useEffect(() => {
    if (drill.speak) void playSample(drill.speak);
    return () => stopSample();
  }, [drill.speak]);

  return (
    <View style={styles.drillBody}>
      {drill.speak ? (
        <View style={styles.replies}>
          <Pressable
            accessibilityRole="button"
            onPress={() => void playSample(drill.speak!)}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <SpeakerIcon />
            <Text style={styles.quietBtnText}>{t('replay')}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('listenSlow')}
            onPress={() => void playSample(drill.speak!, { slow: true })}
            style={({ pressed }) => [
              styles.quietBtn,
              pressed && styles.pressedSoft,
            ]}
          >
            <Text style={styles.quietBtnText}>🐢</Text>
          </Pressable>
        </View>
      ) : null}

      <View accessibilityLabel={t('choices')} style={styles.choices}>
        {drill.options.map((opt, idx) => {
          const isRight = chosen !== null && opt === drill.answer;
          const isWrong = chosen !== null && opt === chosen && opt !== drill.answer;
          const letter = String.fromCharCode(65 + idx);
          return (
            <Pressable
              key={opt}
              testID={`drill-choice-${idx}`}
              accessibilityRole="button"
              accessibilityState={{
                selected: chosen === opt,
                disabled: chosen !== null,
              }}
              disabled={chosen !== null}
              onPress={() => {
                if (chosen !== null) return;
                setChosen(opt);
                answerFeedback(opt === drill.answer);
              }}
              style={({ pressed }) => [
                styles.choice,
                isRight && styles.choiceRight,
                isWrong && styles.choiceWrong,
                pressed && chosen === null && styles.pressedSoft,
              ]}
            >
              <View
                style={[
                  styles.choiceBadge,
                  isRight && styles.choiceBadgeRight,
                  isWrong && styles.choiceBadgeWrong,
                ]}
              >
                <Text
                  style={[
                    styles.choiceLetter,
                    isWrong && styles.choiceLetterWrong,
                  ]}
                >
                  {letter}
                </Text>
              </View>
              <Text
                style={[
                  styles.choiceText,
                  (isRight || isWrong) && styles.choiceTextBold,
                  isWrong && styles.choiceTextWrong,
                ]}
              >
                {opt}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {chosen !== null ? (
        <View
          accessibilityLiveRegion="polite"
          style={[styles.feedback, !correct && styles.feedbackWrong]}
        >
          <View style={styles.reaction}>
            <View style={styles.mascotCue}>
              <Image
                source={correct ? cutitPraise : cutitCoach}
                style={styles.reactionCast}
                resizeMode="contain"
              />
              {correct ? <Text style={styles.sparkleMark}>✦</Text> : null}
            </View>
            <View style={styles.reactionCopy}>
              <Text
                style={[
                  styles.feedbackStrong,
                  !correct && styles.feedbackWrongText,
                ]}
              >
                {correct ? t('right').trimEnd() : t('wrong', { answer: drill.answer }).trimEnd()}
              </Text>
              <Text
                style={[
                  styles.feedbackDesc,
                  !correct && styles.feedbackWrongText,
                ]}
              >
                {drill.explanation}
              </Text>
            </View>
          </View>
          <Pressable
            testID="drill-next"
            accessibilityRole="button"
            onPress={() => onDone(correct)}
            style={({ pressed }) => [
              styles.ctaBtn,
              styles.ctaFull,
              pressed && styles.ctaBtnPressed,
            ]}
          >
            <Text style={styles.ctaText}>{t('next')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function MatchView({
  drill,
  onDone,
}: {
  drill: MatchDrill;
  onDone: (correct: boolean, quality?: number) => void;
}) {
  const t = practiceMessages.useT();
  const rights = useMemo(
    () =>
      [...drill.pairs.map(p => p.right)].sort((a, b) =>
        a.localeCompare(b, 'vi'),
      ),
    [drill],
  );
  const [left, setLeft] = useState<string | null>(null);
  const leftRef = useRef<string | null>(null);
  const [matched, setMatched] = useState<string[]>([]);
  const [mistakes, setMistakes] = useState(0);
  const finished = matched.length === drill.pairs.length;

  const tryRight = (r: string) => {
    const selected = leftRef.current;
    if (!selected) return;
    leftRef.current = null;
    setLeft(null);
    const pair = drill.pairs.find(p => p.left === selected);
    if (!pair || matched.includes(selected)) return;
    answerFeedback(pair.right === r);
    if (pair.right === r) {
      setMatched(prev => prev.includes(selected) ? prev : [...prev, selected]);
    } else {
      setMistakes(prev => prev + 1);
    }
  };

  return (
    <View style={styles.drillBody}>
      <Text style={styles.caption}>
        {t('matchHint')}
      </Text>
      <View style={styles.matchGrid}>
        <View style={styles.matchCol} accessibilityLabel={t('north')}>
          {drill.pairs.map(p => {
            const isMatched = matched.includes(p.left);
            const isSelected = left === p.left;
            return (
              <Pressable
                key={p.left}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected, disabled: isMatched }}
                disabled={isMatched}
                onPress={() => { if (!isMatched) { leftRef.current = p.left; setLeft(p.left); } }}
                style={[
                  styles.choice,
                  isSelected && styles.choiceRight,
                  isMatched && styles.choiceMatched,
                ]}
              >
                <Text style={styles.choiceText}>{p.left}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={styles.matchCol} accessibilityLabel={t('south')}>
          {rights.map(r => {
            const isMatched = drill.pairs.some(
              p => p.right === r && matched.includes(p.left),
            );
            return (
              <Pressable
                key={r}
                accessibilityRole="button"
                accessibilityState={{ disabled: isMatched || !left }}
                disabled={isMatched || !left}
                onPress={() => tryRight(r)}
                style={[
                  styles.choice,
                  isMatched && styles.choiceMatched,
                ]}
              >
                <Text style={styles.choiceText}>{r}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {mistakes > 0 ? (
        <View style={[styles.feedback, styles.feedbackWrong]}>
          <Text style={styles.feedbackWrongText}>
            {t('matchMistakes', { n: mistakes })}
          </Text>
        </View>
      ) : null}
      {finished ? (
        <Pressable
          testID="drill-next"
          accessibilityRole="button"
          onPress={() => onDone(mistakes === 0, mistakes === 0 ? 5 : mistakes === 1 ? 3 : 1)}
          style={({ pressed }) => [
            styles.ctaBtn,
            styles.ctaFull,
            pressed && styles.ctaBtnPressed,
          ]}
        >
          <Text style={styles.ctaText}>{t('next')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function RepeatView({
  drill,
  onDone,
}: {
  drill: RepeatDrill;
  onDone: (correct: boolean, quality?: number) => void;
}) {
  const t = practiceMessages.useT();
  return (
    <View style={styles.drillBody}>
      <Text style={styles.repeatPhrase}>“{drill.text}”</Text>
      <Text style={styles.caption}>{drill.translation}</Text>
      <View style={styles.replies}>
        <Pressable
          accessibilityRole="button"
          onPress={() => void playSample(drill.text)}
          style={({ pressed }) => [
            styles.quietBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <SpeakerIcon />
          <Text style={styles.quietBtnText}>{t('playSample')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('listenSlow')}
          onPress={() => void playSample(drill.text, { slow: true })}
          style={({ pressed }) => [
            styles.quietBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>🐢</Text>
        </Pressable>
      </View>
      <Text style={styles.caption}>
        {t('repeatHint')}
      </Text>
      <View style={styles.replies} accessibilityLabel={t('selfRate')}>
        <Pressable
          accessibilityRole="button"
          onPress={() => { answerFeedback(false); onDone(false, 2); }}
          style={({ pressed }) => [
            styles.quietBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>{t('hard')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => { answerFeedback(true); onDone(true, 4); }}
          style={({ pressed }) => [
            styles.quietBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <Text style={styles.quietBtnText}>{t('ok')}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => { answerFeedback(true); onDone(true); }}
          style={({ pressed }) => [
            styles.ctaBtn,
            pressed && styles.ctaBtnPressed,
          ]}
        >
          <Text style={styles.ctaText}>{t('easy')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function DrillSubScreen({ onBack }: SubRouteProps) {
  const ready = useLearningReady();
  const t = practiceMessages.useT();
  const shellT = shellMessages.useT();
  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  // Chờ kho học thật trước khi chọn trình độ/thẻ ôn. Không mở phiên giả với dữ liệu mặc định khi đang đọc.
  if (!ready) return <View style={[styles.scroll, styles.content]}>
    <MoreBackButton testID="drill-back" label={t('practiceLink')} onPress={onBack} />
    <Text accessibilityLiveRegion="polite" style={styles.caption}>{shellT('loading')}</Text>
  </View>;
  return <DrillSession key={revision} onBack={onBack} revision={revision} />;
}

function DrillSession({ onBack, revision }: {
  onBack: SubRouteProps['onBack'];
  revision: number;
}) {
  const clock = useCompletedSessionStudyTimer(true);
  const t = practiceMessages.useT();
  const lang = useUiLanguage();
  const learning = useLearningState();
  const streak = getCurrentStreak(learning.xpByDay, new Date(), learning.frozenDays);
  // Freeze the level/due queue for this session; answering a card changes SRS but cannot reorder ongoing questions.
  const [plan, setPlan] = useState(() => drillPlanFromLearning(getLearningState(), Date.now() % 100000));
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  const accepted = useRef({ seed: plan.seed, index: 0 });
  const { seed, level, dueKeys, content } = plan;
  const session = useMemo(() => generateSession(seed, level, 8, t, lang, dueKeys, content), [seed, level, dueKeys, t, lang, content]);
  const drill = session[index];
  const finished = index >= session.length;
  const shown = Math.min(index, session.length);
  const progressPct = session.length ? (shown / session.length) * 100 : 0;

  const handleDone = (correct: boolean, quality = correct ? 5 : 1) => {
    if (contentRevision() !== revision || !drill || !clock.canAnswer() || accepted.current.seed !== seed || accepted.current.index !== index) return;
    accepted.current.index += 1;
    clock.touch();
    const prompt = lang === 'en' && drill.type === 'match' ? t('qMatch')
      : lang === 'en' && drill.type === 'repeat' ? t('qRepeat')
      : drill.prompt;
    const back = drill.type === 'match' ? drill.pairs.map(p => `${p.left} – ${p.right}`).join(', ')
      : drill.type === 'repeat' ? drill.text : drill.answer;
    recordLearningAttempt({
      skill: 'drill', itemRef: `drill:${drill.key}`, front: prompt, back, correct, quality,
    });
    if (correct) setScore(s => s + 1);
    setIndex(i => i + 1);
    if (index + 1 === session.length) {
      clock.complete();
      playSfx('hoan_thanh');
      triggerHaptic(40);
    }
  };

  const newSession = () => {
    if (accepted.current.seed !== seed || accepted.current.index !== session.length) return;
    const next = drillPlanFromLearning(getLearningState(), seed + 1);
    accepted.current = { seed: next.seed, index: 0 };
    clock.restart();
    setPlan(next);
    setIndex(0);
    setScore(0);
  };

  return (
    <ScrollView
      testID="drill-scroll"
      onTouchStart={clock.touch}
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      {/* Web DrillRoute không nạp cu-know.css nên nền đầu trang giữ màu zoneTrail (#e6efe0) như _ref/05-luyen-tap.png */}
      <MoreZoneHeader
        zone="trail"
        eyebrow={t('drillEyebrow')}
        title={t('drillTitle')}
        right={<MoreStreakPill days={streak} />}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="drill-back"
          label={t('practiceLink')}
          onPress={onBack}
        />
      </View>

      {!finished && drill ? (
        <View key={`${seed}-${index}`} style={styles.qCard}>
          <View style={styles.qTop}>
            <View
              style={styles.meter}
              accessibilityRole="progressbar"
              accessibilityLabel={t('sessionProgress')}
              accessibilityValue={{ min: 0, max: session.length, now: shown }}
            >
              <View style={[styles.meterGain, { width: `${progressPct}%` }]} />
            </View>
            <Text style={styles.qCounter}>
              {index + 1} / {session.length}
            </Text>
          </View>

          <Text style={styles.eyebrow}>
            {t('itemOf', { type: t(`type.${drill.type}`), i: index + 1, n: session.length }).toUpperCase()}
          </Text>
          <Text style={styles.question}>{lang === 'en' && drill.type === 'match' ? t('qMatch') : lang === 'en' && drill.type === 'repeat' ? t('qRepeat') : drill.prompt}</Text>

          {(drill.type === 'quiz' ||
            drill.type === 'fill' ||
            drill.type === 'listen') && (
            <ChoiceView drill={drill} onDone={handleDone} />
          )}
          {drill.type === 'match' && (
            <MatchView drill={drill} onDone={handleDone} />
          )}
          {drill.type === 'repeat' && (
            <RepeatView drill={drill} onDone={handleDone} />
          )}
        </View>
      ) : null}

      {finished && session.length ? (
        <View style={styles.celebrate}>
          <Image
            source={cutitCelebrate}
            style={styles.celebrateCast}
            resizeMode="contain"
            accessibilityIgnoresInvertColors
          />
          <Text style={styles.celebrateTitle}>
            {t('sessionDone', { score, n: session.length })}
          </Text>
          <Text style={styles.celebrateDesc}>
            {t('sessionDoneHint')}
          </Text>
          <Pressable
            testID="drill-new-session"
            accessibilityRole="button"
            onPress={newSession}
            style={({ pressed }) => [
              styles.ctaBtn,
              styles.ctaFull,
              pressed && styles.ctaBtnPressed,
            ]}
          >
            <Text style={styles.ctaText}>{t('newSession')}</Text>
          </Pressable>
        </View>
      ) : null}
      {!session.length ? <Text style={styles.caption}>{lang === 'en'
        ? 'No published practice content is available.'
        : 'Chưa có nội dung luyện tập đã phát hành.'}</Text> : null}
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
  backWrap: {
    marginBottom: 8,
  },
  qCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
  },
  qTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 21,
  },
  meter: {
    flex: 1,
    height: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.bookRim,
    backgroundColor: theme.colors.line,
    overflow: 'hidden',
  },
  meterGain: {
    height: '100%',
    borderRadius: 20,
    backgroundColor: theme.colors.accentText,
  },
  qCounter: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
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
    marginBottom: 12,
    includeFontPadding: false,
  },
  drillBody: {
    gap: 12,
  },
  replies: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  choices: {
    gap: 10,
  },
  choice: {
    minHeight: 49,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  choiceRight: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    borderLeftWidth: 2,
  },
  choiceMatched: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    opacity: 0.72,
  },
  choiceWrong: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerInk,
    borderLeftWidth: 2,
  },
  choiceBadge: {
    minWidth: 27,
    paddingHorizontal: 4,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceBadgeRight: {
    borderColor: theme.colors.accentText,
  },
  choiceBadgeWrong: {
    borderColor: theme.colors.dangerInk,
  },
  choiceLetter: {
    fontFamily: theme.fonts.bodyMedium,
    fontSize: 11,
    lineHeight: 14,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  choiceLetterWrong: {
    color: theme.colors.dangerInk,
  },
  choiceText: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  choiceTextBold: {
    fontFamily: theme.fonts.bodyExtraBold,
  },
  choiceTextWrong: {
    color: theme.colors.dangerInk,
  },
  pressedSoft: {
    backgroundColor: theme.colors.surface2,
  },
  quietBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  quietBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 18,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  repeatPhrase: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26.4,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  matchGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  matchCol: {
    flex: 1,
    gap: 10,
  },
  feedback: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  feedbackWrong: {
    backgroundColor: theme.colors.dangerSoft,
  },
  reaction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
  },
  mascotCue: {
    position: 'relative',
    width: 57,
    height: 62,
    flexShrink: 0,
  },
  reactionCast: {
    width: 57,
    height: 62,
  },
  sparkleMark: {
    position: 'absolute',
    top: 0,
    right: 0,
    fontSize: 18,
    lineHeight: 18,
    color: '#8c611d',
  },
  reactionCopy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  feedbackStrong: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  feedbackDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkSoft,
    includeFontPadding: false,
  },
  feedbackWrongText: {
    color: theme.colors.dangerInk,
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
    marginBottom: 3,
  },
  ctaFull: {
    width: '100%',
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
  celebrate: {
    backgroundColor: theme.colors.zoneTrail,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingTop: 18,
    paddingBottom: 23,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 230,
  },
  celebrateCast: {
    width: 103,
    height: 103,
  },
  celebrateTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 32,
    lineHeight: 35,
    letterSpacing: -0.9,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  celebrateDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    marginBottom: 8,
    includeFontPadding: false,
  },
});
