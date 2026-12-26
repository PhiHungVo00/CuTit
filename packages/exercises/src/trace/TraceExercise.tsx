import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import type { ToneId } from '@vietlearning/content';
import { useUiLanguage } from '@vietlearning/state';
import { toneName } from '../build';
import { useT as useCommonT } from '../i18n';
import { useT } from './i18n';
import type { ExerciseItem, ExerciseResult } from '../types';
import strokesData from './strokes.json';

type TraceItem = Extract<ExerciseItem, { kind: 'trace' }>;

interface GlyphData {
  width: number;
  strokes: string[];
}

interface Point {
  x: number;
  y: number;
}

interface StrokeMetrics {
  d: string;
  length: number;
  start: Point;
  arrow: { x: number; y: number; angle: number } | null;
  points: Point[];
}

const STROKES = strokesData as Record<string, GlyphData>;
const TONE_KEYS = new Set<string>(['huyen', 'sac', 'hoi', 'nga', 'nang']);

// Hệ tọa độ vở ô li: y = 0..800, 1 ô li = 100, đường chân y = 500. Khung vuông ôm sát chữ để tô bằng ngón tay được,
// đệm thêm để không cắt nét, không nhỏ hơn MIN_BOX để chữ thấp và dấu thanh không bị phóng quá to.
const PAD = 70;
const MIN_BOX = 440;
const BASE_Y = 500;
const GRID_STEP = 100;
const BEZIER_STEPS = 16;
const DOT_LENGTH_MAX = 20;
const MIN_LENGTH_RATIO = 0.5;
const DEMO_PAUSE_MS = 180;
const REDUCED_PREVIEW_MS = 1200;

function dist(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Đo chiều dài, điểm đầu và hướng mũi tên từ đường path tuyệt đối (chỉ M, L, C) — không phụ thuộc DOM. */
function measureStroke(d: string): StrokeMetrics {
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
  const cumLen = [0];
  for (let k = 1; k < points.length; k++) {
    cumLen.push(cumLen[k - 1]! + dist(points[k - 1]!, points[k]!));
  }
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

  return { d, length, start, arrow, points };
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

interface View {
  minX: number;
  minY: number;
  box: number;
}

function viewOf(strokes: StrokeMetrics[]): View {
  const points = strokes.flatMap((s) => s.points);
  if (!points.length) return { minX: 0, minY: 0, box: MIN_BOX };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const box = Math.max(x1 - x0 + PAD * 2, y1 - y0 + PAD * 2, MIN_BOX);
  return { minX: (x0 + x1 - box) / 2, minY: (y0 + y1 - box) / 2, box };
}

function clientToSvg(svg: SVGSVGElement, clientX: number, clientY: number, view: View): Point {
  if (typeof svg.createSVGPoint === 'function' && typeof svg.getScreenCTM === 'function') {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const pt = svg.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const mapped = pt.matrixTransform(ctm.inverse());
      return { x: mapped.x, y: mapped.y };
    }
  }
  const rect = svg.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return {
      x: view.minX + ((clientX - rect.left) / rect.width) * view.box,
      y: view.minY + ((clientY - rect.top) / rect.height) * view.box,
    };
  }
  return { x: clientX, y: clientY };
}

function gridLines({ minX, minY, box }: View): { xs: number[]; ys: number[] } {
  const xs: number[] = [];
  const startX = Math.ceil(minX / GRID_STEP) * GRID_STEP;
  for (let x = startX; x <= minX + box; x += GRID_STEP) xs.push(x);
  const ys: number[] = [];
  for (let y = Math.ceil(minY / GRID_STEP) * GRID_STEP; y <= minY + box; y += GRID_STEP) ys.push(y);
  return { xs, ys };
}

