import strokesData from './strokes.json';

export type TraceGuideData = { width: number; strokes: string[] };
const STROKES: Record<string, TraceGuideData> = strokesData;

/** Giải mã nét tô dùng chung cho web và React Native: `l<số>` đọc từ kho (`findLetter`), còn lại lấy từ `strokes.json`. */
export function resolveTraceTarget(
  target: string,
  findLetter: (id: string) => { glyph: string; traceGuide?: TraceGuideData } | undefined,
): { label: string; data?: TraceGuideData } {
  const letter = /^l\d+$/.test(target) ? findLetter(target) : undefined;
  return { label: letter?.glyph ?? target, data: letter ? letter.traceGuide : Object.prototype.hasOwnProperty.call(STROKES, target) ? STROKES[target] : undefined };
}
