export interface Point {
  x: number;
  y: number;
}

export interface StrokeMetrics {
  d: string;
  length: number;
  start: Point;
  arrow: { x: number; y: number; angle: number } | null;
  points: Point[];
  cumLen: number[];
}

export type StrokeRejectReason = 'empty' | 'dot-far' | 'dot-drag' | 'start' | 'off-track' | 'coverage' | 'direction';

export interface StrokeCheckResult {
  ok: boolean;
  reason?: StrokeRejectReason;
}

export const MIN_BOX = 440;
export const DOT_LENGTH_MAX = 20;

const BEZIER_STEPS = 16;
const MIN_ON_TRACK_RATIO = 0.75;
const MIN_COVERAGE_RATIO = 0.75;
const MAX_START_SKIP_RATIO = 0.25;
const MAX_DIP_RATIO = 0.45;
const FORWARD_WINDOW_RATIO = 0.35;
const BACKWARD_WINDOW_RATIO = 0.12;
const MAX_SEG_SUBDIVISIONS = 200;

export function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function buildCumLen(points: Point[]): number[] {
  const cumLen = [0];
  for (let k = 1; k < points.length; k++) {
    cumLen.push(cumLen[k - 1]! + dist(points[k - 1]!, points[k]!));
  }
  return cumLen;
}

/** Đo chiều dài, điểm đầu và hướng mũi tên từ đường path tuyệt đối (chỉ M, L, C) — không phụ thuộc DOM. */
export function measureStroke(d: string): StrokeMetrics {
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: Point[] = [];
  let i = 0;
  let cmd = '';
  let cur: Point = { x: 0, y: 0 };

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (tok === 'M' || tok === 'L' || tok === 'C') {
      cmd = tok;
      i++;
      continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      const next: Point = { x: Number(tok), y: Number(tokens[i + 1]) };
      if (points.length === 0 || dist(cur, next) > 0) points.push(next);
      cur = next;
      i += 2;
      if (cmd === 'M') cmd = 'L';
    } else if (cmd === 'C') {
      const p0 = cur;
      const p1: Point = { x: Number(tok), y: Number(tokens[i + 1]) };
      const p2: Point = { x: Number(tokens[i + 2]), y: Number(tokens[i + 3]) };
      const p3: Point = { x: Number(tokens[i + 4]), y: Number(tokens[i + 5]) };
      for (let s = 1; s <= BEZIER_STEPS; s++) {
        const t = s / BEZIER_STEPS;
        const u = 1 - t;
        points.push({
          x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
          y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
        });
      }
      cur = p3;
      i += 6;
    } else {
      i++;
    }
  }

  const start = points[0] ?? { x: 0, y: 0 };
  const cumLen = buildCumLen(points);
  const length = cumLen[cumLen.length - 1]!;

  let arrow: StrokeMetrics['arrow'] = null;
  if (length >= 36 && points.length >= 2) {
    const target = Math.min(Math.max(length * 0.25, 46), 140, length * 0.65);
    let idx = 1;
    while (idx < cumLen.length - 1 && cumLen[idx]! < target) idx++;
    const a = points[idx - 1]!;
    const b = points[idx]!;
    const segLen = cumLen[idx]! - cumLen[idx - 1]!;
    const frac = segLen > 0 ? (target - cumLen[idx - 1]!) / segLen : 0;
    const x = a.x + (b.x - a.x) * frac;
    const y = a.y + (b.y - a.y) * frac;
    const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    arrow = { x, y, angle };
  }

  return { d, length, start, arrow, points, cumLen };
}

function dotCenter(points: Point[]): Point {
  const first = points[0] ?? { x: 0, y: 0 };
  const last = points[points.length - 1] ?? first;
  return { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
}

function densifyPolyline(points: Point[], maxStep: number): Point[] {
  const first = points[0];
  if (!first) return [];
  const out: Point[] = [first];
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!;
    const cur = points[i]!;
    const seg = dist(prev, cur);
    if (seg === 0) continue;
    const steps = Math.min(MAX_SEG_SUBDIVISIONS, Math.ceil(seg / maxStep));
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      out.push({
        x: prev.x + (cur.x - prev.x) * t,
        y: prev.y + (cur.y - prev.y) * t,
      });
    }
  }
  return out;
}

