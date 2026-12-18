type Answer = string | number[] | { story: string[] } | null;
type Grade = (answer: NonNullable<Answer>) => boolean | undefined;
export type XpQuestion =
  | { kind: 'objective'; grade: Grade }
  | { kind: 'speak'; text: string }
  | { kind: 'tone'; tone: 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang' };

/** Một đáp án lần đầu mỗi câu; ô nói/thanh chỉ tính bằng chứng của Gateway. */
export function xpScore(kind: 'lesson' | 'test', questions: readonly XpQuestion[], answers: readonly Answer[], speech: Readonly<Record<string, boolean>>) {
  if (questions.length === 0 || answers.length !== questions.length) return null;
  let right = 0;
  let evidence = 0;
  let skipped = false;
  for (const [i, q] of questions.entries()) {
    const answer = answers[i]!;
    if (q.kind === 'objective') {
      if (answer === null) {
        skipped = true;
        continue;
      }
      const score = q.grade(answer);
      if (score === undefined) return null;
      evidence++;
      if (score) right++;
    } else {
      if (answer !== null) return null;
      if (Object.hasOwn(speech, i)) evidence++;
      if (speech[i] === true) right++;
    }
  }
  if (!evidence) return 0;
  const accuracy = right / questions.length;
  return kind === 'test' ? (!skipped && accuracy >= 0.8 ? 30 : 0) : 10 + Math.round(10 * accuracy) + (accuracy === 1 ? 5 : 0);
}
