import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

interface ChoiceQuestion {
  key: string;
  prompt: string;
  display: string;
  options: readonly string[];
  answer: string;
  explanation: string;
}

/** Cùng hình dạng ExerciseResult với packages/exercises/src/choice/ChoiceExercise.tsx. */
interface ExerciseResult {
  key: string;
  selected: string;
  correct: boolean;
  skipped: boolean;
  quality: number;
  answer: string;
}

function gradeChoice(item: ChoiceQuestion, selected: string): ExerciseResult {
  const correct = selected === item.answer;
  return {
    key: item.key,
    selected,
    correct,
    skipped: false,
    quality: correct ? 5 : 1,
    answer: item.answer,
  };
}

const QUESTIONS: readonly ChoiceQuestion[] = [
  {
    key: 'remote-q1',
    prompt: 'Chọn cách chào lễ phép với người lớn tuổi',
    display: '___ chào bác ạ.',
    options: ['Cháu', 'Tớ', 'Mày', 'Cậu'],
    answer: 'Cháu',
    explanation:
      'Với người lớn tuổi ngang bậc cha mẹ, người Việt thường xưng “cháu” để tỏ ý lễ phép.',
  },
  {
    key: 'remote-q2',
    prompt: 'Khi muốn cảm ơn lịch sự, bạn nên nói gì?',
    display: 'Cảm ơn cô ___!',
    options: ['nhiều ạ', 'đi đâu', 'bao giờ', 'rồi hả'],
    answer: 'nhiều ạ',
    explanation:
      'Cụm “nhiều ạ” thể hiện sự biết ơn và lịch sự khi nói với người lớn hơn.',
  },
  {
    key: 'remote-q3',
    prompt: 'Bạn muốn hỏi đường ở Việt Nam, câu nào tự nhiên nhất?',
    display: '___, cho tôi hỏi đường ra chợ ạ.',
    options: ['Xin lỗi', 'Tạm biệt', 'Chúc ngủ ngon', 'Không có gì'],
    answer: 'Xin lỗi',
    explanation:
      'Mở đầu bằng “Xin lỗi” giúp thu hút sự chú ý một cách lịch sự trước khi nhờ giúp đỡ.',
  },
];

