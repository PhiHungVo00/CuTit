import { findLetter } from '@vietlearning/content';
import { resolveTraceTarget, type TraceGuideData } from './resolveTrace';

export function resolveTraceGlyph(target: string): { label: string; data?: TraceGuideData } {
  return resolveTraceTarget(target, findLetter);
}
