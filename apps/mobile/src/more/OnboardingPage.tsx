import { useEffect, useRef, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { GatewayRequestError, request } from '@vietlearning/api-client';
import { PlacementNextResponseSchema, type PlacementQuestionSchema } from '@vietlearning/contracts/api/endpoints';
import type { z } from 'zod';
import { getSpeechPreferences, setSpeechPreferences, speechVoices, type Dialect } from '../audio/playSample';
import { authErrorMessage } from '../auth/session';
import { saveOnboarding, useLearningState } from '../lesson/learningStore';
import { theme } from '../theme';
import { DetailButton, DetailCard, DetailPage, DetailText } from './DetailParts';
import type { SubRouteProps } from './index';

const goals = [
  ['daily', 'Giao tiếp hằng ngày'],
  ['travel', 'Du lịch Việt Nam'],
  ['work', 'Công việc'],
  ['family', 'Gia đình, cội nguồn'],
] as const;
const languages = [['en', 'English'], ['ko', '한국어'], ['ja', '日本語'], ['zh', '中文'], ['fr', 'Français'], ['other', 'Ngôn ngữ khác']] as const;
const dialects = [['north', 'Miền Bắc'], ['central', 'Miền Trung'], ['south', 'Miền Nam']] as const;
const levels = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const levelHints = ['Mới bắt đầu', 'Biết câu cơ bản', 'Giao tiếp được việc quen', 'Nói khá trôi chảy', 'Thành thạo', 'Gần như người bản ngữ'];
const titles = ['Chào bạn! Bạn học tiếng Việt để làm gì?', 'Ngôn ngữ mẹ đẻ của bạn?', 'Bạn muốn nghe giọng miền nào?',
  'Bạn mới bắt đầu học tiếng Việt hoàn toàn?', 'Trình độ hiện tại của bạn'];
const couple = require('../assets/cutit/cutit-suy-nghi.webp');
const celebration = require('../assets/cutit/cutit-an-mung.webp');
type Question = z.infer<typeof PlacementQuestionSchema>;
type Mode = 'choose' | 'quiz' | 'manual' | 'result';

export function OnboardingPage({ onBack, open }: SubRouteProps) {
  const profile = useLearningState().onboarding;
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
        setError('Chưa tải được câu hỏi. Hãy thử lại.');
      }
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof GatewayRequestError && err.status === 409
        ? 'Phiên làm bài đã hết hạn. Hãy làm lại từ đầu.' : authErrorMessage(err));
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
    ? 'Chọn trình độ gần đúng nhất' : mode === 'result' ? `Trình độ của bạn: ${levels[(level ?? 1) - 1]}`
    : question?.prompt ?? 'Đang chuẩn bị câu hỏi…';
  const next = (available: boolean) => <DetailButton primary label="Tiếp →" disabled={!available} onPress={() => setStep(n => n + 1)} />;
  return <DetailPage title="Bắt đầu" zone="trail" eyebrow="HÀNH TRÌNH CỦA BẠN" onBack={back}>
    <View style={styles.progress}><View style={[styles.fill, { width: `${(step + 1) * 20}%` }]} /></View>
    <DetailText>Bước {step + 1}/5</DetailText>
    <DetailCard>
      <View style={styles.header}>
        <View style={styles.copy}><DetailText title>{heading}</DetailText></View>
        <Image source={mode === 'result' ? celebration : couple} style={styles.pose} />
      </View>
      {step === 0 && <>
        <DetailText>Trả lời vài câu để mình chọn bài hợp với bạn.</DetailText>
        <DetailText title>Mục tiêu chính</DetailText>
        {goals.map(([id, label]) => <DetailButton key={id} label={label} selected={id === goal} onPress={() => setGoal(id)} />)}
        {next(Boolean(goal))}
      </>}
      {step === 1 && <>
        <DetailText>Bé Cu Tít dùng để giải thích lỗi dễ hiểu hơn.</DetailText>
        {(moreLanguages ? languages : languages.slice(0, 1)).map(([id, label]) =>
          <DetailButton key={id} label={label} selected={id === language} onPress={() => setLanguage(id)} />)}
        {!moreLanguages && <DetailButton label="Xem thêm ngôn ngữ" onPress={() => setMoreLanguages(true)} />}
        {next(Boolean(language))}
      </>}
      {step === 2 && <>
        <DetailText>Có thể đổi lại bất cứ lúc nào trong Tùy chỉnh.</DetailText>
        {dialects.map(([id, label]) => <DetailButton key={id} label={label} selected={id === dialect} onPress={() => setDialect(id)} />)}
        {next(Boolean(dialect))}
      </>}
      {step === 3 && <>
        <DetailButton primary label="Đúng, tôi mới bắt đầu" disabled={busy} onPress={() => void finish(1, false)} />
        <DetailButton label="Tôi đã biết một chút" disabled={busy} onPress={() => setStep(4)} />
      </>}
      {step === 4 && mode === 'choose' && <>
        <DetailButton primary label="Làm bài xếp lớp (8–12 câu)" onPress={() => void runQuiz(undefined, true)} />
        <DetailText>Câu hỏi khó dần hoặc dễ dần theo câu trả lời của bạn. Cần kết nối mạng.</DetailText>
        <DetailButton label="Tôi tự chọn trình độ" onPress={() => { setLevel(undefined); setMode('manual'); }} />
      </>}
      {step === 4 && mode === 'quiz' && <>
        {question && <DetailText>Bài xếp lớp · Câu {question.index}/{question.maxQuestions} (tối đa)</DetailText>}
        {question?.options.map((option, i) => <DetailButton key={i} label={option} disabled={busy || Boolean(error)}
          onPress={() => void runQuiz(i)} />)}
        {busy && <DetailText>Đang xử lý…</DetailText>}
        {error && <>
          <DetailButton label="Thử lại" onPress={() => void runQuiz(failedChoice.current)} />
          <DetailButton label="Làm lại từ đầu" onPress={() => void runQuiz(undefined, true)} />
          <DetailButton label="Tự chọn trình độ" onPress={() => { setError(''); setLevel(undefined); setMode('manual'); }} />
        </>}
      </>}
      {step === 4 && mode === 'manual' && <>
        {levels.map((value, i) => <DetailButton key={value} label={`${value} · ${levelHints[i]}`} selected={level === i + 1} onPress={() => setLevel(i + 1)} />)}
        <DetailButton primary label="Tiếp →" disabled={!level} onPress={() => { setFromTest(false); setMode('result'); }} />
      </>}
      {step === 4 && mode === 'result' && level && <>
        <DetailText>{levelHints[level - 1]}{fromTest ? '. Kết quả từ bài xếp lớp.' : '.'}</DetailText>
        <DetailButton primary label="Bắt đầu học" disabled={busy} onPress={() => void finish(level, true)} />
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