export default function Exercise() {
  const [index, setIndex] = useState(0);
  const [chosen, setChosen] = useState<string | null>(null);
  const [results, setResults] = useState<ExerciseResult[]>([]);

  const finished = index >= QUESTIONS.length;
  const current = finished ? null : QUESTIONS[index];
  const currentResult =
    current && chosen !== null ? gradeChoice(current, chosen) : null;
  const score = results.filter(r => r.correct).length;

  const handleSelect = (option: string) => {
    if (!current || chosen !== null) {
      return;
    }
    setChosen(option);
  };

  const handleNext = () => {
    if (!currentResult) {
      return;
    }
    setResults(prev => [...prev, currentResult]);
    setChosen(null);
    setIndex(prev => prev + 1);
  };

  const handleRestart = () => {
    setIndex(0);
    setChosen(null);
    setResults([]);
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      showsVerticalScrollIndicator={false}
    >
      <Text testID="remote-title" style={styles.title}>
        Bài tập nạp động
      </Text>

      {finished ? (
        <View testID="remote-result" style={styles.summaryCard}>
          <Text style={styles.scoreLabel}>Điểm cuối</Text>
          <Text style={styles.scoreValue}>
            {score}/{QUESTIONS.length}
          </Text>
          <Text style={styles.scoreMessage}>
            {score === QUESTIONS.length
              ? 'Xuất sắc! Bạn trả lời đúng cả 3 câu.'
              : score >= 2
              ? 'Khá tốt! Cùng ôn lại câu chưa đúng nhé.'
              : 'Thử lại một lần nữa để nhớ kỹ hơn nhé.'}
          </Text>

          <View style={styles.summaryList}>
            {QUESTIONS.map((item, i) => {
              const r = results[i];
              const ok = r?.correct ?? false;
              return (
                <View
                  key={item.key}
                  style={[styles.summaryRow, i > 0 && styles.summaryRowBorder]}
                >
                  <Text style={styles.summaryIndex}>Câu {i + 1}</Text>
                  <Text
                    style={[
                      styles.summaryBadge,
                      ok ? styles.summaryRight : styles.summaryWrong,
                    ]}
                  >
                    {ok ? 'Đúng' : `Sai (${item.answer})`}
                  </Text>
                </View>
              );
            })}
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Làm lại"
            onPress={handleRestart}
            style={({ pressed }) => [
              styles.primaryButton,
              pressed && styles.primaryButtonPressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>Làm lại</Text>
          </Pressable>
        </View>
      ) : current ? (
        <View style={styles.card}>
          <View style={styles.progressHeader}>
            <Text style={styles.progressText}>
              Câu {index + 1}/{QUESTIONS.length}
            </Text>
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  {
                    width: `${Math.round(
                      ((index + (chosen !== null ? 1 : 0)) / QUESTIONS.length) *
                        100,
                    )}%`,
                  },
                ]}
              />
            </View>
          </View>

          <Text style={styles.prompt}>{current.prompt}</Text>
          <Text style={styles.display}>{current.display}</Text>

          <View style={styles.options}>
            {current.options.map((option, idx) => {
              const isSelected = chosen === option;
              const isAnswer = option === current.answer;
              const showRight = chosen !== null && isAnswer;
              const showWrong = chosen !== null && isSelected && !isAnswer;

              return (
                <Pressable
                  key={option}
                  testID={`remote-option-${idx}`}
                  accessibilityRole="button"
                  accessibilityState={{
                    disabled: chosen !== null,
                    selected: isSelected,
                  }}
                  disabled={chosen !== null}
                  onPress={() => handleSelect(option)}
                  style={({ pressed }) => [
                    styles.option,
                    showRight && styles.optionRight,
                    showWrong && styles.optionWrong,
                    pressed && chosen === null && styles.optionPressed,
                  ]}
                >
                  <Text
                    style={[
                      styles.optionKey,
                      showRight && styles.optionKeyRight,
                      showWrong && styles.optionKeyWrong,
                    ]}
                  >
                    {String.fromCharCode(65 + idx)}
                  </Text>
                  <Text style={styles.optionText}>{option}</Text>
                </Pressable>
              );
            })}
          </View>

          {currentResult ? (
            <View
              testID="remote-result"
              style={[
                styles.feedback,
                currentResult.correct
                  ? styles.feedbackRight
                  : styles.feedbackWrong,
              ]}
            >
              <Text
                style={[
                  styles.feedbackHeading,
                  currentResult.correct
                    ? styles.feedbackHeadingRight
                    : styles.feedbackHeadingWrong,
                ]}
              >
                {currentResult.correct
                  ? 'Chính xác!'
                  : `Chưa đúng. Đáp án đúng là “${current.answer}”.`}
              </Text>
              <Text style={styles.feedbackText}>{current.explanation}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  index + 1 < QUESTIONS.length ? 'Câu tiếp' : 'Xem điểm'
                }
                onPress={handleNext}
                style={({ pressed }) => [
                  styles.primaryButton,
                  pressed && styles.primaryButtonPressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>
                  {index + 1 < QUESTIONS.length ? 'Câu tiếp' : 'Xem điểm'}
                </Text>
              </Pressable>
            </View>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: '#faf9f5',
  },
  content: {
    paddingVertical: 12,
    gap: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: '#1d3a2b',
  },
  card: {
    backgroundColor: '#fffefd',
    borderWidth: 1,
    borderColor: '#dde3d9',
    borderRadius: 20,
    padding: 16,
    gap: 16,
  },
  progressHeader: {
    gap: 8,
  },
  progressText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54645b',
  },
  progressTrack: {
    height: 8,
    backgroundColor: '#f3f1ea',
    borderRadius: 999,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    backgroundColor: '#286249',
    borderRadius: 999,
  },
  prompt: {
    fontSize: 15,
    fontWeight: '700',
    color: '#3f5046',
  },
  display: {
    backgroundColor: '#f3f1ea',
    borderRadius: 14,
    padding: 12,
    fontSize: 20,
    fontWeight: '800',
    color: '#29372f',
  },
  options: {
    gap: 8,
  },
  option: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fffefd',
    borderWidth: 1,
    borderColor: '#dde3d9',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  optionPressed: {
    backgroundColor: '#eef5eb',
  },
  optionRight: {
    backgroundColor: '#eef5eb',
    borderColor: '#286249',
    borderWidth: 2,
  },
  optionWrong: {
    backgroundColor: '#fbede6',
    borderColor: '#b83a28',
    borderWidth: 2,
  },
  optionKey: {
    width: 28,
    height: 28,
    borderRadius: 999,
    backgroundColor: '#f3f1ea',
    textAlign: 'center',
    lineHeight: 28,
    fontSize: 13,
    fontWeight: '800',
    color: '#3f5046',
  },
  optionKeyRight: {
    backgroundColor: '#286249',
    color: '#fffdf4',
  },
  optionKeyWrong: {
    backgroundColor: '#b83a28',
    color: '#fffdf4',
  },
  optionText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '700',
    color: '#29372f',
  },
  feedback: {
    borderRadius: 14,
    padding: 14,
    gap: 10,
  },
  feedbackRight: {
    backgroundColor: '#eef5eb',
  },
  feedbackWrong: {
    backgroundColor: '#fbede6',
  },
  feedbackHeading: {
    fontSize: 15,
    fontWeight: '800',
  },
  feedbackHeadingRight: {
    color: '#245e49',
  },
  feedbackHeadingWrong: {
    color: '#783d32',
  },
  feedbackText: {
    fontSize: 14,
    lineHeight: 20,
    color: '#3f5046',
  },
  summaryCard: {
    backgroundColor: '#fffefd',
    borderWidth: 1,
    borderColor: '#dde3d9',
    borderRadius: 20,
    padding: 20,
    gap: 16,
    alignItems: 'center',
  },
  scoreLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#54645b',
  },
  scoreValue: {
    fontSize: 40,
    fontWeight: '800',
    color: '#286249',
  },
  scoreMessage: {
    fontSize: 15,
    lineHeight: 22,
    color: '#3f5046',
    textAlign: 'center',
  },
  summaryList: {
    alignSelf: 'stretch',
    paddingVertical: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
  },
  summaryRowBorder: {
    borderTopWidth: 1,
    borderTopColor: '#dde3d9',
  },
  summaryIndex: {
    fontSize: 14,
    fontWeight: '700',
    color: '#29372f',
  },
  summaryBadge: {
    fontSize: 14,
    fontWeight: '700',
  },
  summaryRight: {
    color: '#245e49',
  },
  summaryWrong: {
    color: '#b83a28',
  },
  primaryButton: {
    alignSelf: 'stretch',
    minHeight: 48,
    backgroundColor: '#286249',
    borderRadius: 14,
    borderBottomWidth: 3,
    borderBottomColor: '#16432f',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  primaryButtonPressed: {
    borderBottomWidth: 1,
    transform: [{ translateY: 2 }],
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#fffdf4',
  },
});
