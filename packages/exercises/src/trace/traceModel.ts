import { findLetter } from '@vietlearning/content';
import strokesData from './strokes.json';

type Guide = { width: number; strokes: string[] };
const STROKES: Record<string, Guide> = strokesData;

export function resolveTraceGlyph(target: string): { label: string; data?: Guide } {
  const letter = /^l\d+$/.test(target) ? findLetter(target) : undefined;
  return { label: letter?.glyph ?? target, data: letter ? letter.traceGuide : STROKES[target] };
}
