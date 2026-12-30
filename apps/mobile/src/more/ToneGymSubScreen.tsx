import { playSample, stopSample } from '../audio/playSample';
import { playSfx } from '../audio/appAudio';
/**
 * Màn Phòng thanh điệu (`/phong-thanh`) — dựng theo web `ToneGymScreen.tsx`
 * (`apps/mfe-speech-lab/src/gym/`, `packages/ui/src/cu/cu-start.css`)
 * và ảnh mẫu `_ref/01-phong-thanh.png`.
 */
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { getToneSets, type ToneSet } from '../../../../packages/content/src/pitch/toneSets';
import { contentRevision, subscribeContent } from '../content/source';
import {
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SpeakerIcon } from '../lesson/LessonIcons';
import { useLearningState } from '../lesson/learningStore';
import { toneGymMessages } from '../i18n/tools';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import {
  CAST_IMAGES,
  getToneReference,
  type ToneId,
} from './moreData';
import { MoreBackButton, MoreIcon, MoreZoneHeader } from './MoreParts';
import {
  START_MS,
  TONES,
  catchToneRound,
  minimalPairQuestion,
  nextTimeLimit,
  recordGymListen,
  toneProgress,
  useGymByDay,
} from './toneGymModel';
import type { SubRouteProps } from './index';

type Tab = 'pairs' | 'catch' | 'progress';

const TAB_LABELS: { id: Tab; label: string }[] = [
  { id: 'pairs', label: 'Nghe phân biệt' },
  { id: 'catch', label: 'Bắt thanh' },
  { id: 'progress', label: 'Tiến bộ' },
];

const monoNow = () =>
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();

const toneNameFor = (id: ToneId, lang: 'vi' | 'en') => {
  const ref = getToneReference(id);
  return (lang === 'en' ? ref.nameEn : ref.name).toLowerCase();
};