export default function TraceExercise({ item, onDone }: { item: TraceItem; onDone(r: ExerciseResult): void }) {
  const t = useT();
  const tc = useCommonT();
  const language = useUiLanguage();
  const data = STROKES[item.glyph];
  const strokes = useMemo(() => (data?.strokes ?? []).map(measureStroke), [data]);
  const total = strokes.length;
  const view = useMemo(() => viewOf(strokes), [strokes]);
  const { minX, minY, box } = view;
  const grid = useMemo(() => gridLines(view), [view]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [trail, setTrail] = useState<Point[]>([]);
  const [announcement, setAnnouncement] = useState('');
  // -1 = không phát lại; 0..total-1 = đang chạy hoạt ảnh nét đó; total = hiện tĩnh (giảm chuyển động)
  const [demoIndex, setDemoIndex] = useState(-1);

  const svgRef = useRef<SVGSVGElement>(null);
  const demoPathRef = useRef<SVGPathElement>(null);
  const pointerIdRef = useRef<number | null>(null);
  const lastPointRef = useRef<Point | null>(null);
  const drawnLenRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);

  const demoPlaying = demoIndex >= 0;
  const allDone = total > 0 && activeIndex >= total;
  const activeStroke = !allDone && !demoPlaying ? strokes[activeIndex] : undefined;
  const glyphLabel = TONE_KEYS.has(item.glyph) ? toneName(item.glyph as ToneId, language) : item.glyph;

  const clearTimers = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const stopDemo = () => {
    clearTimers();
    setDemoIndex(-1);
  };

  useEffect(() => clearTimers, []);

  // Chạy từng nét một khi đang phát lại; cập nhật dashoffset qua ref để không render lại mỗi khung hình.
  useEffect(() => {
    if (demoIndex < 0) return;
    if (demoIndex >= total) {
      timerRef.current = window.setTimeout(() => setDemoIndex(-1), REDUCED_PREVIEW_MS);
      return () => {
        if (timerRef.current !== null) {
          window.clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      };
    }

    const stroke = strokes[demoIndex]!;
    const el = demoPathRef.current;
    const isDot = stroke.length < DOT_LENGTH_MAX;
    const duration = isDot ? 220 : Math.min(Math.max(stroke.length * 2.2, 320), 950);
    const startTime = performance.now();

    if (el && !isDot) {
      el.style.strokeDasharray = String(stroke.length);
      el.style.strokeDashoffset = String(stroke.length);
    }

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startTime) / duration);
      if (el && !isDot) el.style.strokeDashoffset = String(stroke.length * (1 - progress));
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        if (el && !isDot) el.style.strokeDashoffset = '0';
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setDemoIndex((idx) => (idx + 1 < total ? idx + 1 : -1));
        }, DEMO_PAUSE_MS);
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [demoIndex, strokes, total]);

  const finish = (skipped: boolean) => {
    stopDemo();
    onDone({ key: item.key, correct: true, skipped, quality: 5, answer: item.glyph });
  };

  // Phòng hờ khóa thiếu nét mẫu.
  if (total === 0) {
    return (
      <div className="ex-stack">
        <p className="caption">{t('traceMissing', { glyph: glyphLabel })}</p>
        <div className="thumb-bar">
          <button type="button" className="cta urgent" onClick={() => finish(false)}>
            {tc('teachContinue')}
          </button>
        </div>
      </div>
    );
  }

  const handleReplay = () => {
    stopDemo();
    setTrail([]);
    setAnnouncement(t('traceReplaying'));
    if (prefersReducedMotion()) {
      setDemoIndex(total);
    } else {
      setDemoIndex(0);
    }
  };

  const handleClear = () => {
    stopDemo();
    pointerIdRef.current = null;
    lastPointRef.current = null;
    drawnLenRef.current = 0;
    setTrail([]);
    setActiveIndex(0);
    setAnnouncement(t('traceCleared'));
  };

  const handlePointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (demoPlaying) stopDemo();
    if (allDone || pointerIdRef.current !== null) return;
    const svg = svgRef.current;
    if (!svg) return;
    event.preventDefault();
    try {
      svg.setPointerCapture?.(event.pointerId);
    } catch {
      // Môi trường không hỗ trợ pointer capture vẫn nhận sự kiện trong khung.
    }
    const pt = clientToSvg(svg, event.clientX, event.clientY, view);
    pointerIdRef.current = event.pointerId;
    lastPointRef.current = pt;
    drawnLenRef.current = 0;
    setTrail([pt]);
  };

  const handlePointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    const svg = svgRef.current;
    if (!svg) return;
    event.preventDefault();
    const pt = clientToSvg(svg, event.clientX, event.clientY, view);
    const prev = lastPointRef.current;
    if (prev) drawnLenRef.current += dist(prev, pt);
    lastPointRef.current = pt;
    setTrail((cur) => [...cur, pt]);
  };

  const endStroke = (event: PointerEvent<SVGSVGElement>, cancelled: boolean) => {
    if (pointerIdRef.current === null || event.pointerId !== pointerIdRef.current) return;
    const svg = svgRef.current;
    if (svg) {
      try {
        if (svg.hasPointerCapture?.(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      } catch {
        // Bỏ qua nếu capture đã được trình duyệt giải phóng.
      }
    }
    if (!cancelled && svg) {
      const pt = clientToSvg(svg, event.clientX, event.clientY, view);
      if (lastPointRef.current) drawnLenRef.current += dist(lastPointRef.current, pt);
    }
    const drawn = drawnLenRef.current;
    pointerIdRef.current = null;
    lastPointRef.current = null;
    drawnLenRef.current = 0;
    setTrail([]);

    if (cancelled || allDone) return;
    const current = strokes[activeIndex]!;
    const minLen = current.length < DOT_LENGTH_MAX ? 0 : current.length * MIN_LENGTH_RATIO;
    if (drawn >= minLen) {
      const next = activeIndex + 1;
      setActiveIndex(next);
      setAnnouncement(
        next >= total
          ? t('traceAllDone', { n: total })
          : t('traceStrokeDone', { i: next, n: total, next: next + 1 })
      );
    }
  };

  const boardLabel = allDone
    ? t('traceLabelDone', { glyph: glyphLabel, n: total })
    : t('traceLabel', { glyph: glyphLabel, i: activeIndex + 1, n: total });

  const inkPoints = trail.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <div className="ex-stack">
      <div className="trace-wrap">
        <p className="caption">
          {allDone ? t('traceAllDone', { n: total }) : t('traceProgress', { i: activeIndex + 1, n: total })}
        </p>
        <p role="status" aria-live="polite" className="trace-sr">
          {announcement}
        </p>
        <svg
          ref={svgRef}
          role="application"
          aria-label={boardLabel}
          className="trace-board"
          viewBox={`${minX} ${minY} ${box} ${box}`}
          data-stroke-index={activeIndex}
          data-stroke-count={total}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={(e) => endStroke(e, false)}
          onPointerCancel={(e) => endStroke(e, true)}
        >
          <g aria-hidden="true">
            {grid.xs.map((x) => (
              <line key={`vx-${x}`} className="trace-grid" x1={x} y1={minY} x2={x} y2={minY + box} />
            ))}
            {grid.ys.map((y) => (
              <line
                key={`hy-${y}`}
                className={y === BASE_Y ? 'trace-base' : 'trace-grid'}
                x1={minX}
                y1={y}
                x2={minX + box}
                y2={y}
              />
            ))}
            {strokes.map((s, idx) => (
              <path key={`g-${idx}`} className="trace-ghost" d={s.d} />
            ))}
            {demoPlaying
              ? strokes.slice(0, Math.min(demoIndex, total)).map((s, idx) => (
                  <path key={`dp-${idx}`} className="trace-done" d={s.d} />
                ))
              : strokes.slice(0, activeIndex).map((s, idx) => (
                  <path key={`d-${idx}`} className="trace-done" d={s.d} />
                ))}
            {demoPlaying && demoIndex < total && (
              <path ref={demoPathRef} key={`da-${demoIndex}`} className="trace-done" d={strokes[demoIndex]!.d} />
            )}
            {activeStroke && (
              <>
                <path
                  className={activeStroke.length < DOT_LENGTH_MAX ? 'trace-active-dot' : 'trace-active'}
                  d={activeStroke.d}
                />
                {activeStroke.arrow && (
                  <path
                    className="trace-arrow"
                    d="M -10 -10 L 6 0 L -10 10"
                    transform={`translate(${activeStroke.arrow.x.toFixed(1)} ${activeStroke.arrow.y.toFixed(1)}) rotate(${activeStroke.arrow.angle.toFixed(1)})`}
                  />
                )}
                <circle className="trace-dot" cx={activeStroke.start.x} cy={activeStroke.start.y} r={22} />
                <text className="trace-num" x={activeStroke.start.x} y={activeStroke.start.y}>
                  {activeIndex + 1}
                </text>
              </>
            )}
            {trail.length > 1 && <polyline className="trace-ink" points={inkPoints} />}
          </g>
        </svg>
        <div className="trace-actions">
          <button type="button" className="quiet" disabled={demoPlaying} onClick={handleReplay}>
            {t('traceReplay')}
          </button>
          <button type="button" className="quiet" disabled={activeIndex === 0 && trail.length === 0 && !demoPlaying} onClick={handleClear}>
            {t('traceClear')}
          </button>
          {!allDone && (
            <button type="button" className="quiet" onClick={() => finish(true)}>
              {t('traceSkip')}
            </button>
          )}
        </div>
      </div>
      {allDone && (
        <div className="thumb-bar">
          <button type="button" autoFocus className="cta urgent" onClick={() => finish(false)}>
            {tc('teachContinue')}
          </button>
        </div>
      )}
    </div>
  );
}
