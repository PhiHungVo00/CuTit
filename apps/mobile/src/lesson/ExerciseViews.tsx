/**
 * Các dạng bài tập trong phiên học — khớp giao diện web:
 * - `TeachCardView`: `packages/exercises/src/teach/TeachCard.tsx` (`_ref/01-bai-hoc-u0al1.png`)
 * - `ChoiceExerciseView`: `packages/exercises/src/choice/ChoiceExercise.tsx`
 * - `ToneExerciseView`: `packages/exercises/src/tone/ToneExercise.tsx`
 * - `BuildExerciseView` / `AssembleExerciseView`: dạng hỗ trợ cho các bài khác.
 */
import { useState } from 'react';
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { usePcmRecorder } from '../record/usePcmRecorder';
import { theme } from '../theme';
import {
  displayPiece,
  rng,
  toneName,
  type ExerciseItem,
  type ExerciseResult,
} from './buildExercise';
import { ContourChart } from './ContourChart';
import { getTone, sentenceText, type ToneId } from './contentData';
import { SpeakerIcon } from './LessonIcons';

const cutitPraise = require('../assets/cutit/cutit-khen.webp');
const cutitCoach = require('../assets/cutit/cutit-dong-vien.webp');

const AUDIO_NOTE = 'Âm thanh đọc mẫu chưa có trên bản React Native.';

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

function QuietButton({
  label,
  onPress,
  icon,
  soft = false,
  fullWidth = false,
  disabled = false,
  muted = false,
}: {
  label: string;
  onPress(): void;
  icon?: boolean;
  soft?: boolean;
  fullWidth?: boolean;
  disabled?: boolean;
  muted?: boolean;
}) {
  return (
    <Pressable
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
  nextLabel = 'Tiếp →',
  onNext,
}: {
  correct: boolean;
  title: string;
  body?: string;
  extra?: string;
  nextLabel?: string;
  onNext(): void;
}) {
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
            correct ? 'Bé Cu Tít đang khen bạn' : 'Bé Cu Tít đang động viên bạn'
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
      <View style={styles.feedbackBtnWrap}>
        <PrimaryButton
          testID="lesson-next"
          label={nextLabel}
          onPress={onNext}
        />
      </View>
    </View>
  );
}

