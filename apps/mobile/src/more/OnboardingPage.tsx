import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { GatewayRequestError, request } from '@vietlearning/api-client';
import {
  PlacementNextResponseSchema,
  type PlacementQuestionSchema,
} from '@vietlearning/contracts/api/endpoints';
import type { z } from 'zod';
import {
  getSpeechPreferences,
  setSpeechPreferences,
  speechVoices,
  type Dialect,
} from '../audio/playSample';
import { authErrorMessage } from '../auth/session';
import { saveOnboarding, useLearningState } from '../lesson/learningStore';
import { learnerFullMessages } from '../i18n/learner';
import { setUiLanguage, useUiLanguage } from '../i18n';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import { PrefRadioGroup, PrimaryButton, QuietButton, SettingPaper } from './WebControls';
import type { SubRouteProps } from './index';

const GOAL_IDS = ['daily', 'travel', 'work', 'family'] as const;
const GOALS_WITH_HINT = new Set<string>(['daily', 'work', 'family']);
const MAIN_LANGS = [{ value: 'en', label: 'English' }] as const;
const MORE_LANGS = [
  ['ko', '한국어'],
  ['ja', '日本語'],
  ['zh', '中文'],
  ['fr', 'Français'],
  ['other', 'other'],
] as const;
const DIALECT_IDS = ['north', 'central', 'south'] as const;
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'] as const;
const mascotWave = require('../assets/cutit/cutit-chao.webp');
const mascotThink = require('../assets/cutit/cutit-suy-nghi.webp');
const mascotCelebrate = require('../assets/cutit/cutit-an-mung.webp');
type Question = z.infer<typeof PlacementQuestionSchema>;
type Mode = 'choose' | 'quiz' | 'manual' | 'result';

