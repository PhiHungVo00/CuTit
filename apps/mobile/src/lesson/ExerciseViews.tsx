/**
 * Các dạng bài tập trong phiên học — khớp giao diện web:
 * - `TeachCardView`: `packages/exercises/src/teach/TeachCard.tsx` (`_ref/01-bai-hoc-u0al1.png`)
 * - `ChoiceExerciseView`: `packages/exercises/src/choice/ChoiceExercise.tsx`
 * - `ToneExerciseView`: `packages/exercises/src/tone/ToneExercise.tsx`
 * - `BuildExerciseView` / `AssembleExerciseView`: dạng hỗ trợ cho các bài khác.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { gatewayBaseUrl, GatewayRequestError, request } from '@vietlearning/api-client';
import { AssessResponseSchema, type AssessResponse } from '@vietlearning/contracts/api/speech';
import { checkSentenceOrder, type SentenceItem } from '@vietlearning/contracts/a8';
import type { ToneAnalysisResult } from '../../../../packages/audio-dsp/src/pitch/analyze';
import { SPEAK_PASS, toneVerdict } from '../../../../packages/audio-dsp/src/pitch/passing';
import { playSample, stopSample } from '../audio/playSample';
import { session, onAccountLocked } from '../auth/session';
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePcmRecorder, type PcmResult } from '../record/usePcmRecorder';
import { analyzeRecording } from '../record/analyzeRecording';
import { exerciseMessages } from '../i18n/lesson';
import { useUiLanguage } from '../i18n';
import { serviceMessages } from '../shell/serviceStatus';
import { theme } from '../theme';
import {
  displayPiece,
  rng,
  toneName,
  type ExerciseItem,
  type ExerciseResult,
} from './buildExercise';
import { answerFeedback } from './answerFeedback';
import { ContourChart } from './ContourChart';
import { ExplainButton, type ExplainQuestion } from './ExplainButton';
import { TONE_SETS } from '../../../../packages/content/src/pitch/toneSets';
import { findLetter, findMedia, findSyllable, getCourse, getTone, rimeText, sentenceText, type ToneId } from './contentData';
import { SpeakerIcon } from './LessonIcons';
import { SpeakResult } from './SpeakResult';
import { getDeviceSettings, subscribeDeviceSettingsChanges, updateDeviceSettings, useDeviceSettings } from '../more/deviceSettings';
import { beginVoiceAccess, confirmVoice, flushVoiceGrant, onVoiceInvalidated, rejectVoice, voiceCurrent, voiceOwnerMatches, voiceToken, type VoiceAccess } from '../chat/voiceConsent';
import { composeSyllable } from './composeSyllable';
import { ToneGlyph } from './ToneGlyph';

// Cùng hai hình với `FeedbackMascot` của web: đúng thì động viên, sai thì suy nghĩ.
const cutitPraise = require('../assets/cutit/cutit-dong-vien.webp');
const cutitCoach = require('../assets/cutit/cutit-suy-nghi.webp');

function LessonImage({ id, onError }: { id: string; onError?(): void }) {
  const image = findMedia(id);
  // Ảnh không tải được thì bỏ hẳn chỗ trống, như web.
  const [failed, setFailed] = useState(false);
  if (!image?.file || failed) return null;
  return (
    <Image
      accessibilityLabel={image.altVi}
      source={{ uri: `${gatewayBaseUrl()}/media/${encodeURIComponent(image.file)}` }}
      resizeMode="contain"
      style={styles.lessonImage}
      onError={() => { setFailed(true); onError?.(); }}
    />
  );
}

function PrimaryButton({
  label,
  onPress,
  disabled = false,
  testID,
}: {
  label: string;
  onPress(): void;
  disabled?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.ctaOuter}
    >
      {({ pressed }) => (
        <View style={[styles.ctaEdge, disabled && styles.ctaEdgeDisabled]}>
          <View
            style={[
              styles.ctaInner,
              disabled && styles.ctaInnerDisabled,
              pressed && !disabled && styles.ctaPressed,
            ]}
          >
            <Text
              style={[
                styles.ctaText,
                disabled && styles.ctaTextDisabled,
              ]}
            >
              {label}
            </Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

/** Nút 🐢 đọc chậm, khớp `SlowButton.tsx` của web. */
function SlowButton({ onPress, disabled = false }: { onPress(): void; disabled?: boolean }) {
  const t = exerciseMessages.useT();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('listenSlow')}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.quietBtn, styles.quietBtnSoft, styles.slowBtn, disabled && styles.disabledBtn]}
    >
      <Text style={styles.slowText}>🐢</Text>
    </Pressable>
  );
}