export function TeachCardView({
  item,
  onDone,
}: {
  item: Extract<ExerciseItem, { kind: 'teach' }>;
  onDone(r: ExerciseResult): void;
}) {
  const [audioHint, setAudioHint] = useState(false);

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

      {item.note ? <Text style={styles.teachNote}>{item.note}</Text> : null}

      {item.sound ? (
        <View style={styles.audioRow}>
          <QuietButton
            label="Nghe"
            icon
            soft
            onPress={() => setAudioHint(true)}
          />
        </View>
      ) : null}

      {audioHint ? <Text style={styles.caption}>{AUDIO_NOTE}</Text> : null}

      <PrimaryButton
        testID="lesson-teach-continue"
        label="Tiếp tục"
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
  retryAtEnd,
  onDone,
  onSkip,
}: {
  item: Extract<ExerciseItem, { kind: 'choice' }>;
  retryAtEnd?: boolean;
  onDone(r: ExerciseResult): void;
  onSkip?(): void;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [audioHint, setAudioHint] = useState(false);
  const intro = item.variant === 'pickImage' || item.variant === 'listenPick';
  const listen = item.variant === 'listen' || intro;
  const correct = chosen === item.answer;

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>

      {item.display ? (
        <View style={styles.displayBox}>
          <Text style={styles.displayText}>{item.display}</Text>
        </View>
      ) : null}

      {item.hint ? <Text style={styles.hintText}>{item.hint}</Text> : null}

      {item.speak ? (
        <View style={styles.wrapRow}>
          <QuietButton
            label={intro ? 'Nghe' : 'Nghe lại'}
            icon
            soft
            onPress={() => setAudioHint(true)}
          />
          <QuietButton
            label="Nghe chậm"
            icon
            onPress={() => setAudioHint(true)}
          />
          {listen && onSkip && chosen === null ? (
            <QuietButton
              label="🔇 Không nghe được lúc này"
              muted
              onPress={onSkip}
            />
          ) : null}
        </View>
      ) : null}

      {audioHint ? <Text style={styles.caption}>{AUDIO_NOTE}</Text> : null}

      <View
        style={styles.choices}
        accessibilityLabel="Lựa chọn"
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
              onPress={() => setChosen(opt)}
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
              ? 'Đúng rồi!'
              : `Chưa đúng. Đáp án: “${item.answer}”.`
          }
          body={item.explanation}
          extra={
            !correct && retryAtEnd
              ? 'Bạn sẽ làm lại câu này ở cuối bài.'
              : undefined
          }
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
  onDone,
  onSkip,
}: {
  item: Extract<ExerciseItem, { kind: 'tone' }>;
  onDone(r: ExerciseResult): void;
  onSkip?(): void;
}) {
  const tone = getTone(item.tone);
  const recorder = usePcmRecorder();
  const [audioHint, setAudioHint] = useState(false);
  const recording = recorder.state === 'recording';

  const statusText =
    recorder.state === 'recording'
      ? 'Đang nghe… (bấm để dừng)'
      : recorder.state === 'done'
        ? 'Đã thu âm xong. Phân tích cao độ F0 tự động trên máy đang được chuyển sang bản React Native — bạn có thể bỏ qua câu này không tính sai.'
        : recorder.error
          ? recorder.error
          : 'Bấm để ghi âm, đọc to một lần';

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>

      <View style={styles.toneHead}>
        <Text style={styles.toneWord}>{item.word}</Text>
        <View style={styles.wrapRow}>
          <QuietButton
            label="Nghe mẫu"
            icon
            onPress={() => setAudioHint(true)}
          />
          <QuietButton
            label="Nghe chậm"
            icon
            onPress={() => setAudioHint(true)}
          />
        </View>
      </View>

      {audioHint ? <Text style={styles.caption}>{AUDIO_NOTE}</Text> : null}

      {tone ? (
        <>
          <Text style={styles.caption}>{tone.description}</Text>
          <ContourChart
            reference={tone.contour}
            learner={null}
            label={`Biểu đồ cao độ ${tone.name.toLowerCase()}`}
          />
        </>
      ) : null}

      <View style={styles.micBox}>
        <Pressable
          testID="lesson-tone-mic"
          accessibilityRole="button"
          accessibilityLabel={recording ? 'Dừng ghi âm' : 'Bắt đầu ghi âm'}
          accessibilityState={{ selected: recording }}
          onPress={() => {
            if (recording) {
              void recorder.stop();
            } else {
              void recorder.start();
            }
          }}
          style={({ pressed }) => [
            styles.micEdge,
            recording && styles.micEdgeRecording,
            pressed && styles.micPressed,
          ]}
        >
          <View
            style={[
              styles.micBtn,
              recording && styles.micBtnRecording,
            ]}
          >
            <Text style={styles.micIcon}>{recording ? '⏹️' : '🎙️'}</Text>
          </View>
        </Pressable>
        <Text style={styles.micState}>{statusText}</Text>
      </View>

      {onSkip ? (
        <QuietButton
          label="🤫 Không nói được lúc này"
          fullWidth
          muted
          disabled={recording}
          onPress={onSkip}
        />
      ) : (
        <PrimaryButton
          label="Tiếp tục"
          onPress={() =>
            onDone({
              key: item.key,
              correct: false,
              skipped: true,
              quality: 0,
              answer: item.word,
              tone: item.tone,
            })
          }
        />
      )}
    </View>
  );
}