export function OnboardingPage({ onBack, open }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const profile = useLearningState().onboarding;
  const titles = [t('goalQ'), t('langQ'), t('dialectQ'), t('beginnerQ'), t('levelQ')];
  const levelHints = [
    t('level.1'),
    t('level.2'),
    t('level.3'),
    t('level.4'),
    t('level.5'),
    t('level.6'),
  ];
  const [step, setStep] = useState(0);
  const [goal, setGoal] = useState(profile?.goal);
  const [language, setLanguage] = useState(profile?.nativeLang);
  const [dialect, setDialect] = useState<Dialect | undefined>(profile?.dialect);
  const [moreLanguages, setMoreLanguages] = useState(
    Boolean(profile?.nativeLang && profile.nativeLang !== 'en'),
  );
  const [mode, setMode] = useState<Mode>('choose');
  const [level, setLevel] = useState<number>();
  const [question, setQuestion] = useState<Question>();
  const [fromTest, setFromTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [errorOffline, setErrorOffline] = useState(false);
  const quiz = useRef<{ id: string; controller?: AbortController } | null>(null);
  useEffect(() => () => quiz.current?.controller?.abort(), []);

  const runQuiz = async (choice?: number, restart = false) => {
    if (busy) return;
    if (restart || !quiz.current) {
      quiz.current = {
        id:
          globalThis.crypto?.randomUUID?.() ??
          'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
            Math.floor(Math.random() * 16).toString(16),
          ),
      };
      setQuestion(undefined);
    }
    const controller = new AbortController();
    quiz.current.controller = controller;
    setMode('quiz');
    setBusy(true);
    setError('');
    setErrorOffline(false);
    const answer =
      choice === undefined || !question ? undefined : { questionId: question.id, choice };
    try {
      const result = await request('/v1/placement/next', {
        body: { sessionId: quiz.current.id, ...(answer ? { answer } : {}) },
        schema: PlacementNextResponseSchema,
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (result.finished && result.assignedLevel) {
        setLevel(result.assignedLevel);
        setFromTest(true);
        setMode('result');
      } else if (!result.finished && result.question) {
        setQuestion(result.question);
      } else {
        setErrorOffline(true);
        setError(t('quizOffline'));
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        const offline =
          err instanceof GatewayRequestError &&
          (err.kind === 'offline' || err.kind === 'timeout');
        setErrorOffline(offline);
        setError(
          err instanceof GatewayRequestError && err.status === 409
            ? t('sessionExpired')
            : authErrorMessage(err),
        );
      }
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
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const stepHead = (heading: string, pose: 'wave' | 'think' = 'think') => (
    <View style={styles.stepHead}>
      <Text style={styles.stepTitle}>{heading}</Text>
      <Image
        source={pose === 'wave' ? mascotWave : mascotThink}
        style={styles.pose}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
      />
    </View>
  );

  return (
    <DetailPage
      title={t('startTitle')}
      zone="trail"
      eyebrow={t('startEyebrow')}
      hideBack
      onBack={back}
    >
      <View style={styles.stepBar}>
        <View
          accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: 5, now: step + 1 }}
          style={styles.progress}
        >
          <View style={[styles.fill, { width: `${(step + 1) * 20}%` }]} />
        </View>
        <Text style={styles.stepCount}>{t('stepOf', { n: step + 1, total: 5 })}</Text>
      </View>

      <SettingPaper style={styles.card}>
        {step === 0 ? (
          <>
            {stepHead(titles[0], 'wave')}
            <Text style={styles.lead}>
              {goal && GOALS_WITH_HINT.has(goal)
                ? t(`goal.${goal}.hint` as 'goal.daily.hint')
                : t('startHeroText')}
            </Text>
            <PrefRadioGroup
              legend={t('uiLangLegend')}
              value={lang}
              columns={2}
              pressedEdge
              options={[
                { value: 'en', label: 'English' },
                { value: 'vi', label: 'Tiếng Việt' },
              ]}
              onChange={nextLang => {
                void setUiLanguage(nextLang).catch(() => undefined);
              }}
            />
            <PrefRadioGroup
              legend={t('goalLegend')}
              value={goal}
              columns={2}
              showDot={false}
              centered
              pressedEdge
              options={GOAL_IDS.map(id => ({
                value: id,
                label: t(`goal.${id}`),
                hint: GOALS_WITH_HINT.has(id)
                  ? t(`goal.${id}.hint` as 'goal.daily.hint')
                  : undefined,
              }))}
              onChange={setGoal}
            />
            <PrimaryButton
              fullWidth
              label={t('next')}
              disabled={!goal}
              onPress={() => setStep(1)}
            />
          </>
        ) : null}

        {step === 1 ? (
          <>
            {stepHead(titles[1])}
            <Text style={styles.lead}>{t('langWhy')}</Text>
            <PrefRadioGroup
              legend={t('langLegend')}
              value={language}
              pressedEdge
              options={MAIN_LANGS}
              onChange={setLanguage}
            />
            <View style={styles.moreBox}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: moreLanguages }}
                onPress={() => setMoreLanguages(openMore => !openMore)}
                style={styles.moreToggle}
              >
                <Text style={styles.moreToggleText}>
                  {moreLanguages ? '▾ ' : '▸ '}
                  {t('langMore')}
                </Text>
              </Pressable>
              {moreLanguages ? (
                <View style={styles.moreBody}>
                  <PrefRadioGroup
                    legend={t('langMoreLegend')}
                    value={language}
                    pressedEdge
                    options={MORE_LANGS.map(([id, label]) => ({
                      value: id,
                      label: id === 'other' ? t('langOther') : label,
                    }))}
                    onChange={setLanguage}
                  />
                </View>
              ) : null}
            </View>
            <PrimaryButton
              fullWidth
              label={t('next')}
              disabled={!language}
              onPress={() => setStep(2)}
            />
          </>
        ) : null}

        {step === 2 ? (
          <>
            {stepHead(titles[2])}
            <Text style={styles.lead}>{t('dialectLater')}</Text>
            <PrefRadioGroup<Dialect>
              legend={t('dialectLegend')}
              value={dialect}
              pressedEdge
              options={DIALECT_IDS.map(id => ({
                value: id,
                label: t(`dialect.${id}`),
                hint: t(`dialect.${id}.hint`),
              }))}
              onChange={setDialect}
            />
            <PrimaryButton
              fullWidth
              label={t('next')}
              disabled={!dialect}
              onPress={() => setStep(3)}
            />
          </>
        ) : null}

        {step === 3 ? (
          <>
            {stepHead(titles[3])}
            <PrimaryButton
              fullWidth
              label={t('beginnerYes')}
              disabled={busy}
              onPress={() => void finish(1, false)}
            />
            <QuietButton
              fullWidth
              label={t('beginnerSome')}
              disabled={busy}
              onPress={() => setStep(4)}
            />
          </>
        ) : null}

        {step === 4 && mode === 'choose' ? (
          <>
            {stepHead(titles[4])}
            <PrimaryButton
              fullWidth
              label={t('takeTest')}
              onPress={() => void runQuiz(undefined, true)}
            />
            <Text style={styles.caption}>{t('testHint')}</Text>
            <QuietButton
              fullWidth
              label={t('pickLevel')}
              onPress={() => {
                setLevel(undefined);
                setMode('manual');
              }}
            />
          </>
        ) : null}

        {step === 4 && mode === 'quiz' ? (
          <>
            <Text style={styles.quizEyebrow}>
              {t('quizLabel')}
              {question
                ? t('quizProgress', { i: question.index, max: question.maxQuestions })
                : ''}
            </Text>
            <Text style={styles.stepTitle}>
              {question
                ? lang === 'en' && question.promptEn
                  ? question.promptEn
                  : question.prompt
                : t('preparing')}
            </Text>
            {question ? (
              <View style={styles.quizOptions}>
                {question.options.map((option, i) => (
                  <QuietButton
                    key={option}
                    fullWidth
                    label={option}
                    disabled={busy || Boolean(error)}
                    onPress={() => void runQuiz(i)}
                    style={styles.quizChoice}
                  />
                ))}
              </View>
            ) : null}
            {busy ? <Text style={styles.caption}>{t('processing')}</Text> : null}
            {error ? (
              <View style={styles.errorBox}>
                {errorOffline ? (
                  <Text accessibilityRole="header" style={styles.errorHeading}>
                    {t('quizOffline')}
                  </Text>
                ) : null}
                <Text style={styles.errorText}>{error}</Text>
                {question ? (
                  <PrimaryButton
                    fullWidth
                    label={t('retry')}
                    onPress={() => void runQuiz(undefined)}
                  />
                ) : null}
                <QuietButton
                  fullWidth
                  label={t('restart')}
                  onPress={() => void runQuiz(undefined, true)}
                />
                <QuietButton
                  fullWidth
                  label={t('pickLevelShort')}
                  onPress={() => {
                    setError('');
                    setLevel(undefined);
                    setMode('manual');
                  }}
                />
              </View>
            ) : null}
          </>
        ) : null}

        {step === 4 && mode === 'manual' ? (
          <>
            {stepHead(t('manualQ'))}
            <PrefRadioGroup
              legend={t('cefrLegend')}
              value={level ? String(level) : null}
              pressedEdge
              options={LEVELS.map((code, i) => ({
                value: String(i + 1),
                label: code,
                hint: levelHints[i],
              }))}
              onChange={val => setLevel(Number(val))}
            />
            <PrimaryButton
              fullWidth
              label={t('next')}
              disabled={!level}
              onPress={() => {
                setFromTest(false);
                setMode('result');
              }}
            />
          </>
        ) : null}

        {step === 4 && mode === 'result' && level ? (
          <View style={styles.resultWrap}>
            <Image
              source={mascotCelebrate}
              style={styles.resultPose}
              resizeMode="contain"
              accessibilityIgnoresInvertColors
            />
            <Text style={styles.resultTitle}>
              {t('yourLevel', { level: LEVELS[level - 1] })}
            </Text>
            <Text style={styles.resultDesc}>
              {levelHints[level - 1]}. {fromTest ? t('fromTest') : ''}
              {t('adapts')}
            </Text>
            <PrimaryButton
              fullWidth
              label={t('startLearning')}
              disabled={busy}
              onPress={() => void finish(level, true)}
            />
          </View>
        ) : null}

        {error && mode !== 'quiz' ? <Text style={styles.errorText}>{error}</Text> : null}
      </SettingPaper>

      {step > 0 ? <QuietButton fullWidth label={t('back')} onPress={back} /> : null}
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  stepBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  progress: {
    flex: 1,
    height: 8,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: theme.colors.line,
  },
  fill: {
    height: '100%',
    borderRadius: 20,
    backgroundColor: theme.colors.accentText,
  },
  stepCount: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 12,
    lineHeight: 16,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  card: {
    paddingHorizontal: 13,
    paddingVertical: 13,
    gap: 10,
  },
  stepHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    backgroundColor: theme.colors.zonePassport,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  stepTitle: {
    flex: 1,
    fontFamily: theme.fonts.display,
    fontSize: 19,
    lineHeight: 23,
    letterSpacing: -0.2,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  pose: {
    width: 46,
    height: 54,
    flexShrink: 0,
  },
  lead: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20.5,
    color: theme.colors.inkMuted,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 12.5,
    lineHeight: 18,
    color: theme.colors.inkMuted,
  },
  moreBox: {
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
  },
  moreToggle: {
    minHeight: 44,
    justifyContent: 'center',
  },
  moreToggleText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    color: theme.colors.ink,
  },
  moreBody: {
    paddingBottom: 12,
  },
  quizEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    letterSpacing: 1.1,
    textTransform: 'uppercase',
    color: theme.colors.accentText,
  },
  quizOptions: {
    gap: 8,
  },
  quizChoice: {
    justifyContent: 'flex-start',
    minHeight: 54,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  errorText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.dangerInk,
  },
  errorHeading: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 22,
    color: theme.colors.dangerInk,
  },
  resultWrap: {
    alignItems: 'center',
    gap: 10,
    paddingVertical: 6,
  },
  resultPose: {
    width: 120,
    height: 138,
  },
  resultTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.ink,
    textAlign: 'center',
  },
  resultDesc: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 21,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
});
