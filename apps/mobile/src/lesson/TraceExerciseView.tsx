/**
 * Bài tập tô chữ theo nét — port trực tiếp từ `packages/exercises/src/trace/TraceExercise.tsx`
 * bằng `react-native-svg` + `PanResponder`, dùng chung `strokes.json` và đúng luật chấm của web.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import Svg, {
  Circle,
  G,
  Line,
  Path,
  Polyline,
  Text as SvgText,
} from 'react-native-svg';
import strokesData from '../../../../packages/exercises/src/trace/strokes.json';
import { useUiLanguage } from '../i18n';
import { exerciseMessages, traceMessages } from '../i18n/lesson';
import { useReduceMotion } from '../more/deviceSettings';
import { theme } from '../theme';
import {
  toneName,
  type ExerciseItem,
  type ExerciseResult,
} from './buildExercise';
import type { ToneId } from './contentData';

type TraceItem = Extract<ExerciseItem, { kind: 'trace' }>;

interface GlyphData {
  width: number;
  strokes: string[];
}

export interface TracePoint {
  x: number;
  y: number;
}

export interface StrokeMetrics {
  d: string;
  length: number;
  start: TracePoint;
  arrow: { x: number; y: number; angle: number } | null;
  points: TracePoint[];
}

export interface TraceView {
  minX: number;
  minY: number;
  box: number;
}

const STROKES = strokesData as Record<string, GlyphData>;
const TONE_KEYS = new Set<string>(['huyen', 'sac', 'hoi', 'nga', 'nang']);

// Hệ tọa độ vở ô li: giống hệt `TraceExercise.tsx` trên web.
const PAD = 70;
const MIN_BOX = 440;
const BASE_Y = 500;
const GRID_STEP = 100;
const BEZIER_STEPS = 16;
export const DOT_LENGTH_MAX = 20;
export const MIN_LENGTH_RATIO = 0.5;
const DEMO_PAUSE_MS = 180;
const REDUCED_PREVIEW_MS = 1200;

function dist(a: TracePoint, b: TracePoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** Đo chiều dài, điểm đầu và hướng mũi tên từ đường path tuyệt đối (chỉ M, L, C) — không phụ thuộc DOM. */
export function measureStroke(d: string): StrokeMetrics {
  const tokens = d.match(/[MLC]|-?\d+(?:\.\d+)?/g) ?? [];
  const points: TracePoint[] = [];
  let i = 0;
  let cmd = '';
  let cur: TracePoint = { x: 0, y: 0 };

  while (i < tokens.length) {
    const tok = tokens[i]!;
    if (tok === 'M' || tok === 'L' || tok === 'C') {
      cmd = tok;
      i++;
      continue;
    }
    if (cmd === 'M' || cmd === 'L') {
      const next: TracePoint = { x: Number(tok), y: Number(tokens[i + 1]) };
      if (points.length === 0 || dist(cur, next) > 0) points.push(next);
      cur = next;
      i += 2;
      if (cmd === 'M') cmd = 'L';
    } else if (cmd === 'C') {
      const p0 = cur;
      const p1: TracePoint = { x: Number(tok), y: Number(tokens[i + 1]) };
      const p2: TracePoint = { x: Number(tokens[i + 2]), y: Number(tokens[i + 3]) };
      const p3: TracePoint = { x: Number(tokens[i + 4]), y: Number(tokens[i + 5]) };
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

export function viewOf(strokes: StrokeMetrics[]): TraceView {
  const points = strokes.flatMap(s => s.points);
  if (!points.length) return { minX: 0, minY: 0, box: MIN_BOX };
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const [x0, x1, y0, y1] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const box = Math.max(x1 - x0 + PAD * 2, y1 - y0 + PAD * 2, MIN_BOX);
  return { minX: (x0 + x1 - box) / 2, minY: (y0 + y1 - box) / 2, box };
}

export function gridLines({ minX, minY, box }: TraceView): {
  xs: number[];
  ys: number[];
} {
  const xs: number[] = [];
  const startX = Math.ceil(minX / GRID_STEP) * GRID_STEP;
  for (let x = startX; x <= minX + box; x += GRID_STEP) xs.push(x);
  const ys: number[] = [];
  for (let y = Math.ceil(minY / GRID_STEP) * GRID_STEP; y <= minY + box; y += GRID_STEP) {
    ys.push(y);
  }
  return { xs, ys };
}

function PrimaryCta({
  label,
  onPress,
  testID,
}: {
  label: string;
  onPress(): void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.ctaOuter}
    >
      {({ pressed }) => (
        <View style={styles.ctaEdge}>
          <View style={[styles.ctaInner, pressed && styles.ctaPressed]}>
            <Text style={styles.ctaText}>{label}</Text>
          </View>
        </View>
      )}
    </Pressable>
  );
}

function QuietAction({
  label,
  disabled = false,
  onPress,
  testID,
}: {
  label: string;
  disabled?: boolean;
  onPress(): void;
  testID?: string;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.quietBtn,
        disabled && styles.quietBtnDisabled,
        pressed && !disabled && styles.quietBtnPressed,
      ]}
    >
      <Text style={styles.quietText}>{label}</Text>
    </Pressable>
  );
}