function MinimalPairs({ seed, sets, revision }: { seed: number; sets: readonly ToneSet[]; revision: number }) {
  const t = toneGymMessages.useT();
  const lang = useUiLanguage();
  const toneName = (id: ToneId) => toneNameFor(id, lang);
  const [i, setI] = useState(0);
  const q = useMemo(() => minimalPairQuestion(seed + i, sets), [seed, i, sets]);
  const [chosen, setChosen] = useState<ToneId | null>(null);
  useEffect(() => {
    if (!q) return;
    void playSample(q.word);
    return () => stopSample();
  }, [q]);
  if (!q) return <Text style={styles.caption}>{lang === 'en' ? 'No tone sets are available to practise yet.' : 'Hiện chưa có bộ thanh điệu để tập.'}</Text>;
  const isRight = chosen !== null && chosen === q.answer;

  const choose = (tone: ToneId) => {
    if (chosen !== null || contentRevision() !== revision) return;
    setChosen(tone);
    playSfx(tone === q.answer ? 'dung' : 'sai');
    recordGymListen(q.answer, tone === q.answer);
  };

  return (
    <View style={styles.stack}>
      <View style={styles.gymAsk}>
        <Text style={styles.gymQ}>{t('pairsQ')}</Text>
        <Pressable
          testID="gym-pairs-listen"
          accessibilityRole="button"
          onPress={() => void playSample(q.word)}
          style={({ pressed }) => [
            styles.listenBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <SpeakerIcon size={18} color={theme.colors.ink} />
          <Text style={styles.listenBtnText}>{t('listen')}</Text>
        </Pressable>
      </View>

      <View
        accessibilityLabel={t('options')}
        style={styles.gridThree}
      >
        {q.options.map((o, idx) => {
          const right = chosen !== null && o.tone === q.answer;
          const wrong =
            chosen !== null && o.tone === chosen && o.tone !== q.answer;
          return (
            <Pressable
              key={o.tone}
              testID={`gym-pair-opt-${idx}`}
              accessibilityRole="button"
              accessibilityState={{ disabled: chosen !== null }}
              disabled={chosen !== null}
              onPress={() => choose(o.tone)}
              style={({ pressed }) => [
                styles.gymOptBig,
                right && styles.gymOptRight,
                wrong && styles.gymOptWrong,
                pressed && chosen === null && styles.pressedSoft,
              ]}
            >
              <Text
                style={[
                  styles.gymOptBigText,
                  wrong && styles.gymOptWrongText,
                ]}
              >
                {o.vi}
              </Text>
            </Pressable>
          );
        })}
        {q.options.length < 3 ? <View style={styles.gridSpacer} /> : null}
      </View>

      <Text style={styles.caption}>
        {t('noAudio')}
      </Text>

      {chosen !== null ? (
        <View accessibilityLiveRegion="polite" style={styles.feedback}>
          <View style={styles.gymSay}>
            <Image
              source={isRight ? CAST_IMAGES.happy : CAST_IMAGES.coach}
              style={styles.gymCast}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <Text style={styles.feedbackStrong}>
              {isRight
                ? t('right')
                : t('wrong', { word: q.word })}
            </Text>
          </View>
          <View style={styles.gymList}>
            {q.options.map(o => (
              <Text key={o.tone} style={styles.gymListItem}>
                {t('meaning', { word: o.vi, tone: toneName(o.tone), en: o.en })}
              </Text>
            ))}
          </View>
          <Pressable
            testID="gym-pairs-next"
            accessibilityRole="button"
            onPress={() => {
              setChosen(null);
              setI(x => x + 1);
            }}
            style={({ pressed }) => [
              styles.ctaBtn,
              pressed && styles.ctaBtnPressed,
            ]}
          >
            <Text style={styles.ctaText}>{t('nextQ')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const ROUND = 10;

function CatchTone({ seed, sets, revision }: { seed: number; sets: readonly ToneSet[]; revision: number }) {
  const t = toneGymMessages.useT();
  const lang = useUiLanguage();
  const toneName = (id: ToneId) => toneNameFor(id, lang);
  const [game, setGame] = useState(0);
  const round = useMemo(
    () => catchToneRound(seed + 1000 * game, ROUND, sets),
    [seed, game, sets],
  );
  const [started, setStarted] = useState(false);
  const [i, setI] = useState(0);
  const [limit, setLimit] = useState(START_MS);
  const [left, setLeft] = useState(START_MS);
  const [answer, setAnswer] = useState<{
    tone: ToneId | null;
    ok: boolean;
  } | null>(null);
  const [correct, setCorrect] = useState(0);
  const deadline = useRef(0);
  const answeredItem = useRef<number | null>(null);
  const item = round[i];
  const done = started && i >= round.length;

  const submit = (tone: ToneId | null) => {
    if (answer || !item || answeredItem.current === i || contentRevision() !== revision) return;
    answeredItem.current = i;
    const ok = tone === item.tone;
    setAnswer({ tone, ok });
    playSfx(ok ? 'dung' : 'sai');
    if (ok) setCorrect(c => c + 1);
    recordGymListen(item.tone, ok);
    setLimit(l => nextTimeLimit(l, ok));
  };

  useEffect(() => {
    if (!started || done || answer || !item) return;
    void playSample(item.word);
    deadline.current = monoNow() + limit;
    setLeft(limit);
    const id = setInterval(() => {
      const ms = deadline.current - monoNow();
      if (ms <= 0) {
        clearInterval(id);
        submit(null);
      } else {
        setLeft(ms);
      }
    }, 100);
    return () => {
      clearInterval(id);
      stopSample();
    };
  }, [started, i, done, answer, limit, item]);

  if (!round.length) return <Text style={styles.caption}>{lang === 'en' ? 'No tone sets are available to practise yet.' : 'Hiện chưa có bộ thanh điệu để tập.'}</Text>;

  if (!started || done) {
    return (
      <View style={styles.stack}>
        <Text style={styles.captionLead}>
          {t('catchIntro')}
        </Text>
        {done ? (
          <View accessibilityLiveRegion="polite" style={styles.msgBox}>
            <Text style={styles.msgText}>
              {t('catchDone', { c: correct, n: round.length, s: (limit / 1000).toFixed(1) })}
            </Text>
          </View>
        ) : null}
        <Pressable
          testID="gym-catch-start"
          accessibilityRole="button"
          onPress={() => {
            if (done) setGame(g => g + 1);
            answeredItem.current = null;
            setI(0);
            setCorrect(0);
            setAnswer(null);
            setLimit(START_MS);
            setStarted(true);
          }}
          style={({ pressed }) => [
            styles.ctaBtn,
            pressed && styles.ctaBtnPressed,
          ]}
        >
          <Text style={styles.ctaText}>
            {t(done ? 'again' : 'catchStart')}
          </Text>
        </Pressable>
      </View>
    );
  }

  const pct = answer ? 0 : Math.max(0, Math.min(100, (left / limit) * 100));

  return (
    <View style={styles.stack}>
      <View style={styles.gymAsk}>
        <Text style={styles.gymQ}>
          {t('catchQ', { i: i + 1, n: round.length })}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void playSample(item.word)}
          style={({ pressed }) => [
            styles.listenBtn,
            pressed && styles.pressedSoft,
          ]}
        >
          <SpeakerIcon size={18} color={theme.colors.ink} />
          <Text style={styles.listenBtnText}>{t('listen')}</Text>
        </Pressable>
      </View>

      <View
        style={styles.meter}
        accessibilityRole="progressbar"
        accessibilityLabel={t('timeLeft')}
        accessibilityValue={{ min: 0, max: limit, now: Math.round(answer ? 0 : left) }}
      >
        <View style={[styles.meterFill, { width: `${pct}%` }]} />
      </View>

      <View accessibilityLabel={t('tonesGroup')} style={styles.toneGrid}>
        {[0, 2, 4].map(startIdx => (
          <View key={startIdx} style={styles.toneGridRow}>
            {TONES.slice(startIdx, startIdx + 2).map(tone => {
              const right = answer !== null && tone === item.tone;
              return (
                <Pressable
                  key={tone}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: answer !== null }}
                  disabled={answer !== null}
                  onPress={() => submit(tone)}
                  style={[
                    styles.gymOpt,
                    right && styles.gymOptRight,
                  ]}
                >
                  <Text style={styles.gymOptText}>{toneName(tone)}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </View>

      {answer ? (
        <View accessibilityLiveRegion="polite" style={styles.feedback}>
          <View style={styles.gymSay}>
            <Image
              source={answer.ok ? CAST_IMAGES.happy : CAST_IMAGES.coach}
              style={styles.gymCast}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <Text style={styles.feedbackStrong}>
              {answer.tone === null
                ? t('timeout', { word: item.word, tone: toneName(item.tone) })
                : answer.ok
                ? t('catchRight', { word: item.word, tone: toneName(item.tone) })
                : t('catchWrong', { word: item.word, tone: toneName(item.tone) })}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setAnswer(null);
              setI(x => x + 1);
            }}
            style={({ pressed }) => [
              styles.ctaBtn,
              pressed && styles.ctaBtnPressed,
            ]}
          >
            <Text style={styles.ctaText}>{t('nextQ')}</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function ToneProgress() {
  const t = toneGymMessages.useT();
  const lang = useUiLanguage();
  const toneName = (id: ToneId) => toneNameFor(id, lang);
  const { toneStats } = useLearningState();
  const byDay = useGymByDay();
  const rows = toneProgress(toneStats, byDay);
  const pct = (x: number | null) =>
    x === null ? t('none') : `${Math.round(x * 100)}%`;

  return (
    <View style={styles.stack}>
      <Text style={styles.captionLead}>
        {t('progressLead')}
      </Text>
      <View accessibilityLabel={t('progressTable')} style={styles.progressList}>
        {rows.map(r => (
          <View key={r.tone} style={styles.toneCard}>
            <Text style={styles.toneCardTitle}>{toneName(r.tone)}</Text>
            <View style={styles.progressRow}>
              <Text style={styles.progressLabel}>{t('speak')}</Text>
              <View style={styles.meter}>
                <View
                  style={[styles.meterFill, { width: `${r.speakAvg ?? 0}%` }]}
                />
              </View>
              <Text style={styles.progressValue}>
                {r.speakAvg === null ? t('none') : `${r.speakAvg}/100`}
              </Text>
            </View>
            <View style={styles.progressRow}>
              <Text style={styles.progressLabel}>{t('hear')}</Text>
              <View style={styles.meter}>
                <View
                  style={[
                    styles.meterFill,
                    { width: `${(r.listenRate ?? 0) * 100}%` },
                  ]}
                />
              </View>
              <Text style={styles.progressValue}>{pct(r.listenRate)}</Text>
            </View>
            <View
              style={styles.trendRow}
              accessible
              accessibilityRole="image"
              accessibilityLabel={t('trend', {
                list: r.trend.map(x => (x === null ? t('dayNone') : `${Math.round(x * 100)}%`)).join(', '),
              })}
            >
              {r.trend.map((x, k) => (
                <View
                  key={k}
                  style={[
                    styles.trendBar,
                    x === null ? styles.trendOff : styles.trendOn,
                    { height: x === null ? '15%' : `${Math.max(15, x * 100)}%` },
                  ]}
                />
              ))}
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

export function ToneGymSubScreen({ onBack }: SubRouteProps) {
  const t = toneGymMessages.useT();
  const [tab, setTab] = useState<Tab>('pairs');
  const [seed] = useState(() => Date.now() % 2147483646);
  const revision = useSyncExternalStore(subscribeContent, contentRevision, contentRevision);
  const sets = useMemo(getToneSets, [revision]);

  return (
    <ScrollView
      testID="tone-gym-scroll"
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <MoreZoneHeader
        zone="practice"
        eyebrow={t('room')}
        title={t('title')}
        marginBottom={12}
      />

      <View style={styles.backWrap}>
        <MoreBackButton
          testID="tone-gym-back"
          label={t('back')}
          onPress={onBack}
        />
      </View>

      <View style={styles.card}>
        <View style={styles.insetHead}>
          <View style={styles.insetCopy}>
            <Text style={styles.eyebrow}>{t('tabs').toUpperCase()}</Text>
            <Text style={styles.insetLead}>
              {t('lead')}
            </Text>
          </View>
          <View style={styles.miniDetail}>
            <MoreIcon id="tone-staff-prop" width={62} height={53} />
          </View>
        </View>

        <View accessibilityRole="tablist" style={styles.gymTabs}>
          {TAB_LABELS.map(item => {
            const active = tab === item.id;
            return (
              <Pressable
                key={item.id}
                testID={`gym-tab-${item.id}`}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => setTab(item.id)}
                style={[styles.gymTabBtn, active && styles.gymTabBtnActive]}
              >
                <Text style={styles.gymTabText}>{t(`tab.${item.id}`)}</Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.gymPanel}>
          {tab === 'pairs' ? <MinimalPairs key={revision} seed={seed} sets={sets} revision={revision} /> : null}
          {tab === 'catch' ? <CatchTone key={revision} seed={seed} sets={sets} revision={revision} /> : null}
          {tab === 'progress' ? <ToneProgress /> : null}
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
  backWrap: {
    marginBottom: 13,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: 13,
    gap: 14,
  },
  insetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 14,
    backgroundColor: theme.colors.zonePractice,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 11,
    marginBottom: 12,
  },
  insetCopy: {
    flex: 1,
    minWidth: 0,
  },
  eyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 1.3,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  insetLead: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 18.6,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  miniDetail: {
    width: 62,
    height: 53,
    flexShrink: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gymTabs: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 14,
    backgroundColor: theme.colors.surface2,
  },
  gymTabBtn: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  gymTabBtnActive: {
    backgroundColor: theme.colors.surface,
    borderColor: theme.colors.accentText,
    boxShadow: `inset 0 -3px 0 ${theme.colors.accentText}`,
  },
  gymTabText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 16.5,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  gymPanel: {
    paddingTop: 2,
  },
  stack: {
    gap: 14,
  },
  gymAsk: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  gymQ: {
    flex: 1,
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  listenBtn: {
    minHeight: 48,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    flexShrink: 0,
  },
  listenBtnText: {
    fontFamily: theme.fonts.display,
    fontSize: 14,
    lineHeight: 16,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  gridThree: {
    flexDirection: 'row',
    gap: 8,
  },
  gridSpacer: {
    flex: 1,
  },
  gymOptBig: {
    flex: 1,
    minHeight: 62,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  gymOptBigText: {
    fontFamily: theme.fonts.display,
    fontSize: 24,
    lineHeight: 28,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  toneGrid: {
    gap: 8,
  },
  toneGridRow: {
    flexDirection: 'row',
    gap: 8,
  },
  gymOpt: {
    flex: 1,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
  },
  gymOptText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  gymOptRight: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    boxShadow: `inset 0 -3px 0 ${theme.colors.accentText}`,
  },
  gymOptWrong: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerInk,
  },
  gymOptWrongText: {
    color: theme.colors.dangerInk,
  },
  pressedSoft: {
    opacity: 0.75,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17.5,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  captionLead: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  feedback: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  gymSay: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  gymCast: {
    width: 48,
    height: 56,
    flexShrink: 0,
  },
  feedbackStrong: {
    flex: 1,
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  gymList: {
    gap: 4,
  },
  gymListItem: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  ctaBtn: {
    minHeight: 46,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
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
  msgBox: {
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 11,
    backgroundColor: theme.colors.surface2,
  },
  msgText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
  },
  meter: {
    flex: 1,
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
  progressList: {
    gap: 10,
  },
  toneCard: {
    gap: 7,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
    backgroundColor: theme.colors.canvas,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
  },
  toneCardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 22,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  progressRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  progressLabel: {
    width: 82,
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  progressValue: {
    width: 56,
    textAlign: 'right',
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  trendRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 4,
    height: 24,
  },
  trendBar: {
    flex: 1,
    borderRadius: 3,
  },
  trendOn: {
    backgroundColor: theme.colors.accentText,
  },
  trendOff: {
    backgroundColor: theme.colors.line,
  },
});
