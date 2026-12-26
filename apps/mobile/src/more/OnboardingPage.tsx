import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { GatewayRequestError, request } from '@vietlearning/api-client';
import { PlacementNextResponseSchema, type PlacementQuestionSchema } from '@vietlearning/contracts/api/endpoints';
import type { z } from 'zod';
import { getSpeechPreferences, setSpeechPreferences, speechVoices, type Dialect } from '../audio/playSample';
import { authErrorMessage } from '../auth/session';
import { saveOnboarding, useLearningState } from '../lesson/learningStore';
import { learnerFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { DetailButton, DetailCard, DetailPage, DetailText } from './DetailParts';
import type { SubRouteProps } from './index';

const GOAL_IDS = ['daily', 'travel', 'work', 'family'] as const;
const languages = [['en', 'English'], ['ko', '한국어'], ['ja', '日本語'], ['zh', '中文'], ['fr', 'Français'], ['other', 'other']] as const;
const DIALECT_IDS = ['north', 'central', 'south'] as const;
const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const couple = require('../assets/cutit/cutit-suy-nghi.webp');
const celebration = require('../assets/cutit/cutit-an-mung.webp');
type Question = z.infer<typeof PlacementQuestionSchema>;
type Mode = 'choose' | 'quiz' | 'manual' | 'result';

export function OnboardingPage({ onBack, open }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const profile = useLearningState().onboarding;
  const titles = [t('goalQ'), t('langQ'), t('dialectQ'), t('beginnerQ'), t('levelQ')];
  const levelHints = [t('level.1'), t('level.2'), t('level.3'), t('level.4'), t('level.5'), t('level.6')];
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState(profile?.goal);
  const [language, setLanguage] = useState(profile?.nativeLang);
  const [dialect, setDialect] = useState<Dialect | undefined>(profile?.dialect);
  const [moreLanguages, setMoreLanguages] = useState(false);
  const [mode, setMode] = useState<Mode>('choose');
  const [level, setLevel] = useState<number>();
  const [question, setQuestion] = useState<Question>();
  const [fromTest, setFromTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const quiz = useRef<{ id: string; controller?: AbortController } | null>(null);
  const failedChoice = useRef<number | undefined>(undefined);
  useEffect(() => () => quiz.current?.controller?.abort(), []);

  const runQuiz = async (choice?: number, restart = false) => {
    if (busy) return;
    if (restart || !quiz.current) {
      quiz.current = { id: globalThis.crypto?.randomUUID?.() ??
        'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16)) };
      setQuestion(undefined);
    }
    const controller = new AbortController();
    quiz.current.controller = controller;
    setMode('quiz');
    setBusy(true);
    setError('');
    const answer = choice === undefined || !question ? undefined : { questionId: question.id, choice };
    failedChoice.current = restart ? undefined : choice;
    try {
      const result = await request('/v1/placement/next', {
        body: { sessionId: quiz.current.id, ...(answer ? { answer } : {}) }, schema: PlacementNextResponseSchema, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.finished && result.assignedLevel) {
        setLevel(result.assignedLevel);
        setFromTest(true);
        setMode('result');
      } else if (!result.finished && result.question) {
        setQuestion(result.question);
      } else {
        setError(lang === 'en' ? t('quizOffline') : 'Chưa tải được câu hỏi. Hãy thử lại.');
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof GatewayRequestError && err.status === 409
        ? t('sessionExpired') : authErrorMessage(err));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  };
  const back = () => {
    if (!step) return onBack();
    setError('');
    if (step === 4 && mode !== 'choose') {
      quiz.current?.controller?.abort();
      quiz.current = null;
      setBusy(false);
      setQuestion(undefined);
      setMode('choose');
      return;
    }
    setStep(value => value - 1);
  };
  const finish = async (assignedLevel: number, skipIntro: boolean) => {
    if (!goal || !language || !dialect || busy) return;
    setBusy(true);
    try {
      const prefs = await getSpeechPreferences();
      setSpeechPreferences({ ...prefs, dialect, voiceId: speechVoices[dialect][0].id });
      await saveOnboarding({ goal, nativeLang: language, dialect, level: assignedLevel, skipIntro });
      open('/');
    } catch (err) { setError(authErrorMessage(err)); }
    finally { setBusy(false); }
  };

  const heading = step !== 4 || mode === 'choose' ? titles[step] : mode === 'manual'
    ? t('manualQ') : mode === 'result' ? t('yourLevel', { level: levels[(level ?? 1) - 1] })
    : question?.prompt ?? t('preparing');
  const next = (available: boolean) => <DetailButton primary label={t('next')} disabled={!available} onPress={() => setStep(n => n + 1)} />;
  return <DetailPage title={t('startTitle')} zone="trail" eyebrow={t('startEyebrow')} onBack={back}>
    <View style={styles.progress}><View style={[styles.fill, { width: `${(step + 1) * 20}%` }]} /></View>
    <DetailText>{t('stepOf', { n: step + 1, total: 5 })}</DetailText>
    <DetailCard>
      <View style={styles.header}>
        <View style={styles.copy}><DetailText title>{heading}</DetailText></View>
        <Image source={mode === 'result' ? celebration : couple} style={styles.pose} />
      </View>
      {step === 0 && <>
        <DetailText>{t('startHeroText')}</DetailText>
        <DetailText title>{t('goalLegend')}</DetailText>
        {GOAL_IDS.map(id => <DetailButton key={id} label={t(`goal.${id}`)} selected={id === goal} onPress={() => setGoal(id)} />)}
        {next(Boolean(goal))}
      </>}
      {step === 1 && <>
        <DetailText>{t('langWhy')}</DetailText>
        {(moreLanguages ? languages : languages.slice(0, 1)).map(([id, label]) =>
          <DetailButton key={id} label={id === 'other' ? t('langOther') : label} selected={id === language} onPress={() => setLanguage(id)} />)}
        {!moreLanguages && <DetailButton label={t('langMore')} onPress={() => setMoreLanguages(true)} />}
        {next(Boolean(language))}
      </>}
      {step === 2 && <>
        <DetailText>{t('dialectLater')}</DetailText>
        {DIALECT_IDS.map(id => <DetailButton key={id} label={t(`dialect.${id}`)} selected={id === dialect} onPress={() => setDialect(id)} />)}
        {next(Boolean(dialect))}
      </>}
      {step === 3 && <>
        <DetailButton primary label={t('beginnerYes')} disabled={busy} onPress={() => void finish(1, false)} />
        <DetailButton label={t('beginnerSome')} disabled={busy} onPress={() => setStep(4)} />
      </>}
      {step === 4 && mode === 'choose' && <>
        <DetailButton primary label={t('takeTest')} onPress={() => void runQuiz(undefined, true)} />
        <DetailText>{t('testHint')}</DetailText>
        <DetailButton label={t('pickLevel')} onPress={() => { setLevel(undefined); setMode('manual'); }} />
      </>}
      {step === 4 && mode === 'quiz' && <>
        {question && <DetailText>{t('quizLabel')}{t('quizProgress', { i: question.index, max: question.maxQuestions })}</DetailText>}
        {question?.options.map((option, i) => <DetailButton key={i} label={option} disabled={busy || Boolean(error)}
          onPress={() => void runQuiz(i)} />)}
        {busy && <DetailText>{t('processing')}</DetailText>}
        {error && <>
          <DetailButton label={t('retry')} onPress={() => void runQuiz(failedChoice.current)} />
          <DetailButton label={t('restart')} onPress={() => void runQuiz(undefined, true)} />
          <DetailButton label={t('pickLevelShort')} onPress={() => { setError(''); setLevel(undefined); setMode('manual'); }} />
        </>}
      </>}
      {step === 4 && mode === 'manual' && <>
        {levels.map((value, i) => <DetailButton key={value} label={`${value} · ${levelHints[i]}`} selected={level === i + 1} onPress={() => setLevel(i + 1)} />)}
        <DetailButton primary label={t('next')} disabled={!level} onPress={() => { setFromTest(false); setMode('result'); }} />
      </>}
      {step === 4 && mode === 'result' && level && <>
        <DetailText>{levelHints[level - 1]}{fromTest ? `. ${t('fromTest').replace(/;\s*$/, '.')}` : '.'}</DetailText>
        <DetailButton primary label={t('startLearning')} disabled={busy} onPress={() => void finish(level, true)} />
      </>}
      {error && <DetailText>{error}</DetailText>}
    </DetailCard>
  </DetailPage>;
}

const styles = StyleSheet.create({
  progress: { height: 10, borderRadius: 6, overflow: 'hidden', backgroundColor: theme.colors.line },
  fill: { height: '100%', backgroundColor: theme.colors.accent },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: theme.colors.zoneTrail,
    padding: 12, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.line },
  copy: { flex: 1 },
  pose: { width: 56, height: 64, resizeMode: 'contain' },
});
