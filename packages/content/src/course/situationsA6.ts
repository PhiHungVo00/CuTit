/**
 * Tính lại đáp án tình huống bằng luật A6 thật. Tách khỏi situations.ts để chunk bài học (chỉ cần bản chụp `a6`)
 * không kéo lớp HonorificInterpreter và 20 cặp vào; dùng cho test và công cụ soạn nội dung.
 */
import { getHonorificPairs, HonorificInterpreter, type HonorificPairItem } from '../honorifics/HonorificInterpreter.js';
import type { Situation, SituationAnswer } from './situations.js';

export function resolveSituation(
  s: Situation,
  pairs: readonly HonorificPairItem[] = getHonorificPairs(),
): SituationAnswer {
  const r = new HonorificInterpreter(pairs).interpret(s.context);
  const pair = pairs.find((p) => p.id === r.pairId);
  return { speaker: r.speaker, listener: r.listener, pairId: r.pairId, explanation: r.explanation, explanationEn: pair?.explanationEn ?? '' };
}