function QuietButton({
  label,
  onPress,
  icon,
  soft = false,
  fullWidth = false,
  disabled = false,
  muted = false,
  wrapText = false,
  testID,
}: {
  label: string;
  onPress(): void;
  icon?: boolean;
  soft?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
  muted?: boolean;
  wrapText?: boolean;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quietBtn,
        soft && styles.quietBtnSoft,
        fullWidth && styles.fullWidth,
        disabled && styles.disabledBtn,
        pressed && !disabled && styles.quietBtnPressed,
      ]}
    >
      {icon && <SpeakerIcon size={20} color={theme.colors.ink} />}
      <Text
        style={[
          styles.quietText,
          muted && styles.quietTextMuted,
          wrapText && styles.quietTextWrap,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function FeedbackBox({
  correct,
  title,
  body,
  extra,
  explain,
  nextLabel,
  onNext,
  children,
}: {
  children?: ReactNode;
  /** Câu sai có thể hỏi thêm lời giải thích. */
  explain?: ExplainQuestion;
  correct: boolean;
  title: string;
  body?: string;
  extra?: string;
  nextLabel?: string;
  onNext(): void;
}) {
  const t = exerciseMessages.useT();
  return (
    <View
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={[styles.feedback, !correct && styles.feedbackWrong]}
    >
      <View style={styles.reaction}>
        <Image
          source={correct ? cutitPraise : cutitCoach}
          style={styles.reactionMascot}
          resizeMode="contain"
          accessibilityLabel={
            correct ? t('mascotPraise') : t('mascotCoach')
          }
        />
        <View style={styles.reactionBody}>
          <Text
            style={[
              styles.feedbackTitle,
              !correct && styles.feedbackWrongText,
            ]}
          >
            {title}
          </Text>
          {body ? (
            <Text
              style={[
                styles.feedbackText,
                !correct && styles.feedbackWrongText,
              ]}
            >
              {body}
            </Text>
          ) : null}
          {extra ? (
            <Text
              style={[
                styles.feedbackExtra,
                !correct && styles.feedbackWrongText,
              ]}
            >
              {extra}
            </Text>
          ) : null}
        </View>
      </View>
      {children}
      {explain && !correct ? <ExplainButton question={explain} /> : null}
      <View style={styles.feedbackBtnWrap}>
        <PrimaryButton
          testID="lesson-next"
          label={nextLabel ?? t('next')}
          onPress={onNext}
        />
      </View>
    </View>
  );
}

/** Mô tả và biểu đồ mẫu ở các tiếng dạy thanh của Nhập môn (ma, la, ca), khớp `SyllableDetails` của web. */
function TeachTone({ syllableId }: { syllableId: string }) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const syllable = findSyllable(syllableId);
  const tone = syllable && getTone(syllable.tone);
  const taught = syllable && tone && /^[mlc]a$/.test(`${syllable.onset ? findLetter(syllable.onset)?.glyph : ''}${syllable.rime ? rimeText(syllable.rime) : ''}`) &&
    TONE_SETS.some(set => set.forms[syllable.tone]?.vi === syllable.text) &&
    getCourse().units.find(unit => unit.id === 'u0b')?.lessons.some(lesson =>
      lesson.exercises.some(ref => ref.type === 'teach' && ref.target.kind === 'syllable' && ref.target.id === syllable.id));
  if (!tone || !taught) return null;
  return (
    <View testID="lesson-teach-tone" style={styles.teachTone}>
      <Text style={styles.teachNote}>{lang === 'en' ? tone.descriptionEn : tone.description}</Text>
      {tone.id === 'nga' ? <Text style={styles.teachNote}>{t('teachSouthernNga')}</Text> : null}
      <ContourChart reference={tone.contour} label={t('teachPitchChart')} referenceOnly />
    </View>
  );
}

export function TeachCardView({
  item,
  pack,
  onDone,
}: {
  pack?: string;
  item: Extract<ExerciseItem, { kind: 'teach' }>;
  onDone(r: ExerciseResult): void;
}) {
  const t = exerciseMessages.useT();

  return (
    <View style={styles.exBody}>
      <View style={styles.teachScene}>
        <View style={styles.teachCopy}>
          <Text
            testID="lesson-teach-glyph"
            accessibilityRole="header"
            style={styles.teachGlyph}
          >
            {item.text}
          </Text>
          {item.syllableInfo ? (
            <Text style={styles.teachSyllable}>{item.syllableInfo}</Text>
          ) : null}
          {item.meaning ? (
            <Text style={styles.teachMeaning}>{item.meaning}</Text>
          ) : null}
        </View>
      </View>

      {item.key.startsWith('teach:syllable:') ? <TeachTone syllableId={item.key.slice('teach:syllable:'.length)} /> : null}
      {item.image ? <LessonImage id={item.image} /> : null}
      {item.note ? <Text style={styles.teachNote}>{item.note}</Text> : null}

      {item.sound ? (
        <View style={styles.audioRow}>
          <QuietButton
            label={t('teachListen')}
            icon
            soft
            onPress={() => void playSample(item.sound!, { pack })}
          />
        </View>
      ) : null}

      <PrimaryButton
        testID="lesson-teach-continue"
        label={t('teachContinue')}
        onPress={() =>
          onDone({
            key: item.key,
            correct: true,
            skipped: false,
            quality: 5,
            answer: item.text,
          })
        }
      />
    </View>
  );
}

export function ChoiceExerciseView({
  item,
  pack,
  retryAtEnd,
  onDone,
  onSkip,
  onListenFallback,
}: {
  pack?: string;
  item: Extract<ExerciseItem, { kind: 'choice' }>;
  retryAtEnd?: boolean;
  onDone(r: ExerciseResult): void;
  onSkip?(): void;
  onListenFallback?(fallback: boolean): void;
}) {
  const t = exerciseMessages.useT();
  const [chosen, setChosen] = useState<string | null>(null);
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = Boolean(item.image && findMedia(item.image)?.file && !imageFailed);
  const intro = item.variant === 'pickImage' || item.variant === 'listenPick';
  const listen = item.variant === 'listen' || intro;
  const correct = chosen === item.answer;
  useEffect(() => {
    if (item.variant === 'pickImage') onListenFallback?.(!hasImage);
  }, [item.variant, hasImage, onListenFallback]);
  // Câu nghe chọn tự đọc một lần khi mở, như web.
  useEffect(() => {
    if (item.variant === 'listen' && item.speak) void playSample(item.speak, { pack });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [item.key]);

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.variant === 'pickImage' && !hasImage ? t('listenPickPrompt') : item.prompt}
      </Text>
      {hasImage && item.image ? <LessonImage id={item.image} onError={() => setImageFailed(true)} /> : null}

      {item.display ? (
        <View style={styles.displayBox}>
          <Text style={styles.displayText}>{item.display}</Text>
        </View>
      ) : null}

      {item.hint ? <Text style={styles.hintText}>{item.hint}</Text> : null}

      {hasImage && item.speak && (item.hearPicture || chosen !== null) ? (
        <View style={styles.wrapRow}>
          <QuietButton
            testID="lesson-hear-picture"
            label={t('hearPicture')}
            icon
            soft
            onPress={() => void playSample(item.speak!, { pack })}
          />
        </View>
      ) : null}
      {item.speak && !hasImage ? (
        <View style={styles.wrapRow}>
          <QuietButton
            label={intro ? t('teachListen') : t('replay')}
            icon
            soft
            onPress={() => void playSample(item.speak!, { pack })}
          />
          <SlowButton onPress={() => void playSample(item.speak!, { pack, slow: true })} />
          {listen && onSkip && chosen === null ? (
            <QuietButton
              label={t('cantListen')}
              muted
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      <View
        style={styles.choices}
        accessibilityLabel={t('choices')}
      >
        {item.options.map((opt, idx) => {
          const isPicked = chosen === opt;
          const isRight = chosen !== null && opt === item.answer;
          const isWrong = chosen !== null && isPicked && opt !== item.answer;
          return (
            <Pressable
              key={`${opt}-${idx}`}
              testID={`lesson-choice-${idx}`}
              accessibilityRole="button"
              accessibilityState={{
                disabled: chosen !== null,
                selected: isPicked,
              }}
              disabled={chosen !== null}
              onPress={() => {
                setChosen(opt);
                answerFeedback(opt === item.answer);
              }}
              style={[
                styles.choice,
                isRight && styles.choiceRight,
                isWrong && styles.choiceWrong,
              ]}
            >
              <View
                style={[
                  styles.choiceBadge,
                  isRight && styles.choiceBadgeRight,
                  isWrong && styles.choiceBadgeWrong,
                ]}
              >
                <Text style={styles.choiceBadgeText}>
                  {String.fromCharCode(65 + idx)}
                </Text>
              </View>
              <Text
                style={[
                  styles.choiceLabel,
                  isRight && styles.choiceLabelBold,
                  isWrong && styles.choiceLabelWrong,
                ]}
              >
                {opt}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {chosen !== null ? (
        <FeedbackBox
          correct={correct}
          title={
            correct
              ? t('right').trimEnd()
              : t('wrong', { answer: item.answer }).trimEnd()
          }
          body={item.explanation}
          extra={
            [
              !correct && retryAtEnd !== undefined ? item.glosses?.[chosen] : undefined,
              !correct && retryAtEnd ? t('retryAtEnd') : undefined,
            ].filter(Boolean).join('\n') || undefined
          }
          explain={{
            kind: 'choice',
            question: [item.prompt, item.display].filter(Boolean).join(' — '),
            answer: item.answer,
            userAnswer: chosen,
          }}
          onNext={() =>
            onDone({
              key: item.key,
              selected: chosen,
              correct,
              skipped: false,
              quality: correct ? 5 : 1,
              answer: item.answer,
            })
          }
        />
      ) : null}
    </View>
  );
}

export function ToneExerciseView({
  item,
  pack,
  onDone,
  onSkip,
  xpTone,
  retryAtEnd,
}: {
  pack?: string;
  retryAtEnd?: boolean;
  /** Bản ghi đầu tiên của câu, để máy chủ tự chấm cho XP xác thực. */
  xpTone?: (clip: PcmResult) => void;
  item: Extract<ExerciseItem, { kind: 'tone' }>;
  onDone(r: ExerciseResult): void;
  onSkip?(): void;
}) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const tone = getTone(item.tone);
  const recorder = usePcmRecorder({ discardAfterUse: true });
  const recording = recorder.state === 'recording';

  const [analysis, setAnalysis] = useState<ToneAnalysisResult | null>(null);
  const [analysisError, setAnalysisError] = useState(false);
  const [busy, setBusy] = useState(false);
  const result = analysis?.ok ? analysis : null;
  const verdict = result ? toneVerdict(result.targetScore.score, result.bestMatch === item.tone) : null;
  const xpToneRef = useRef(xpTone);
  xpToneRef.current = xpTone;

  useEffect(() => {
    if (!recorder.result) return;
    let current = true;
    xpToneRef.current?.(recorder.result);
    setBusy(true);
    setAnalysisError(false);
    void analyzeRecording(recorder.result, item.tone).then(value => {
      if (!current) return;
      setAnalysis(value);
      if (value.ok) answerFeedback(toneVerdict(value.targetScore.score, value.bestMatch === item.tone) !== 'bad');
    }).catch(() => {
      if (current) setAnalysisError(true);
    }).finally(() => {
      if (current) setBusy(false);
    });
    return () => { current = false; };
  }, [recorder.result, item.tone]);

  // Web tự dừng sau 2,5 giây: đủ cho một tiếng, khỏi phải bấm lần nữa.
  const stopRecording = recorder.stop;
  useEffect(() => {
    if (!recording) return;
    const timer = setTimeout(() => void stopRecording(), MAX_TONE_MS);
    return () => clearTimeout(timer);
  }, [recording, stopRecording]);

  const errorText = recorder.error ?? (analysisError ? t('err.failed') : analysis?.ok === false ? t('err.no-voice') : undefined);
  const statusText = recording ? t('status.recording', { s: MAX_TONE_MS / 1000 })
    : busy ? t('status.analyzing')
    : errorText ? t('status.again')
    : result ? '' : t('status.idle');

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>

      <View style={styles.toneHead}>
        <Text style={styles.toneWord}>{item.word}</Text>
        <View style={styles.wrapRow}>
          <QuietButton
            label={t('playSample')}
            icon
            onPress={() => void playSample(item.word, { pack })}
            disabled={recording}
          />
          <SlowButton onPress={() => void playSample(item.word, { pack, slow: true })} disabled={recording} />
        </View>
      </View>

      {tone ? (
        <>
          <Text style={styles.caption}>{lang === 'en' ? tone.descriptionEn : tone.description}</Text>
          <ContourChart
            reference={tone.contour}
            learner={result?.contour ?? null}
            label={t('chartLabel', { tone: toneName(item.tone, lang) })}
          />
        </>
      ) : null}

      <MicBox
        testID="lesson-tone-mic"
        label={t(recording ? 'stopRec' : 'startRec')}
        recording={recording}
        disabled={busy || Boolean(result)}
        status={statusText}
        onPress={() => {
          if (recording) {
            void recorder.stop();
          } else {
            stopSample();
            setAnalysis(null);
            setAnalysisError(false);
            void recorder.start();
          }
        }}
      />
      {errorText && !recording && !busy ? <MicError>{errorText}</MicError> : null}

      {result && verdict ? (
        <FeedbackBox
          correct={verdict !== 'bad'}
          title={t(`verdict.${verdict}`)}
          body={[
            t('toneScore', { score: result.targetScore.score }),
            result.bestMatch !== item.tone ? t('soundsLike', { tone: toneName(result.bestMatch, lang) }) : '',
          ].filter(Boolean).join('\n')}
          extra={verdict === 'bad' && retryAtEnd ? t('retryAtEnd') : undefined}
          onNext={() => onDone({
            key: item.key, correct: verdict !== 'bad', skipped: false,
            quality: verdict === 'good' ? 5 : verdict === 'ok' ? 3 : 1,
            answer: item.word, tone: item.tone, score: result.targetScore.score,
          })}
        />
      ) : onSkip ? (
        <QuietButton label={t('cantSpeak')} fullWidth muted disabled={recording || busy} onPress={onSkip} />
      ) : null}

    </View>
  );
}

/** Nút micro tròn và dòng trạng thái, khớp `.mic-box` của web. */
function MicBox({ testID, statusID, label, recording, disabled, status, onPress }: {
  testID: string; statusID?: string; label: string; recording: boolean; disabled: boolean; status: string; onPress(): void;
}) {
  return (
    <View style={styles.micBox}>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: recording, disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [
          styles.micEdge,
          recording && styles.micEdgeRecording,
          disabled && styles.disabledBtn,
          pressed && styles.micPressed,
        ]}
      >
        <View style={[styles.micBtn, recording && styles.micBtnRecording]}>
          <Text style={styles.micIcon}>{recording ? '⏹️' : '🎙️'}</Text>
        </View>
      </Pressable>
      <Text style={styles.micState} accessibilityLiveRegion="polite" testID={statusID}>{status}</Text>
    </View>
  );
}

/** Lời báo lỗi khi thu hoặc chấm, khớp `.feedback.wrong` của web. */
function MicError({ children, testID }: { children: string; testID?: string }) {
  return (
    <View style={[styles.feedback, styles.feedbackWrong]} accessibilityRole="alert">
      <Text testID={testID} style={[styles.feedbackText, styles.feedbackWrongText]}>{children}</Text>
    </View>
  );
}

const SPELLING_GROUPS = ['c k q', 'g gh', 'ng ngh'].map(group => group.split(' '));

/** Truyện đạt khi đúng ≥ 2/3 số câu. Điểm chất lượng SM-2: đúng hết 5, đạt 3, chưa đạt 1. */
export function gradeStory(right: number, total: number): { correct: boolean; quality: number } {
  const correct = right >= Math.ceil((total * 2) / 3);
  return { correct, quality: right === total ? 5 : correct ? 3 : 1 };
}

function spellingHint(
  syllableId: string,
  chosenOnset: string | null,
  targetOnset: string | null,
  lang: 'vi' | 'en',
): string | undefined {
  if (!chosenOnset || chosenOnset === targetOnset) return undefined;
  const syllable = findSyllable(syllableId);
  const correctOnset = syllable?.onset ?? targetOnset;
  const expected = correctOnset ? findLetter(correctOnset) : undefined;
  const chosen = findLetter(chosenOnset);
  if (
    !expected ||
    !chosen ||
    expected.glyph === chosen.glyph ||
    !SPELLING_GROUPS.some(
      group => group.includes(expected.glyph) && group.includes(chosen.glyph),
    )
  ) {
    return undefined;
  }
  return lang === 'en' ? expected.spellingNoteEn : expected.spellingNote;
}

type AssemblePiece<T extends string> = {
  id: T;
  text: string;
  label?: string;
  tone?: ToneId;
};

/** Mỗi nhóm là một hàng chọn một mảnh; nhóm nhiều hơn ba mảnh sẽ xuống hàng, không tràn ngang. */
function AssemblePieceGroup<T extends string>({
  category,
  label,
  pieces,
  selected,
  checked,
  onSelect,
}: {
  category: 'onset' | 'rime' | 'tone';
  label: string;
  pieces: readonly AssemblePiece<T>[];
  selected: T | null;
  checked: boolean;
  onSelect(id: T): void;
}) {
  const rows: AssemblePiece<T>[][] = [];
  for (let i = 0; i < pieces.length; i += 3) {
    rows.push(pieces.slice(i, i + 3));
  }
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.assembleGroup}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.assembleRow}>
          {row.map(piece => {
            const active = selected === piece.id;
            return (
              <Pressable
                key={piece.id}
                testID={`assemble-${category}-${piece.id || 'empty'}`}
                accessibilityRole="radio"
                accessibilityLabel={piece.label ?? piece.text}
                accessibilityState={{ checked: active, disabled: checked }}
                disabled={checked}
                onPress={() => onSelect(piece.id)}
                style={({ pressed }) => [
                  styles.assembleTile,
                  piece.tone && styles.assembleToneTile,
                  active && styles.assembleTileActive,
                  pressed && !checked && styles.quietBtnPressed,
                ]}
              >
                {piece.tone ? (
                  <>
                    <ToneGlyph
                      tone={piece.tone}
                      width={26}
                      height={32}
                      color={active ? theme.colors.accentText : theme.colors.badgeEarnedInk}
                      testID={`assemble-tone-icon-${piece.tone}`}
                    />
                    <Text style={[styles.assembleToneLabel, active && styles.assembleToneTextActive]}>
                      {piece.text}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.assembleTileText}>{piece.text}</Text>
                )}
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

function shortToneName(full: string, lang: 'vi' | 'en'): string {
  return lang === 'vi' ? full.replace(/^thanh /, '') : full.replace(/ tone$/, '');
}

export function AssembleExerciseView({
  item,
  pack,
  retryAtEnd,
  onDone,
  onSkip,
}: {
  item: Extract<ExerciseItem, { kind: 'assemble' }>;
  pack?: string;
  retryAtEnd?: boolean;
  onDone(r: ExerciseResult): void;
  onSkip?(): void;
}) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const [onset, setOnset] = useState<string | null>(null);
  const [rime, setRime] = useState<string | null>(null);
  const [tone, setTone] = useState<ToneId | null>(null);
  const [checked, setChecked] = useState(false);

  const ready = onset !== null && rime !== null && tone !== null;
  const matches =
    onset === (item.onset ?? '') &&
    rime === item.rime &&
    tone === item.tone;
  const correct = checked && matches;
  // Chỉ ghép những mảnh người học đã chọn; không lấy item.text làm gợi ý trước khi kiểm tra.
  const composed = composeSyllable(
    onset === null ? undefined : onset === '' ? '' : displayPiece('onset', onset),
    rime === null ? undefined : displayPiece('rime', rime),
    tone ?? undefined,
  );
  const toneOnly = !composed && tone !== null;
  const previewText = composed || (onset === '' ? '∅' : '—');
  const previewLabel = composed || (tone !== null ? toneName(tone, lang) : onset === '' ? t('assembleNoOnset') : '—');
  const selectedParts: ({ key: 'o' | 'r'; text: string } | { key: 't'; tone: ToneId })[] = [];
  if (onset !== null) selectedParts.push({ key: 'o', text: displayPiece('onset', onset) });
  if (rime !== null) selectedParts.push({ key: 'r', text: displayPiece('rime', rime) });
  if (tone !== null) selectedParts.push({ key: 't', tone });
  const solution = [
    item.onset ? findLetter(item.onset)?.glyph : t('assembleNoOnset'),
    displayPiece('rime', item.rime),
    toneName(item.tone, lang),
  ];
  const hint = checked
    ? spellingHint(item.key.slice('assemble:'.length), onset, item.onset, lang)
    : undefined;
  const extraParts = [
    !correct && hint ? hint : undefined,
    !correct && retryAtEnd ? t('retryAtEnd') : undefined,
  ].filter(Boolean);

  return (
    <View style={styles.assembleBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {t('assemblePrompt')}
      </Text>
      <View style={styles.audioRow}>
        <QuietButton
          testID="assemble-listen"
          label={t('playSample')}
          icon
          onPress={() => void playSample(item.text, { pack })}
        />
      </View>
      <View style={styles.assemblePreview}>
        {toneOnly ? (
          <View
            testID="assemble-preview"
            accessible
            accessibilityLiveRegion="polite"
            accessibilityLabel={`${t('assembleSelection')}: ${previewLabel}`}
          >
            <ToneGlyph
              tone={tone}
              width={48}
              height={58}
              color={theme.colors.badgeEarnedInk}
              testID="assemble-preview-tone"
            />
          </View>
        ) : (
          <Text
            testID="assemble-preview"
            accessibilityLiveRegion="polite"
            accessibilityLabel={`${t('assembleSelection')}: ${previewLabel}`}
            style={[styles.assemblePreviewText, !composed && styles.assembleEmpty]}
          >
            {previewText}
          </Text>
        )}
        {selectedParts.length > 0 ? (
          <View
            style={styles.assembleFormula}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
          >
            {selectedParts.map((part, index) => (
              <View key={part.key} style={styles.assembleFormulaPart}>
                {index > 0 && <Text style={styles.assembleFormulaText}>+</Text>}
                {part.key === 't' ? (
                  <View style={styles.assembleFormulaTone}>
                    <ToneGlyph
                      tone={part.tone}
                      width={19}
                      // Giữ khung chữ 19sp cũ: Android có font padding, iOS dùng hhea.
                      height={Platform?.OS === 'android' ? 29 : 24}
                      color={theme.colors.badgeEarnedInk}
                      testID="assemble-formula-tone"
                    />
                  </View>
                ) : (
                  <Text style={styles.assembleFormulaText}>{part.text}</Text>
                )}
              </View>
            ))}
          </View>
        ) : null}
      </View>
      <View testID="assemble-grid" style={styles.assembleGrid}>
        <AssemblePieceGroup
          category="onset"
          label={t('assembleOnset')}
          pieces={item.onsets.map(id => ({
            id,
            text: displayPiece('onset', id),
            label: id ? undefined : t('assembleNoOnset'),
          }))}
          selected={onset}
          checked={checked}
          onSelect={setOnset}
        />
        <AssemblePieceGroup
          category="rime"
          label={t('assembleRime')}
          pieces={item.rimes.map(id => ({ id, text: displayPiece('rime', id) }))}
          selected={rime}
          checked={checked}
          onSelect={setRime}
        />
        <AssemblePieceGroup<ToneId>
          category="tone"
          label={t('assembleTone')}
          pieces={item.tones.map(id => {
            const full = toneName(id, lang);
            return { id, text: shortToneName(full, lang), label: full, tone: id };
          })}
          selected={tone}
          checked={checked}
          onSelect={setTone}
        />
      </View>
      <View style={styles.assembleLegend}>
        <View style={styles.assembleLegendItem}>
          <View style={styles.assembleLegendDot} />
          <Text style={styles.assembleLegendText}>{t('assembleLegendLetter')}</Text>
        </View>
        <View style={styles.assembleLegendItem}>
          <View style={[styles.assembleLegendDot, styles.assembleLegendToneDot]} />
          <Text style={styles.assembleLegendText}>{t('assembleLegendTone')}</Text>
        </View>
      </View>

      {!checked ? (
        <View style={styles.assembleActions}>
          <PrimaryButton
            label={t('assembleCheck')}
            testID="assemble-check"
            disabled={!ready}
            onPress={() => {
              if (!ready) return;
              setChecked(true);
              answerFeedback(matches);
            }}
          />
          {onSkip ? (
            <QuietButton
              testID="assemble-skip"
              label={t('cantListen')}
              fullWidth
              muted
              wrapText
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : (
        <FeedbackBox
          correct={correct}
          title={
            correct
              ? t('right').trimEnd()
              : `${t('assembleWrong')}: ${item.text}`
          }
          body={
            correct
              ? item.text
              : `${item.text}${retryAtEnd !== undefined && solution.every(Boolean) ? `\n${solution.join(' + ')}` : ''}`
          }
          extra={extraParts.length ? extraParts.join('\n') : undefined}
          onNext={() =>
            onDone({
              key: item.key,
              correct,
              skipped: false,
              quality: correct ? 5 : 1,
              answer: item.text,
            })
          }
        />
      )}
    </View>
  );
}

export function BuildExerciseView({
  item,
  seed,
  retryAtEnd,
  onDone,
}: {
  item: Extract<ExerciseItem, { kind: 'build' }>;
  seed: number;
  retryAtEnd?: boolean;
  onDone(r: ExerciseResult): void;
}) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const [orderIndices] = useState<number[]>(() => {
    const r = rng(seed);
    const arr = item.sentence.tokens.map((_, i) => i);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  });
  const [picked, setPicked] = useState<number[]>([]);
  const [checked, setChecked] = useState(false);

  const expected = sentenceText(item.sentence);
  const judge = () => checkSentenceOrder(
    item.sentence as unknown as SentenceItem,
    picked.map(i => item.sentence.tokens[i].text),
    lang,
  );
  const verdict = checked ? judge() : undefined;
  const correct = Boolean(verdict?.valid);

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>

      <Text style={styles.groupLabel}>
        {t('yourSentence')} ({t('phraseCount', { n: picked.length, m: item.sentence.tokens.length })})
      </Text>
      <View style={styles.phraseTray}>
        {picked.length === 0 ? (
          <Text style={styles.caption}>
            {t('tapWords')}
          </Text>
        ) : (
          picked.map(tokIdx => (
            <Pressable
              key={`p-${tokIdx}`}
              disabled={checked}
              onPress={() => setPicked(prev => prev.filter(i => i !== tokIdx))}
              style={styles.wordTile}
            >
              <Text style={styles.wordTileText}>
                {item.sentence.tokens[tokIdx].text}
              </Text>
            </Pressable>
          ))
        )}
      </View>

      <View style={styles.chipRow}>
        {orderIndices.map(tokIdx => {
          const used = picked.includes(tokIdx);
          return (
            <Pressable
              key={`b-${tokIdx}`}
              disabled={checked || used}
              onPress={() => setPicked(prev => [...prev, tokIdx])}
              style={[styles.wordTile, used && styles.wordTileUsed]}
            >
              <Text style={styles.wordTileText}>
                {item.sentence.tokens[tokIdx].text}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {!checked ? (
        <View style={styles.twoRow}>
          <QuietButton
            label={t('undo')}
            disabled={picked.length === 0}
            onPress={() => setPicked(prev => prev.slice(0, -1))}
          />
          <View style={styles.flex1}>
            <PrimaryButton
              label={t('check')}
              disabled={picked.length < item.sentence.tokens.length}
              onPress={() => {
                setChecked(true);
                answerFeedback(judge().valid);
              }}
            />
          </View>
        </View>
      ) : (
        <FeedbackBox
          correct={correct}
          title={
            correct
              ? t('correct', { sentence: expected })
              : t('correctOrder', { sentence: expected })
          }
          body={verdict?.errors.join('\n') || undefined}
          extra={
            !correct && retryAtEnd
              ? t('retryAtEnd')
              : undefined
          }
          explain={{
            kind: 'build',
            question: item.prompt,
            answer: expected,
            userAnswer: picked.map(i => item.sentence.tokens[i].text).join(' '),
          }}
          onNext={() =>
            onDone({
              key: item.key,
              selected: [...picked],
              correct,
              skipped: false,
              quality: correct ? 4 : 1,
              answer: expected,
            })
          }
        />
      )}
    </View>
  );
}

const MAX_TONE_MS = 2500;

type SpeakOwner = { userId: string; kind: 'account' | 'guest' };
type SpeakAttempt = {
  epoch: number;
  owner: SpeakOwner;
  voice: VoiceAccess;
  handled: boolean;
  advanced: boolean;
  fallbackTimeout: boolean;
  abort?: AbortController;
};

type SpeakExerciseProps = {
  item: Extract<ExerciseItem, { kind: 'speak' }>;
  pack?: string;
  onDone(result: ExerciseResult): void;
  onSkip(why?: 'unavailable'): void;
  retryAtEnd?: boolean;
  /** Lượt XP xác thực và số câu, chỉ có khi đã đồng ý ghi âm. */
  xpSpeak?: () => { run: string; slot: number } | undefined;
};

/** A question revision is a new microphone/assessment lifetime even if
 * the parent retains the same position/key. Never submit old audio for it. */
export function SpeakExerciseView(props: SpeakExerciseProps) {
  const { item, pack } = props;
  return <SpeakQuestion key={JSON.stringify([item.key, item.text, pack ?? null])} {...props} />;
}

function SpeakQuestion({ item, pack, retryAtEnd, onDone, onSkip, xpSpeak }: SpeakExerciseProps) {
  const t = exerciseMessages.useT();
  const { voiceConsent } = useDeviceSettings();
  const recorder = usePcmRecorder({discardAfterUse:true,speechEndpoint:true,requireIOSPermissionProof:true,
    beforeNativeStart:async()=>{const a=attempt.current;return Boolean(a&&await proveVoice(a));}});

  const [result, setResult] = useState<ExerciseResult>();
  const [detail, setDetail] = useState<AssessResponse>();
  const [askConsent, setAskConsent] = useState(false);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [starting, setStarting] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const consent = useRef(false);
  const promptOpen = useRef(false);
  const promptOwner = useRef<SpeakOwner|null>(null);
  const pendingStart = useRef(false);
  const authorizing = useRef(false);
  const sendingRef = useRef(false);
  const recorderState = useRef(recorder.state);
  recorderState.current = recorder.state;
  const mounted = useRef(true);
  const epoch = useRef(0);
  const attempt = useRef<SpeakAttempt | null>(null);
  const activeResult = useRef<ExerciseResult | undefined>(undefined);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const recording = recorder.state === 'recording';
  // Event handlers from a previous render must not operate a later recording.
  const renderEpoch = epoch.current;
  const controlsBusy = () => !mounted.current || epoch.current !== renderEpoch ||
    authorizing.current || pendingStart.current || sendingRef.current || recorderState.current === 'recording' ||
    Boolean(attempt.current && !attempt.current.handled && recorderState.current !== 'error');
  const play = (slow = false) => {
    if (controlsBusy() || promptOpen.current || activeResult.current?.correct) return;
    void playSample(item.text, slow ? { pack, slow: true } : { pack });
  };
  const noSpeech = t('err.no-voice');
  const current = (a: SpeakAttempt) => mounted.current && attempt.current === a && epoch.current === a.epoch && voiceCurrent(a.voice);
  const owns = async (a: SpeakAttempt) => {
    if (!current(a)) return false;
    const owner = await session.info();
    return current(a) && owner?.userId === a.owner.userId && owner.kind === a.owner.kind;
  };

  const proveVoice=async(a:SpeakAttempt,signal?:AbortSignal)=>{
    try {
      if(await owns(a)&&current(a)&&!signal?.aborted&&await confirmVoice(a.voice,signal)&&current(a)&&!signal?.aborted)return true;
    } catch { /* No current authoritative acknowledgement. */ }
    if(current(a))rejectVoice(a.voice);
    return false;
  };

  // Layout cleanup fences a stale question before the replacement can paint.
  useLayoutEffect(() => {
    mounted.current = true;
    const invalidate = () => {
      epoch.current++;
      attempt.current?.abort?.abort();
      attempt.current = null;
      activeResult.current = undefined;
      consent.current = false;
      promptOpen.current = false;
      promptOwner.current = null;
      pendingStart.current = false;
      authorizing.current = false;
      sendingRef.current = false;
      if (mounted.current) {
        setResult(undefined); setDetail(undefined); setAskConsent(false);
        setSending(false); setStarting(false); setUnavailable(false); setMessage('');
      }
      void recorder.cancel();
    };
    const off = session.onUserChange(invalidate);
    const before = session.onBeforeEnd(async () => { invalidate(); });
    const locked = onAccountLocked(invalidate);
    const offConsent = subscribeDeviceSettingsChanges(() => {
      if (consent.current && !getDeviceSettings().voiceConsent) invalidate();
    });
    const offVoice=onVoiceInvalidated(()=>{
      if(attempt.current||pendingStart.current||authorizing.current){
        invalidate();if(mounted.current)setMessage(t('speak.err.failed'));
      }
    });
    return () => {
      mounted.current = false;
      invalidate();
      off(); before(); locked(); offConsent(); offVoice();
    };
  }, [recorder.cancel]);

  useEffect(() => {
    // A native binary without the opt-in bridge retains manual Stop and the
    // existing 8s bound. Never claim it has local endpoint recognition.
    if (!recording || recorder.endpointSupported) return;
    const a = attempt.current;
    const timer = setTimeout(() => {
      if (!a || !current(a)) return;
      a.fallbackTimeout = true;
      void recorder.stop();
    }, 8000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording, recorder.endpointSupported, recorder.stop]);

  const advanceOnce = async (a: SpeakAttempt, verdict: ExerciseResult) => {
    if (!current(a) || activeResult.current !== verdict || a.advanced) return;
    a.advanced = true;
    try {
      // An owner-change listener can run in the microtask between owns()
      // resolving and this continuation. Check the live question again here.
      if (await proveVoice(a) && current(a) && activeResult.current === verdict) onDoneRef.current(verdict);
    } catch {
      // No current owner proof, no result can be applied to a different session.
    }
  };

  useEffect(() => {
    // Only a genuine nonmock PASS auto-advances, after brief visible feedback.
    if (!result?.correct) return;
    const a = attempt.current;
    if (!a || !current(a)) return;
    const timer = setTimeout(() => void advanceOnce(a, result), 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);

  useEffect(() => {
    const clip = recorder.result;
    const a = attempt.current;
    if (!clip || !a || !current(a) || a.handled || !consent.current) return;
    a.handled = true;
    pendingStart.current = false;
    setStarting(false);
    // Silence/constant noise has no grade and consumes no STT request. The
    // acoustic endpoint does not decide what language/words were spoken.
    if (clip.endpointReason === 'no-speech' || (a.fallbackTimeout && clip.rms < 0.004)) {
      setMessage(noSpeech);
      void recorder.cancel();
      return;
    }
    if (clip.durationMs < 500) {
      setMessage(t('err.too-short'));
      void recorder.cancel();
      return;
    }
    const abort = new AbortController();
    a.abort = abort;
    const live = () => current(a) && !abort.signal.aborted;
    sendingRef.current = true;
    setSending(true);
    const assess = async () => {
      if (!(await owns(a)) || !live()) return;
      // This exercise is server-scored, not local/offline-only pronunciation.
      // Reconfirm the same current owner's v4 before the audio leaves the device.
      if(!(await proveVoice(a,abort.signal))||!live())return;
      const body = new FormData();
      body.append('audio', { uri: `file://${clip.path}`, name: 'sentence.wav', type: 'audio/wav' });
      body.append('expectedText', item.text);
      body.append('voiceConsent', '4');
      const xp = xpSpeak?.();
      if (xp) {
        body.append('run', xp.run);
        body.append('slot', String(xp.slot));
      }
      // At most one batch assess per capture, same proven owner even on 401.
      const data = await request('/v1/speech/assess', {
        body, schema: AssessResponseSchema, signal: abort.signal,
        getToken: async rejected => {
          if (!live()||!await proveVoice(a,abort.signal)||!live()) throw new GatewayRequestError('invalid-request','Voice consent required',403,'voice_consent_required');
          const token=await voiceToken(a.voice,abort.signal,rejected);
          if (!live()||(rejected&&!await proveVoice(a,abort.signal))||!live()) throw new GatewayRequestError('invalid-request','Voice consent required',403,'voice_consent_required');
          return token;
        },
      });
      if (!live() || !(await proveVoice(a,abort.signal)) || !live()) return;
      if (data.mock) {
        setUnavailable(true);
        setMessage(t('speakMock'));
        return;
      }
      if (!data.transcript.trim()) {
        setMessage(noSpeech);
        return;
      }
      const score = Math.round(data.score);
      const verdict: ExerciseResult = {
        key: item.key, correct: score >= SPEAK_PASS, skipped: false,
        quality: score >= 90 ? 5 : score >= 80 ? 4 : score >= SPEAK_PASS ? 3 : 1,
        answer: item.text, score,
      };
      activeResult.current = verdict;
      setDetail(data);
      setResult(verdict);
      answerFeedback(verdict.correct);
    };
    void assess().catch((error: unknown) => {
      if (!live()) return;
      if (error instanceof GatewayRequestError && error.code === 'voice_consent_required') {
        rejectVoice(a.voice);
      } else if (error instanceof GatewayRequestError && error.code === 'stt_disabled') {
        setMessage(serviceMessages.t('aiPaused'));
      } else if (error instanceof GatewayRequestError && error.kind === 'quota') {
        setMessage(t('speak.err.quota'));
      } else {
        setMessage(t('speak.err.network'));
      }
    }).finally(() => {
      if (!current(a)) return;
      sendingRef.current = false;
      setSending(false);
      // No need to retain a sentence WAV after one assessment (or failure).
      void recorder.cancel();
    });
    return () => abort.abort();
    // Do not restart the same upload on locale/rerender changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorder.result]);

  const start = async (expectedEpoch: number, expectedOwner?: SpeakOwner) => {
    if (!mounted.current || epoch.current !== expectedEpoch || pendingStart.current || !getDeviceSettings().voiceConsent) return;
    pendingStart.current = true;
    const nextEpoch = ++epoch.current;
    attempt.current?.abort?.abort();
    attempt.current = null;
    activeResult.current = undefined;
    setResult(undefined); setDetail(undefined); setMessage(''); setUnavailable(false); setStarting(true);
    stopSample();
    try {
      // Confirm the actual current account/guest *before* starting the mic.
      // Never create or bind a new owner from a previously captured clip.
      const user = await session.info();
      if (!mounted.current || epoch.current !== nextEpoch) return;
      if (!user || !getDeviceSettings().voiceConsent || (expectedOwner &&
          (user.userId !== expectedOwner.userId || user.kind !== expectedOwner.kind))) {
        setMessage(t('speak.err.failed'));
        return;
      }
      // A true device flag alone could belong to the previous learner during handover.
      // Only a current owner-bound, authoritative v4 ACK permits this remote-scored mic.
      const access=await beginVoiceAccess();
      const still=()=>mounted.current&&epoch.current===nextEpoch;
      if(!still())return;
      if(!access||!voiceOwnerMatches(access.owner,user)||!voiceCurrent(access)){
        setMessage(t('speak.err.failed'));return;
      }
      if(expectedOwner&&!(await flushVoiceGrant(access))){if(still())setMessage(t('speak.err.failed'));return;}
      if(!still()||!(await confirmVoice(access))||!still()||!voiceCurrent(access)){
        if(still())setMessage(t('speak.err.failed'));return;
      }
      const a: SpeakAttempt = {
        epoch: nextEpoch, owner: { userId: user.userId, kind: user.kind },voice:access,
        handled: false, advanced: false, fallbackTimeout: false,
      };
      attempt.current = a;
      consent.current = true;
      await recorder.start();
    } catch {
      if (mounted.current && epoch.current === nextEpoch) setMessage(t('speak.err.network'));
    } finally {
      if (mounted.current && epoch.current === nextEpoch) {
        pendingStart.current = false;
        setStarting(false);
      }
    }
  };

  const toggle = () => {
    if (!mounted.current || epoch.current !== renderEpoch) return;
    if (recording) {
      // This is Stop from the same capture, never a queued Start for a new one.
      if (recorderState.current === 'recording') void recorder.stop();
      return;
    }
    if (controlsBusy() || activeResult.current?.correct || promptOpen.current) return;
    if (voiceConsent && getDeviceSettings().voiceConsent) {
      void start(epoch.current);
      return;
    }
    const started=epoch.current;
    authorizing.current=true;setStarting(true);
    void (async()=>{
      try{
        const owner=await session.info();
        if(!mounted.current||epoch.current!==started)return;
        if(!owner){setMessage(t('speak.err.failed'));return;}
        promptOwner.current={userId:owner.userId,kind:owner.kind};promptOpen.current=true;setAskConsent(true);
      }catch{if(mounted.current&&epoch.current===started)setMessage(t('speak.err.failed'));}
      finally{if(mounted.current&&epoch.current===started){authorizing.current=false;setStarting(false);}}
    })();
  };
  const closeConsent = () => {
    promptOpen.current = false;
    promptOwner.current = null;
    setAskConsent(false);
  };
  const agree = () => {
    // Bấm trễ sau khi đổi tài khoản thì câu hỏi này không còn hiệu lực.
    const bound=promptOwner.current;
    if (!mounted.current || epoch.current !== renderEpoch || !promptOpen.current || !bound) return;
    closeConsent();
    const started = epoch.current;
    authorizing.current = true;
    setStarting(true);
    const stillCurrent = () => mounted.current && epoch.current === started;
    void (async () => {
      try {
        const owner = await session.info();
        if (!stillCurrent()) return;
        if (!voiceOwnerMatches(owner,bound)) throw Error('consent_owner_unconfirmed');
        await updateDeviceSettings({voiceConsent:true},stillCurrent);
        if (!stillCurrent()) return;
        if (!getDeviceSettings().voiceConsent) throw Error('consent_storage_unverified');
        authorizing.current = false;
        await start(started,bound);
      } catch {
        if (stillCurrent()) setMessage(t('speak.err.failed'));
      } finally {
        if (stillCurrent()) { authorizing.current=false;setStarting(false); }
      }
    })();
  };
  const locked = recording || starting || sending;
  const errorText = recorder.error ?? message;

  return (
    <View style={styles.exBody}>
      <Text style={styles.question} accessibilityRole="header">{item.prompt}</Text>
      <View>
        <Text style={styles.toneWord}>{item.text}</Text>
        <Text style={styles.caption}>{item.translation}</Text>
      </View>
      <View style={styles.wrapRow}>
        <QuietButton label={t('playSample')} icon onPress={() => play()} disabled={locked || result?.correct} />
        <SlowButton onPress={() => play(true)} disabled={locked || result?.correct} />
      </View>
      {askConsent ? (
        <View style={styles.feedback} testID="lesson-speak-consent">
          <Text accessibilityRole="header" style={styles.feedbackTitle}>{t('consentTitle')}</Text>
          <Text style={styles.feedbackText}>{t('consentBody')}</Text>
          <View style={styles.consentRow}>
            <QuietButton testID="lesson-speak-consent-no" label={t('consentNo')} onPress={closeConsent} />
            <View style={styles.consentAgree}>
              <PrimaryButton testID="lesson-speak-consent-yes" label={t('consentAgree')} onPress={agree} />
            </View>
          </View>
        </View>
      ) : null}
      {!result && !askConsent ? (
        <MicBox
          testID="lesson-speak-record"
          statusID="lesson-speak-status"
          label={t(recording ? 'speakStop' : 'speakRecord')}
          recording={recording}
          disabled={sending || starting}
          status={sending ? t('speak.sending') : starting ? t('status.starting')
            : recording ? t('speak.recording', { s: 8 }) : t('speak.idle')}
          onPress={toggle}
        />
      ) : null}
      {!result && !locked && errorText ? <MicError testID="lesson-speak-error">{errorText}</MicError> : null}
      {result ? (
        <FeedbackBox correct={result.correct}
          title={t(result.correct ? ((result.score ?? 0) >= 90 ? 'verdict.good' : 'verdict.ok') : 'verdict.bad')}
          body={t('speakScore', { score: result.score ?? 0 })}
          extra={!result.correct && retryAtEnd ? t('retryAtEnd') : undefined}
          onNext={() => { const a = attempt.current; if (a) void advanceOnce(a, result); }}>
          {detail ? <SpeakResult result={detail} /> : null}
        </FeedbackBox>
      ) : (
        <QuietButton label={unavailable ? t('next') : t('cantSpeak')} fullWidth muted
          disabled={locked} onPress={() => {
            if (!controlsBusy()) onSkip(unavailable ? 'unavailable' : undefined);
          }} />
      )}
    </View>
  );
}

export function StoryExerciseView({
  item,
  pack,
  retryAtEnd,
  onDone,
  onSkip,
}: {
  item: Extract<ExerciseItem, { kind: 'story' }>;
  pack?: string;
  retryAtEnd?: boolean;
  onDone(result: ExerciseResult): void;
  onSkip?(): void;
}) {
  const t = exerciseMessages.useT();
  const lang = useUiLanguage();
  const en = lang === 'en';
  const [index, setIndex] = useState(-1);
  const [translations, setTranslations] = useState(false);
  const [showStory, setShowStory] = useState(false);
  const [answers, setAnswers] = useState<string[]>([]);
  const firstAnswers = useRef<string[]>([]);

  useEffect(() => () => stopSample(), []);

  const q = item.questions[index];
  const chosen = answers[index];
  const total = item.questions.length;
  const last = index === total - 1;
  const right = item.questions.filter(
    (question, i) => answers[i] !== undefined && question.answer === answers[i],
  ).length;
  const grade = gradeStory(right, total);

  const next = () => {
    if (!last) {
      setIndex(index + 1);
      return;
    }
    const missed = item.questions.find((question, i) => question.answer !== answers[i]);
    onDone({
      key: item.key,
      correct: right === total,
      skipped: false,
      selectedStory: [...firstAnswers.current],
      storyScore: { correct: right, total, passed: grade.correct },
      quality: grade.quality,
      answer: missed ? missed.answer : item.title,
      front: missed ? `${item.title} — ${missed.question}` : undefined,
    });
  };

  const choose = (option: string) => {
    firstAnswers.current[index] ??= option;
    answerFeedback(option === q.answer);
    setAnswers(previous => (previous.length === index ? [...previous, option] : previous));
  };

  const multiSpeaker = new Set(item.lines.map(l => l.speaker)).size > 1;
  const lines = item.lines.map((line, i) => (
    <View key={i} style={styles.displayBox}>
      {multiSpeaker ? <Text style={styles.caption}>{line.speaker}</Text> : null}
      <Text style={styles.hintText}>{line.text}</Text>
      {translations ? <Text style={styles.caption}>{line.en}</Text> : null}
      <QuietButton
        label={t('storyLine', { i: i + 1 })}
        icon
        onPress={() => void playSample(line.text, { pack })}
      />
    </View>
  ));

  if (!q) {
    return (
      <View style={styles.exBody}>
        <Text style={styles.question} accessibilityRole="header">
          {item.title}
        </Text>
        {en && item.titleEn ? <Text style={styles.hintText}>{item.titleEn}</Text> : null}
        <View style={styles.wrapRow}>
          <QuietButton
            label={t('storyPlayAll')}
            icon
            onPress={() => void playSample(item.lines.map(l => l.text), { pack })}
          />
          <QuietButton
            label={t(translations ? 'storyHideEn' : 'storyShowEn')}
            onPress={() => setTranslations(value => !value)}
          />
          {onSkip ? <QuietButton label={t('cantListen')} onPress={onSkip} muted /> : null}
        </View>
        {lines}
        <PrimaryButton
          label={t('storyStart')}
          onPress={() => {
            stopSample();
            setIndex(0);
          }}
        />
      </View>
    );
  }

  const correct = chosen === q.answer;
  const extraParts = [
    last ? t('storyScore', { r: right, n: total }) : undefined,
    last && retryAtEnd && !grade.correct ? t('retryAtEnd') : undefined,
  ].filter(Boolean);

  return (
    <View style={styles.exBody}>
      <Text style={styles.caption}>{t('storyQ', { i: index + 1, n: total })}</Text>
      <View style={styles.displayBox}>
        <Text style={styles.displayText} accessibilityRole="header">
          {q.question}
        </Text>
      </View>
      {en && q.questionEn ? <Text style={styles.hintText}>{q.questionEn}</Text> : null}
      <QuietButton
        label={t('storyReread')}
        onPress={() => setShowStory(value => !value)}
      />
      {showStory ? lines : null}
      <View style={styles.choices} accessibilityLabel={t('choices')}>
        {q.options.map((option, idx) => {
          const isPicked = chosen === option;
          const isRight = chosen !== undefined && option === q.answer;
          const isWrong = chosen !== undefined && isPicked && option !== q.answer;
          return (
            <Pressable
              key={option}
              testID={`story-choice-${idx}`}
              accessibilityRole="button"
              accessibilityState={{
                disabled: chosen !== undefined,
                selected: isPicked,
              }}
              disabled={chosen !== undefined}
              onPress={() => choose(option)}
              style={[
                styles.choice,
                isRight && styles.choiceRight,
                isWrong && styles.choiceWrong,
              ]}
            >
              <Text
                style={[
                  styles.choiceLabel,
                  isRight && styles.choiceLabelBold,
                  isWrong && styles.choiceLabelWrong,
                ]}
              >
                {option}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {chosen !== undefined ? (
        <FeedbackBox
          correct={correct}
          title={
            correct
              ? t('right').trimEnd()
              : t('wrong', { answer: q.answer }).trimEnd()
          }
          body={extraParts.length ? extraParts.join('\n') : undefined}
          onNext={next}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  lessonImage: { width: '100%', height: 165 },
  exBody: {
    gap: 12,
  },
  // Thẻ dạy chữ/tiếng (khớp _ref/01-bai-hoc-u0al1.png)
  teachScene: {
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderLeftWidth: 3,
    borderLeftColor: theme.colors.bookRim,
    borderRadius: theme.radius.md,
    paddingHorizontal: 14,
    paddingVertical: 14,
    minHeight: 82,
    justifyContent: 'center',
  },
  teachCopy: {
    paddingHorizontal: 8,
    gap: 4,
  },
  teachGlyph: {
    fontFamily: theme.fonts.display,
    fontSize: 60,
    lineHeight: 68,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  teachSyllable: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  teachMeaning: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 18,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  teachTone: { gap: 8 },
  teachNote: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  audioRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  wrapRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  // Câu hỏi & ô hiển thị
  question: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.35,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  displayBox: {
    backgroundColor: theme.colors.sunken,
    borderRadius: 12,
    padding: 12,
  },
  displayText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 20,
    lineHeight: 28,
    color: theme.colors.ink,
  },
  hintText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.inkSoft,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  // Lựa chọn trắc nghiệm
  choices: {
    gap: 10,
    marginTop: 4,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 49,
    paddingVertical: 8,
    paddingHorizontal: 13,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  choiceRight: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    borderLeftWidth: 2.5,
  },
  choiceWrong: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.dangerInk,
    borderLeftWidth: 2.5,
  },
  choiceBadge: {
    minWidth: 27,
    paddingVertical: 3,
    paddingHorizontal: 5,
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
    backgroundColor: theme.colors.surface,
  },
  choiceBadgeText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 11,
    lineHeight: 14,
    color: theme.colors.ink,
  },
  choiceLabel: {
    flex: 1,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.ink,
  },
  choiceLabelBold: {
    fontFamily: theme.fonts.bodyExtraBold,
  },
  choiceLabelWrong: {
    color: theme.colors.dangerInk,
    fontFamily: theme.fonts.bodyBold,
  },
  // Phản hồi đúng/sai
  feedback: {
    backgroundColor: theme.colors.surface2,
    borderRadius: 11,
    padding: 12,
    marginTop: 4,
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
  reactionMascot: {
    width: 57,
    height: 57,
    flexShrink: 0,
  },
  reactionBody: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  feedbackTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  feedbackText: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
  },
  feedbackExtra: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.ink,
    marginTop: 2,
  },
  feedbackWrongText: {
    color: theme.colors.dangerInk,
  },
  feedbackBtnWrap: {
    marginTop: 10,
  },
  // Luyện thanh
  toneHead: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  toneWord: {
    fontFamily: theme.fonts.display,
    fontSize: 32,
    lineHeight: 38,
    color: theme.colors.ink,
  },
  consentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  consentAgree: { flex: 1 },
  micBox: {
    alignItems: 'center',
    gap: 8,
    marginVertical: 6,
  },
  micEdge: {
    width: 64,
    height: 68,
    borderRadius: 32,
    backgroundColor: theme.colors.btnEdge,
    paddingBottom: 4,
  },
  micEdgeRecording: {
    backgroundColor: theme.colors.dangerInk,
  },
  micPressed: {
    transform: [{ translateY: 2 }],
  },
  micBtn: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  micBtnRecording: {
    backgroundColor: theme.colors.dangerInk,
  },
  micIcon: {
    fontSize: 24,
  },
  micState: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  // Chính tả: preview + lưới ba hàng theo mẫu web, giữ chiều cao co giãn khi tăng cỡ chữ.
  assembleBody: { gap: 8 },
  assemblePreview: {
    minHeight: 108,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: theme.colors.accentText,
    borderRadius: 15,
    backgroundColor: theme.colors.canvas,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  assemblePreviewText: {
    maxWidth: '100%',
    fontFamily: theme.fonts.display,
    fontSize: 48,
    lineHeight: 58,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
  },
  assembleEmpty: { color: theme.colors.inkMuted },
  assembleFormula: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  assembleFormulaPart: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  assembleFormulaText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.inkMuted,
  },
  assembleFormulaTone: {
    paddingHorizontal: 6,
    borderRadius: 6,
    backgroundColor: theme.colors.badgeEarnedBg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assembleGrid: {
    backgroundColor: theme.colors.sunken,
    borderRadius: 15,
    padding: 9,
    gap: 8,
  },
  assembleGroup: { gap: 8 },
  assembleRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 8,
  },
  assembleTile: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderWidth: 1,
    borderBottomWidth: 2,
    borderColor: theme.colors.line,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  assembleTileText: {
    fontFamily: theme.fonts.display,
    fontSize: 23,
    color: theme.colors.ink,
    textAlign: 'center',
    includeFontPadding: false,
    flexShrink: 1,
  },
  assembleToneTile: {
    minHeight: 62,
    paddingVertical: 4,
    backgroundColor: theme.colors.badgeEarnedBg,
    borderColor: theme.colors.gold,
  },
  assembleTileActive: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    borderBottomWidth: 3,
  },
  assembleToneLabel: {
    fontFamily: theme.fonts.bodyBold,
    color: theme.colors.badgeEarnedInk,
    fontSize: 12,
    lineHeight: 17,
    textAlign: 'center',
    flexShrink: 1,
  },
  assembleToneTextActive: { color: theme.colors.accentText },
  assembleLegend: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
  assembleLegendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  assembleLegendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
  },
  assembleLegendToneDot: {
    backgroundColor: theme.colors.badgeEarnedBg,
    borderColor: theme.colors.gold,
  },
  assembleLegendText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.inkMuted,
  },
  // Nằm trong ScrollView bài học có bottomInset, không đặt absolute/fixed che vùng an toàn.
  assembleActions: { gap: 8, marginTop: 3 },
  // Chip ghép tiếng & ghép câu
  groupLabel: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  phraseTray: {
    minHeight: 92,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.accentText,
    borderRadius: 10,
    backgroundColor: theme.colors.canvas,
    padding: 8,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  wordTile: {
    minHeight: 44,
    minWidth: 44,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderBottomWidth: 2,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wordTileUsed: {
    opacity: 0.4,
  },
  wordTileText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.ink,
  },
  twoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex1: {
    flex: 1,
  },
  // Nút chung (.cta / .quiet)
  slowBtn: {
    minWidth: 48,
    alignItems: 'center',
    paddingHorizontal: 12,
  },
  slowText: {
    fontSize: 18,
    lineHeight: 24,
  },
  ctaOuter: {
    width: '100%',
  },
  ctaEdge: {
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaEdgeDisabled: {
    // Đổi từ trong suốt sang màu làm Android vẽ nền vuông góc: giữ màu của nút tắt.
    backgroundColor: theme.colors.line,
    paddingBottom: 0,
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
  ctaInnerDisabled: {
    backgroundColor: theme.colors.line,
    borderColor: theme.colors.line,
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  ctaTextDisabled: {
    color: theme.colors.inkMuted,
  },
  quietBtn: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  quietBtnSoft: {
    backgroundColor: theme.colors.surface2,
  },
  quietBtnPressed: {
    opacity: 0.8,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  fullWidth: {
    width: '100%',
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  quietTextMuted: {
    color: theme.colors.inkMuted,
  },
  quietTextWrap: { flexShrink: 1, textAlign: 'center' },
});