function closestInWindow(
  points: Point[],
  cumLen: number[],
  p: Point,
  windowStart: number,
  windowEnd: number
): { s: number; dist: number } {
  let bestDist = Infinity;
  let bestS = windowStart;

  for (let i = 1; i < points.length; i++) {
    const s0 = cumLen[i - 1]!;
    const s1 = cumLen[i]!;
    const segLen = s1 - s0;
    if (segLen <= 0 || s1 < windowStart || s0 > windowEnd) continue;

    const a = points[i - 1]!;
    const b = points[i]!;
    const tMin = Math.max(0, (windowStart - s0) / segLen);
    const tMax = Math.min(1, (windowEnd - s0) / segLen);

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lenSq = dx * dx + dy * dy;
    const rawT = lenSq > 0 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq : 0;
    const t = Math.max(tMin, Math.min(tMax, rawT));

    const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    if (d < bestDist) {
      bestDist = d;
      bestS = s0 + t * segLen;
    }
  }

  return { s: bestS, dist: bestDist };
}

function evaluateForward(
  points: Point[],
  cumLen: number[],
  length: number,
  samples: Point[],
  startTol: number,
  trackTol: number
): StrokeCheckResult {
  const start = points[0]!;
  const firstSample = samples[0]!;
  if (dist(firstSample, start) > startTol) {
    return { ok: false, reason: 'start' };
  }

  const backwardWindow = Math.max(trackTol * 0.5, length * BACKWARD_WINDOW_RATIO);
  const forwardWindow = Math.max(trackTol * 1.5, length * FORWARD_WINDOW_RATIO);

  let cursorS = 0;
  let onTrackCount = 0;
  let minS = Infinity;
  let maxS = 0;
  let peakS = 0;
  let maxDip = 0;

  for (const p of samples) {
    const windowStart = Math.max(0, cursorS - backwardWindow);
    const windowEnd = Math.min(length, cursorS + forwardWindow);
    const match = closestInWindow(points, cumLen, p, windowStart, windowEnd);
    if (match.dist <= trackTol) {
      onTrackCount++;
      if (match.s > cursorS) cursorS = match.s;
      if (match.s < minS) minS = match.s;
      if (match.s > maxS) maxS = match.s;
      if (match.s > peakS) peakS = match.s;
      const dip = peakS - match.s;
      if (dip > maxDip) maxDip = dip;
    }
  }

  if (onTrackCount / samples.length < MIN_ON_TRACK_RATIO) {
    return { ok: false, reason: 'off-track' };
  }
  if (maxDip > length * MAX_DIP_RATIO) {
    return { ok: false, reason: 'direction' };
  }
  const span = onTrackCount > 0 ? maxS - minS : 0;
  if (maxS < length * MIN_COVERAGE_RATIO || span < length * MIN_COVERAGE_RATIO || minS > length * MAX_START_SKIP_RATIO) {
    return { ok: false, reason: 'coverage' };
  }

  return { ok: true };
}

/**
 * Kiểm tra đường tô của trẻ có bám nét mẫu hay không (hàm thuần, không phụ thuộc DOM).
 * Ngưỡng mở rộng theo `box` để hợp với ngón tay trẻ 6 tuổi trên màn hình điện thoại.
 */
export function checkStroke(stroke: StrokeMetrics, rawPoints: Point[], box = MIN_BOX): StrokeCheckResult {
  if (rawPoints.length === 0) return { ok: false, reason: 'empty' };

  if (stroke.length < DOT_LENGTH_MAX) {
    const center = dotCenter(stroke.points);
    const dotTol = clamp(box * 0.14, 55, 95);
    if (dist(rawPoints[0]!, center) > dotTol) {
      return { ok: false, reason: 'dot-far' };
    }
    const maxDrag = dotTol * 1.5;
    for (const p of rawPoints) {
      if (dist(p, center) > maxDrag) {
        return { ok: false, reason: 'dot-drag' };
      }
    }
    return { ok: true };
  }

  if (stroke.points.length < 2) return { ok: false, reason: 'off-track' };

  const startTol = Math.min(clamp(box * 0.14, 52, 88), Math.max(36, stroke.length * 0.5));
  const trackTol = Math.min(clamp(box * 0.12, 48, 80), Math.max(36, stroke.length * 0.5));
  const maxStep = Math.max(4, Math.min(20, stroke.length / 40));
  const samples = densifyPolyline(rawPoints, maxStep);

  const forward = evaluateForward(stroke.points, stroke.cumLen, stroke.length, samples, startTol, trackTol);
  if (forward.ok) return forward;

  // Nhận diện riêng trường hợp tô ngược chiều (kể cả nét khép kín như chữ o).
  const reversedPoints = [...stroke.points].reverse();
  const reversedCumLen = buildCumLen(reversedPoints);
  if (evaluateForward(reversedPoints, reversedCumLen, stroke.length, samples, startTol, trackTol).ok) {
    return { ok: false, reason: 'direction' };
  }

  return forward;
}
