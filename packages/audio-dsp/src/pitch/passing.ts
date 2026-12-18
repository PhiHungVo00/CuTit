export const SPEAK_PASS = 70;

/** Khen mức cao nhất chỉ khi thanh gần nhất đúng thanh cần đọc. */
export function toneVerdict(score: number, matchesTarget: boolean): 'good' | 'ok' | 'bad' {
  if (score >= 75 && matchesTarget) return 'good';
  if (score >= 55) return 'ok';
  return 'bad';
}
