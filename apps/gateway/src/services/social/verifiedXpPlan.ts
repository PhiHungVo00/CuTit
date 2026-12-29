type Answer = string | number[] | { story: string[] } | null;
export type Grade = (answer: NonNullable<Answer>) => boolean | number | undefined;
export type XpQuestion =
  | { kind: 'objective'; grade: Grade; weight?: number }
  | { kind: 'speak'; text: string }
  | { kind: 'tone'; tone: 'ngang' | 'huyen' | 'sac' | 'hoi' | 'nga' | 'nang' };

/** Một đáp án lần đầu mỗi câu; ô nói/thanh chỉ tính bằng chứng của Gateway. */
export function xpScore(kind: 'lesson' | 'test', questions: readonly XpQuestion[], answers: readonly Answer[], speech: Readonly<Record<string, boolean>>) {
  if (questions.length === 0 || answers.length !== questions.length) return null;
  let right = 0;
  let total = 0;
  let evidence = 0;
  let skipped = false;
  for (const [i, q] of questions.entries()) {
    total += q.kind === 'objective' ? q.weight ?? 1 : 1;
    const answer = answers[i]!;
    if (q.kind === 'objective') {
      if (answer === null) {
        skipped = true;
        continue;
      }
      const score = q.grade(answer);
      if (score === undefined) return null;
      evidence++;
      right += Number(score);
    } else {
      if (answer !== null) return null;
      if (Object.hasOwn(speech, i)) evidence++;
      if (speech[i] === true) right++;
    }
  }
  if (!evidence) return 0;
  const accuracy = right / total;
  return kind === 'test' ? (!skipped && accuracy >= 0.8 ? 30 : 0) : 10 + Math.round(10 * accuracy) + (accuracy === 1 ? 5 : 0);
}