export function AssembleExerciseView({
  item,
  retryAtEnd,
  onDone,
}: {
  item: Extract<ExerciseItem, { kind: 'assemble' }>;
  retryAtEnd?: boolean;
  onDone(r: ExerciseResult): void;
}) {
  const [onset, setOnset] = useState<string | null>(null);
  const [rime, setRime] = useState<string | null>(null);
  const [tone, setTone] = useState<ToneId | null>(null);
  const [checked, setChecked] = useState(false);

  const ready = onset !== null && rime !== null && tone !== null;
  const correct =
    checked &&
    onset === (item.onset ?? '') &&
    rime === item.rime &&
    tone === item.tone;

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>
      <View style={styles.displayBox}>
        <Text style={styles.displayText}>{item.text}</Text>
      </View>

      <Text style={styles.groupLabel}>Âm đầu</Text>
      <View style={styles.chipRow}>
        {item.onsets.map(id => (
          <Pressable
            key={`o-${id}`}
            disabled={checked}
            onPress={() => setOnset(id)}
            style={[
              styles.chipBtn,
              onset === id && styles.chipBtnActive,
            ]}
          >
            <Text style={styles.chipText}>
              {id ? displayPiece('onset', id) : 'Không có'}
            </Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.groupLabel}>Vần</Text>
      <View style={styles.chipRow}>
        {item.rimes.map(id => (
          <Pressable
            key={`r-${id}`}
            disabled={checked}
            onPress={() => setRime(id)}
            style={[
              styles.chipBtn,
              rime === id && styles.chipBtnActive,
            ]}
          >
            <Text style={styles.chipText}>{displayPiece('rime', id)}</Text>
          </Pressable>
        ))}
      </View>

      <Text style={styles.groupLabel}>Dấu thanh</Text>
      <View style={styles.chipRow}>
        {item.tones.map(id => (
          <Pressable
            key={`t-${id}`}
            disabled={checked}
            onPress={() => setTone(id)}
            style={[
              styles.chipBtn,
              tone === id && styles.chipBtnActive,
            ]}
          >
            <Text style={styles.chipText}>
              {toneName(id).replace(/^thanh /, '')}
            </Text>
          </Pressable>
        ))}
      </View>

      {!checked ? (
        <PrimaryButton
          label="Kiểm tra"
          disabled={!ready}
          onPress={() => setChecked(true)}
        />
      ) : (
        <FeedbackBox
          correct={correct}
          title={
            correct ? 'Đúng rồi!' : `Chưa đúng. Đáp án: ${item.text}`
          }
          body={`${displayPiece('onset', item.onset ?? '')} + ${displayPiece('rime', item.rime)} + ${toneName(item.tone).replace(/^thanh /, '')}`}
          extra={
            !correct && retryAtEnd
              ? 'Bạn sẽ làm lại câu này ở cuối bài.'
              : undefined
          }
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
  const correct =
    checked &&
    item.sentence.accepted.some(
      acc =>
        acc.length === picked.length &&
        acc.every((val, idx) => val === picked[idx]),
    );

  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>

      <Text style={styles.groupLabel}>
        Câu của bạn ({picked.length} / {item.sentence.tokens.length} từ)
      </Text>
      <View style={styles.phraseTray}>
        {picked.length === 0 ? (
          <Text style={styles.caption}>
            Chạm các từ bên dưới theo đúng thứ tự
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
            label="↶ Hoàn tác"
            disabled={picked.length === 0}
            onPress={() => setPicked(prev => prev.slice(0, -1))}
          />
          <View style={styles.flex1}>
            <PrimaryButton
              label="Kiểm tra"
              disabled={picked.length === 0}
              onPress={() => setChecked(true)}
            />
          </View>
        </View>
      ) : (
        <FeedbackBox
          correct={correct}
          title={
            correct
              ? `Chính xác! “${expected}”`
              : `Câu đúng: “${expected}”`
          }
          body={item.sentence.grammar}
          extra={
            !correct && retryAtEnd
              ? 'Bạn sẽ làm lại câu này ở cuối bài.'
              : undefined
          }
          onNext={() =>
            onDone({
              key: item.key,
              correct,
              skipped: false,
              quality: correct ? 5 : 1,
              answer: expected,
            })
          }
        />
      )}
    </View>
  );
}

export function UnsupportedExerciseView({
  item,
  onSkip,
}: {
  item: Extract<ExerciseItem, { kind: 'unsupported' }>;
  onSkip(): void;
}) {
  return (
    <View style={styles.exBody}>
      <Text accessibilityRole="header" style={styles.question}>
        {item.prompt}
      </Text>
      <View style={styles.displayBox}>
        <Text style={styles.displayText}>{item.text}</Text>
      </View>
      {item.hint ? <Text style={styles.hintText}>{item.hint}</Text> : null}
      <Text style={styles.caption}>
        Dạng bài này đang được chuyển sang bản React Native. Bỏ qua sẽ không tính sai.
      </Text>
      <QuietButton
        label={
          item.originalType === 'speak'
            ? '🤫 Không nói được lúc này'
            : '🔇 Không nghe được lúc này'
        }
        fullWidth
        muted
        onPress={onSkip}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
  chipBtn: {
    minWidth: 56,
    minHeight: 44,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipBtnActive: {
    backgroundColor: theme.colors.surface2,
    borderColor: theme.colors.accentText,
    borderBottomWidth: 3,
  },
  chipText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    color: theme.colors.ink,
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
  ctaOuter: {
    width: '100%',
  },
  ctaEdge: {
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaEdgeDisabled: {
    backgroundColor: 'transparent',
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
});
