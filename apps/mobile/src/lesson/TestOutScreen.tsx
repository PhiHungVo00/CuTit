import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { pathFullMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { CuIcon } from '../ui/CuIcon';
import { answerFeedback, celebrateFinish, currentStreak } from './answerFeedback';
import { getSpeechPreferences, type Dialect } from '../audio/playSample';
import { getCourse, isIntroUnit, packDialect, testOutSupported } from './contentData';
import { BadgeNotice } from './BadgeNotice';
import { EarnedMoment, isFirstXpOfDay } from './EarnedMoment';
import { finishTestOut, loadLessonDraft, saveLessonDraft, useLearningState } from './learningStore';
import { refKey, resumePending, summarizeSession, validLegacyTestSeed, type SessionState } from './lessonSession';
import { SessionRunner } from './SessionRunner';

const PASS = 0.8;
const coach = require('../assets/cutit/cutit-dong-vien.webp');
const happy = require('../assets/cutit/cutit-an-mung.webp');

type Phase =
  | { kind: 'loading' | 'intro' }
  | { kind: 'run'; draft?: SessionState }
  | { kind: 'pending'; draft: SessionState }
  | { kind: 'result'; pct: number; complete: boolean; passed: boolean; xp: number; firstXpToday: boolean };

export function TestOutScreen({ unitId, onBack, onOpen }: {
  unitId: string;
  onBack(): void;
  onOpen(path: string): void;
}) {
  const t = pathFullMessages.useT();
  const lang = useUiLanguage();
  const unit = getCourse().units.find(item => item.id === unitId);
  const count = unit?.testOut.filter(ref => ref.type !== 'teach' && ref.type !== 'trace' && ref.type !== 'traceLetter').length ?? 0;
  const visible = Boolean(unit && count && testOutSupported(unit.id) && (unit.group !== 'intro' || unit.reviewed));
  const saveKey = 'kiem-tra:' + unitId;
  const { xpByDay } = useLearningState();
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [dialect, setDialect] = useState<Dialect>('north');
  const [heroSize, setHeroSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    let active = true;
    void getSpeechPreferences().then(prefs => {
      if (active) setDialect(prefs.dialect);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    void loadLessonDraft(saveKey).then(draft => {
      if (!active) return;
      const valid = draft && unit && visible && draft.maxRetries === 0 &&
        (draft.legacySeedKey === undefined || validLegacyTestSeed(unit.id, draft.legacySeedKey)) &&
        unit.testOut.every((ref, slot) => draft.queue[slot]?.key === refKey(ref));
      if (valid && draft.done && draft.pending.length) {
        setPhase({ kind: 'run', draft: resumePending(draft) });
      } else if (valid && !draft.done && draft.queue[draft.pos]) {
        setPhase({ kind: 'run', draft });
      } else {
        setPhase({ kind: 'intro' });
      }
    });
    return () => { active = false; };
  }, [saveKey, unit, visible]);

  if (!unit || !visible) {
    return <ScrollView contentContainerStyle={styles.page}>
      <Text style={styles.title}>{t('notFound')}</Text>
      <Action label={t('backToPath')} onPress={onBack} />
    </ScrollView>;
  }
  if (phase.kind === 'loading') return null;
  const unitTitle = lang === 'en' ? unit.titleEn : unit.title;
  if (phase.kind === 'run') {
    const toneVoice = isIntroUnit(unit) ? packDialect(unit, dialect) : undefined;
    return <SessionRunner key={attempt} refs={unit.testOut} toneVoice={toneVoice} seedKey={phase.draft?.legacySeedKey ?? `${unit.id}-test-${attempt}`} title={unitTitle} pack={unit.id}
      maxRetries={0} initialState={phase.draft} ranked={{ kind: 'test', target: unit.id }}
      onClose={onBack} onStateChange={draft => {
        if (!draft.done || draft.pending.length) saveLessonDraft(saveKey, draft);
      }}
      onFinish={(outcome, draft) => {
        if (outcome.pending) {
          setPhase({ kind: 'pending', draft });
          return;
        }
        const expected = count - outcome.skipped;
        const complete = expected > 0 && outcome.total === expected;
        const accuracy = expected > 0 ? outcome.firstTryCorrect / expected : 0;
        const passed = complete && accuracy >= PASS;
        const streakBefore = currentStreak();
        const firstXpToday = isFirstXpOfDay(xpByDay);
        const xp = finishTestOut(unitId, passed);
        // Vượt lại unit đã vượt không cộng XP nên cũng không ăn mừng lần nữa.
        if (!passed) answerFeedback(false);
        else if (xp > 0) celebrateFinish(streakBefore);
        setPhase({ kind: 'result', complete, passed, xp, firstXpToday, pct: Math.round(accuracy * 100) });
      }} />;
  }
  if (phase.kind === 'intro') {
    return <ScrollView contentContainerStyle={[styles.page, styles.center]}>
      <View style={styles.panel}>
        <View
          style={styles.hero}
          onLayout={event => {
            const { width, height } = event.nativeEvent.layout;
            setHeroSize(prev =>
              prev.width === width && prev.height === height ? prev : { width, height },
            );
          }}
        >
          {heroSize.width > 0 && heroSize.height > 0 ? (
            <Svg
              pointerEvents="none"
              style={styles.heroBg}
              width={heroSize.width}
              height={heroSize.height}
            >
              <Defs>
                <LinearGradient id="testOutGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                  <Stop offset="0%" stopColor={theme.colors.zoneTrail} />
                  <Stop offset="100%" stopColor={theme.colors.mapPaper} />
                </LinearGradient>
              </Defs>
              <Rect x={0} y={0} width={heroSize.width} height={heroSize.height} fill="url(#testOutGrad)" />
            </Svg>
          ) : null}
          <View style={styles.scene} pointerEvents="none">
            <CuIcon id="home-scene" width={260} height={168} />
            <Image source={coach} style={styles.sceneMascot} />
          </View>
          <Text style={styles.kicker}>{t('testOutKicker').toUpperCase()}</Text>
          <Text accessibilityRole="header" style={styles.title}>{unitTitle}</Text>
        </View>
        <View style={styles.body}>
          <View style={styles.stats}>
            <View style={styles.stat}><Text style={styles.label}>{t('testOutCount')}</Text><Text style={styles.value}>{count}</Text></View>
            <View style={[styles.stat, styles.divider]}><Text style={styles.label}>{t('testOutPass')}</Text><Text style={styles.value}>{PASS * 100}%</Text></View>
          </View>
          <Text style={styles.rules}>{t('testOutRules')}</Text>
          <Action primary play label={t('testOutStart')} onPress={() => { setAttempt(a => a + 1); setPhase({ kind: 'run' }); }} />
          <Action label={t('backToPath')} onPress={onBack} />
        </View>
      </View>
    </ScrollView>;
  }
  const pending = phase.kind === 'pending' ? summarizeSession(phase.draft) : null;
  const whatKey = pending?.pendingSpeak === 0 ? 'pendingWhat.listen' :
    pending?.pendingSpeak === pending?.pending ? 'pendingWhat.speak' : 'pendingWhat.both';
  const canKey = pending?.pendingSpeak === 0 ? 'pendingCan.listen' :
    pending?.pendingSpeak === pending?.pending ? 'pendingCan.speak' : 'pendingCan.both';
  const message = phase.kind === 'result'
    ? !phase.complete ? t('testOutIncomplete')
      : !phase.passed ? t('testOutFailed', { pct: phase.pct })
      : phase.xp ? t('testOutPassed', { pct: phase.pct, xp: phase.xp })
      : t('testOutRepeatPassed', { pct: phase.pct })
    : t('testOutPending', { n: pending?.pending ?? 0, what: t(whatKey), can: t(canKey) });
  return <ScrollView contentContainerStyle={styles.page}>
    <Text accessibilityRole="header" style={styles.title}>{t('testOutTitle', { unit: unitTitle })}</Text>
    {!pending && <Text style={styles.rules}>{t('testOutIntro', { n: count, pct: PASS * 100 })}</Text>}
    <View style={[styles.panel, styles.result]}>
      <Image source={phase.kind === 'result' && phase.passed ? happy : coach} style={styles.mascot} />
      <Text accessibilityLiveRegion="polite" style={styles.resultText}>{message}</Text>
      {pending && <Text style={styles.rules}>{t('pendingSettings')} <Text style={styles.link} onPress={() => onOpen('/cai-dat/hoc')}>{t('pendingSettingsLink')}</Text></Text>}
    </View>
    {phase.kind === 'pending' && <Action primary label={t('pendingResume')} onPress={() => setPhase({ kind: 'run', draft: resumePending(phase.draft) })} />}
    {phase.kind === 'result' && phase.firstXpToday && phase.xp > 0 && <EarnedMoment />}
    {phase.kind === 'result' && phase.passed && <BadgeNotice />}
    {phase.kind === 'result' && !phase.passed && <Action primary label={t('testOutAgain')} onPress={() => { setAttempt(a => a + 1); setPhase({ kind: 'run' }); }} />}
    <Action label={pending ? t('pendingLater') : t('backToPath')} onPress={onBack} />
  </ScrollView>;
}

function Action({ label, onPress, primary, play }: {
  label: string;
  onPress(): void;
  primary?: boolean;
  play?: boolean;
}) {
  return <Pressable accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [styles.action, primary && styles.primary, primary && pressed && styles.primaryPressed]}>
    {play && <CuIcon id="play" size={22} color={theme.colors.accentInk} />}
    <Text style={[styles.link, primary && styles.primaryText]}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flexGrow: 1, padding: 14, gap: 12 },
  center: { justifyContent: 'center' },
  panel: { borderWidth: 1, borderColor: theme.colors.bookRim, borderRadius: theme.radius.lg,
    backgroundColor: theme.colors.surface, boxShadow: `0 4px 0 ${theme.colors.bookLayer}`, overflow: 'hidden' },
  hero: { width: '100%', alignItems: 'center', paddingHorizontal: 14, paddingTop: 18, paddingBottom: 22,
    position: 'relative', overflow: 'hidden', backgroundColor: theme.colors.zoneTrail, borderRadius: theme.radius.lg },
  heroBg: { position: 'absolute', top: 0, left: 0 },
  scene: { width: 260, height: 168, maxWidth: '100%', alignItems: 'center' },
  sceneMascot: { width: '47%', height: '72%', left: '36%', bottom: '7%', position: 'absolute', resizeMode: 'contain' },
  kicker: { color: theme.colors.accentText, fontFamily: theme.fonts.bodyExtraBold, fontSize: 12, letterSpacing: 1.5, marginTop: 8, marginBottom: 6 },
  title: { color: theme.colors.heading, fontFamily: theme.fonts.display, fontSize: 32, lineHeight: 36, textAlign: 'center' },
  body: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 10 },
  stats: { flexDirection: 'row', paddingBottom: 16, borderBottomWidth: 1, borderStyle: 'dashed', borderBottomColor: theme.colors.bookRim },
  stat: { flex: 1, alignItems: 'center', paddingHorizontal: 4, gap: 4 },
  divider: { borderLeftWidth: 1, borderColor: theme.colors.line },
  label: { color: theme.colors.ink, fontFamily: theme.fonts.bodyBold, fontSize: 14, textAlign: 'center' },
  value: { color: theme.colors.accentText, fontFamily: theme.fonts.display, fontSize: 32, lineHeight: 34 },
  rules: { color: theme.colors.ink, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 23, textAlign: 'center', marginVertical: 16 },
  action: { minHeight: 48, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, borderRadius: theme.radius.md },
  primary: { backgroundColor: theme.colors.accent, borderWidth: 1, borderColor: theme.colors.accent,
    boxShadow: `0 3px 0 ${theme.colors.btnEdge}`, marginBottom: 11 },
  primaryPressed: { transform: [{ translateY: 2 }], boxShadow: `0 1px 0 ${theme.colors.btnEdge}` },
  link: { color: theme.colors.accentText, fontFamily: theme.fonts.display, fontSize: 16 },
  primaryText: { color: theme.colors.accentInk },
  result: { padding: 16, alignItems: 'center', gap: 12 },
  mascot: { width: 96, height: 96, resizeMode: 'contain' },
  resultText: { color: theme.colors.heading, fontFamily: theme.fonts.display, fontSize: 18, textAlign: 'center' },
});