export function TraceExerciseView({
  item,
  onDone,
}: {
  item: TraceItem;
  onDone(r: ExerciseResult): void;
}) {
  const t = traceMessages.useT();
  const te = exerciseMessages.useT();
  const language = useUiLanguage();
  const reduceMotion = useReduceMotion();

  const data = STROKES[item.glyph];
  const strokes = useMemo(() => (data?.strokes ?? []).map(measureStroke), [data]);
  const total = strokes.length;
  const view = useMemo(() => viewOf(strokes), [strokes]);
  const { minX, minY, box } = view;
  const grid = useMemo(() => gridLines(view), [view]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [trail, setTrail] = useState<TracePoint[]>([]);
  const [announcement, setAnnouncement] = useState('');
  // -1 = không phát lại; 0..total-1 = đang chạy hoạt ảnh nét đó; total = hiện tĩnh (giảm chuyển động)
  const [demoIndex, setDemoIndex] = useState(-1);

  const demoPathRef = useRef<{ setNativeProps?: (props: object) => void } | null>(null);
  const grantLocRef = useRef<TracePoint | null>(null);
  const lastPointRef = useRef<TracePoint | null>(null);
  const drawnLenRef = useRef(0);
  const sizeRef = useRef({ width: 0, height: 0 });
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const demoPlaying = demoIndex >= 0;
  const allDone = total > 0 && activeIndex >= total;
  const activeStroke = !allDone && !demoPlaying ? strokes[activeIndex] : undefined;
  const glyphLabel = TONE_KEYS.has(item.glyph)
    ? toneName(item.glyph as ToneId, language)
    : item.glyph;

  const stateRef = useRef({
    activeIndex,
    allDone,
    demoPlaying,
    strokes,
    total,
    view,
    t,
  });
  stateRef.current = {
    activeIndex,
    allDone,
    demoPlaying,
    strokes,
    total,
    view,
    t,
  };

  const clearTimers = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const stopDemo = () => {
    clearTimers();
    setDemoIndex(-1);
  };
  const stopDemoRef = useRef(stopDemo);
  stopDemoRef.current = stopDemo;

  const announce = (msg: string) => {
    setAnnouncement(msg);
    AccessibilityInfo.announceForAccessibility?.(msg);
  };
  const announceRef = useRef(announce);
  announceRef.current = announce;

  useEffect(() => clearTimers, []);

  // Hoạt ảnh xem lại từng nét; cập nhật strokeDashoffset trực tiếp qua setNativeProps để mượt.
  useEffect(() => {
    if (demoIndex < 0) return;
    if (demoIndex >= total) {
      timerRef.current = setTimeout(() => setDemoIndex(-1), REDUCED_PREVIEW_MS);
      return () => {
        if (timerRef.current !== null) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
      };
    }

    const stroke = strokes[demoIndex]!;
    const isDot = stroke.length < DOT_LENGTH_MAX;
    const duration = isDot ? 220 : Math.min(Math.max(stroke.length * 2.2, 320), 950);
    const startTime = Date.now();

    if (!isDot) {
      demoPathRef.current?.setNativeProps?.({
        strokeDasharray: [stroke.length],
        strokeDashoffset: stroke.length,
      });
    }

    const tick = () => {
      const progress = Math.min(1, (Date.now() - startTime) / duration);
      if (!isDot) {
        demoPathRef.current?.setNativeProps?.({
          strokeDashoffset: stroke.length * (1 - progress),
        });
      }
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
        if (!isDot) {
          demoPathRef.current?.setNativeProps?.({ strokeDashoffset: 0 });
        }
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setDemoIndex(idx => (idx + 1 < total ? idx + 1 : -1));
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
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [demoIndex, strokes, total]);

  const toSvg = (locX: number, locY: number): TracePoint => {
    const { width, height } = sizeRef.current;
    const v = stateRef.current.view;
    if (width > 0 && height > 0) {
      return {
        x: v.minX + (locX / width) * v.box,
        y: v.minY + (locY / height) * v.box,
      };
    }
    return { x: locX, y: locY };
  };

  const panResponder = useMemo(() => {
    const finishStroke = (dx: number, dy: number, cancelled: boolean) => {
      if (!grantLocRef.current) return;
      if (!cancelled) {
        const pt = toSvg(grantLocRef.current.x + dx, grantLocRef.current.y + dy);
        if (lastPointRef.current) drawnLenRef.current += dist(lastPointRef.current, pt);
      }
      const drawn = drawnLenRef.current;
      grantLocRef.current = null;
      lastPointRef.current = null;
      drawnLenRef.current = 0;
      setTrail([]);

      const cur = stateRef.current;
      if (cancelled || cur.allDone) return;
      const stroke = cur.strokes[cur.activeIndex];
      if (!stroke) return;
      const minLen =
        stroke.length < DOT_LENGTH_MAX ? 0 : stroke.length * MIN_LENGTH_RATIO;
      if (drawn >= minLen) {
        const next = cur.activeIndex + 1;
        setActiveIndex(next);
        announceRef.current(
          next >= cur.total
            ? cur.t('traceAllDone', { n: cur.total })
            : cur.t('traceStrokeDone', { i: next, n: cur.total, next: next + 1 }),
        );
      }
    };

    return PanResponder.create({
      onStartShouldSetPanResponder: () => !stateRef.current.allDone,
      onStartShouldSetPanResponderCapture: () => !stateRef.current.allDone,
      onMoveShouldSetPanResponder: () => !stateRef.current.allDone,
      onMoveShouldSetPanResponderCapture: () => !stateRef.current.allDone,
      onPanResponderTerminationRequest: () => false,
      onShouldBlockNativeResponder: () => true,
      onPanResponderGrant: evt => {
        if (stateRef.current.demoPlaying) stopDemoRef.current();
        if (stateRef.current.allDone) return;
        const startLoc = {
          x: evt.nativeEvent.locationX,
          y: evt.nativeEvent.locationY,
        };
        grantLocRef.current = startLoc;
        const pt = toSvg(startLoc.x, startLoc.y);
        lastPointRef.current = pt;
        drawnLenRef.current = 0;
        setTrail([pt]);
      },
      onPanResponderMove: (_evt, gestureState) => {
        if (!grantLocRef.current) return;
        const pt = toSvg(
          grantLocRef.current.x + gestureState.dx,
          grantLocRef.current.y + gestureState.dy,
        );
        if (lastPointRef.current) drawnLenRef.current += dist(lastPointRef.current, pt);
        lastPointRef.current = pt;
        setTrail(cur => [...cur, pt]);
      },
      onPanResponderRelease: (_evt, gestureState) => {
        finishStroke(gestureState.dx, gestureState.dy, false);
      },
      onPanResponderTerminate: (_evt, gestureState) => {
        finishStroke(gestureState.dx, gestureState.dy, true);
      },
    });
  }, []);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    sizeRef.current = { width, height };
  };

  const finish = (skipped: boolean) => {
    stopDemo();
    onDone({ key: item.key, correct: true, skipped, quality: 5, answer: item.glyph });
  };

  // Phòng hờ khóa thiếu nét mẫu.
  if (total === 0) {
    return (
      <View style={styles.stack}>
        <Text style={styles.caption}>
          {t('traceMissing', { glyph: glyphLabel })}
        </Text>
        <PrimaryCta
          testID="trace-continue"
          label={te('teachContinue')}
          onPress={() => finish(false)}
        />
      </View>
    );
  }

  const handleReplay = () => {
    stopDemo();
    setTrail([]);
    announce(t('traceReplaying'));
    setDemoIndex(reduceMotion ? total : 0);
  };

  const handleClear = () => {
    stopDemo();
    grantLocRef.current = null;
    lastPointRef.current = null;
    drawnLenRef.current = 0;
    setTrail([]);
    setActiveIndex(0);
    announce(t('traceCleared'));
  };

  const boardLabel = allDone
    ? t('traceLabelDone', { glyph: glyphLabel, n: total })
    : t('traceLabel', { glyph: glyphLabel, i: activeIndex + 1, n: total });

  const inkPoints = trail.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

  return (
    <View style={styles.stack}>
      <Text accessibilityRole="header" style={styles.question}>
        {te('tracePrompt')}
      </Text>

      <View style={styles.wrap}>
        <Text style={styles.caption}>
          {allDone
            ? t('traceAllDone', { n: total })
            : t('traceProgress', { i: activeIndex + 1, n: total })}
        </Text>

        <Text
          accessibilityRole="text"
          accessibilityLiveRegion="polite"
          style={styles.srOnly}
        >
          {announcement}
        </Text>

        <View
          testID="trace-board"
          accessible
          accessibilityLabel={boardLabel}
          accessibilityValue={{ min: 0, max: total, now: activeIndex }}
          onLayout={handleLayout}
          style={styles.board}
          {...panResponder.panHandlers}
        >
          <Svg
            pointerEvents="none"
            width="100%"
            height="100%"
            viewBox={`${minX} ${minY} ${box} ${box}`}
          >
            <G>
              {grid.xs.map(x => (
                <Line
                  key={`vx-${x}`}
                  x1={x}
                  y1={minY}
                  x2={x}
                  y2={minY + box}
                  stroke={theme.colors.line}
                  strokeWidth={2}
                />
              ))}
              {grid.ys.map(y => (
                <Line
                  key={`hy-${y}`}
                  x1={minX}
                  y1={y}
                  x2={minX + box}
                  y2={y}
                  stroke={y === BASE_Y ? theme.colors.bookRim : theme.colors.line}
                  strokeWidth={y === BASE_Y ? 4 : 2}
                />
              ))}
              {strokes.map((s, idx) => (
                <Path
                  key={`g-${idx}`}
                  d={s.d}
                  fill="none"
                  stroke={theme.colors.bookRim}
                  strokeOpacity={0.42}
                  strokeWidth={24}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ))}
              {demoPlaying
                ? strokes.slice(0, Math.min(demoIndex, total)).map((s, idx) => (
                    <Path
                      key={`dp-${idx}`}
                      d={s.d}
                      fill="none"
                      stroke={theme.colors.accentText}
                      strokeWidth={24}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))
                : strokes.slice(0, activeIndex).map((s, idx) => (
                    <Path
                      key={`d-${idx}`}
                      d={s.d}
                      fill="none"
                      stroke={theme.colors.accentText}
                      strokeWidth={24}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ))}
              {demoPlaying && demoIndex < total ? (
                <Path
                  ref={node => {
                    demoPathRef.current = node;
                  }}
                  key={`da-${demoIndex}`}
                  d={strokes[demoIndex]!.d}
                  fill="none"
                  stroke={theme.colors.accentText}
                  strokeWidth={24}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
              {activeStroke ? (
                <G>
                  <Path
                    d={activeStroke.d}
                    fill="none"
                    stroke={theme.colors.accentText}
                    strokeOpacity={
                      activeStroke.length < DOT_LENGTH_MAX ? 0.35 : 0.3
                    }
                    strokeWidth={
                      activeStroke.length < DOT_LENGTH_MAX ? 30 : 28
                    }
                    strokeDasharray={
                      activeStroke.length < DOT_LENGTH_MAX ? undefined : [24, 18]
                    }
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  {activeStroke.arrow ? (
                    <Path
                      d="M -10 -10 L 6 0 L -10 10"
                      fill="none"
                      stroke={theme.colors.accentText}
                      strokeWidth={7}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      transform={`translate(${activeStroke.arrow.x.toFixed(1)}, ${activeStroke.arrow.y.toFixed(1)}) rotate(${activeStroke.arrow.angle.toFixed(1)})`}
                    />
                  ) : null}
                  <Circle
                    cx={activeStroke.start.x}
                    cy={activeStroke.start.y}
                    r={22}
                    fill={theme.colors.accent}
                    stroke={theme.colors.surface}
                    strokeWidth={4}
                  />
                  <SvgText
                    x={activeStroke.start.x}
                    y={activeStroke.start.y}
                    fill={theme.colors.accentInk}
                    fontSize={24}
                    fontWeight="800"
                    textAnchor="middle"
                    alignmentBaseline="central"
                  >
                    {activeIndex + 1}
                  </SvgText>
                </G>
              ) : null}
              {trail.length > 1 ? (
                <Polyline
                  points={inkPoints}
                  fill="none"
                  stroke={theme.colors.accent}
                  strokeWidth={22}
                  strokeOpacity={0.92}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : null}
            </G>
          </Svg>
        </View>

        <View style={styles.actions}>
          <QuietAction
            testID="trace-replay"
            label={t('traceReplay')}
            disabled={demoPlaying}
            onPress={handleReplay}
          />
          <QuietAction
            testID="trace-clear"
            label={t('traceClear')}
            disabled={activeIndex === 0 && trail.length === 0 && !demoPlaying}
            onPress={handleClear}
          />
          {!allDone ? (
            <QuietAction
              testID="trace-skip"
              label={t('traceSkip')}
              onPress={() => finish(true)}
            />
          ) : null}
        </View>
      </View>

      {allDone ? (
        <PrimaryCta
          testID="trace-continue"
          label={te('teachContinue')}
          onPress={() => finish(false)}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: {
    gap: 12,
  },
  question: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.35,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  wrap: {
    alignItems: 'center',
    gap: 8,
  },
  caption: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    textAlign: 'center',
  },
  board: {
    width: '100%',
    minWidth: 280,
    maxWidth: 360,
    aspectRatio: 1,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
  },
  quietBtn: {
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quietBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  quietBtnDisabled: {
    opacity: 0.5,
  },
  quietText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    lineHeight: 19,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  ctaOuter: {
    width: '100%',
  },
  ctaEdge: {
    backgroundColor: theme.colors.btnEdge,
    borderRadius: theme.radius.md,
    paddingBottom: 3,
  },
  ctaInner: {
    minHeight: 46,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.accent,
    backgroundColor: theme.colors.accent,
    paddingHorizontal: 18,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaPressed: {
    transform: [{ translateY: 2 }],
  },
  ctaText: {
    fontFamily: theme.fonts.display,
    fontSize: 17,
    lineHeight: 21,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    opacity: 0,
    overflow: 'hidden',
  },
});
