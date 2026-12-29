let mockReduceMotion = false;
let mockUiLanguage: 'vi' | 'en' = 'vi';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => mockReduceMotion,
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  updateDeviceSettings: async (patch: { uiLanguage?: 'vi' | 'en' }) => {
    if (patch.uiLanguage) mockUiLanguage = patch.uiLanguage;
  },
}));

import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { PanResponder } from 'react-native';
import strokesData from '../../../packages/exercises/src/trace/strokes.json';
import { checkStroke, measureStroke as webMeasureStroke, type Point } from '../../../packages/exercises/src/trace/checkStroke';
import { TRACE_GLYPHS as WEB_TRACE_GLYPHS } from '../../../packages/content/src/course/course';
import { setUiLanguage } from '../src/i18n';
import {
  getCourse,
  RN_APP_BUILD,
  TRACE_GLYPHS,
  findLetter,
  findSyllable,
  isIntroUnit,
  lessonSupported,
  rimeText,
  setRuntimeAppBuild,
} from '../src/lesson/contentData';
import {
  buildItem,
  nextLessonAfter,
  parseRefKey,
  type ExerciseItem,
} from '../src/lesson/buildExercise';
import {
  answerSession,
  currentEntry,
  isCard,
  isComplete,
  refKey,
  startSession,
  summarizeSession,
} from '../src/lesson/lessonSession';
import {
  TraceExerciseView,
  measureStroke,
  viewOf,
} from '../src/lesson/TraceExerciseView';

type TraceItem = Extract<ExerciseItem, { kind: 'trace' }>;

const itemA: TraceItem = {
  kind: 'trace',
  key: 'trace:a',
  prompt: 'Tô theo nét',
  glyph: 'a',
};

let lastHandlers: {
  onPanResponderGrant?: (evt: any, gs: any) => void;
  onPanResponderMove?: (evt: any, gs: any) => void;
  onPanResponderRelease?: (evt: any, gs: any) => void;
  onPanResponderTerminate?: (evt: any, gs: any) => void;
} = {};

let mountedTrees: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(() => {
  mockReduceMotion = false;
  mockUiLanguage = 'vi';
  setRuntimeAppBuild(RN_APP_BUILD);
  lastHandlers = {};
  mountedTrees = [];
  jest.spyOn(PanResponder, 'create').mockImplementation(config => {
    lastHandlers = config as typeof lastHandlers;
    return { panHandlers: {} } as ReturnType<typeof PanResponder.create>;
  });
});

afterEach(() => {
  for (const tree of mountedTrees) {
    act(() => tree.unmount());
  }
  mountedTrees = [];
  mockReduceMotion = false;
  mockUiLanguage = 'vi';
  setRuntimeAppBuild(RN_APP_BUILD);
  jest.restoreAllMocks();
});

function renderTrace(item: TraceItem, onDone = jest.fn(), size = { width: 900, height: 900 }) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<TraceExerciseView item={item} onDone={onDone} />);
  });
  mountedTrees.push(tree);
  const board = tree.root.findByProps({ testID: 'trace-board' });
  act(() => {
    board.props.onLayout({ nativeEvent: { layout: size } });
  });
  return { tree, onDone };
}

function drag(from: [number, number], to: [number, number]) {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  act(() => {
    lastHandlers.onPanResponderGrant?.(
      { nativeEvent: { locationX: from[0], locationY: from[1] } },
      { dx: 0, dy: 0 },
    );
  });
  act(() => {
    lastHandlers.onPanResponderMove?.(
      { nativeEvent: { locationX: (from[0] + to[0]) / 2, locationY: (from[1] + to[1]) / 2 } },
      { dx: dx / 2, dy: dy / 2 },
    );
  });
  act(() => {
    lastHandlers.onPanResponderRelease?.(
      { nativeEvent: { locationX: to[0], locationY: to[1] } },
      { dx, dy },
    );
  });
}


function drawPoints(points: readonly Point[], { cancelled = false, multiTouch = false } = {}) {
  const first = points[0];
  if (!first) throw Error('test gesture must have a real first point');
  const event = (p: Point) => ({ nativeEvent: { locationX: p.x, locationY: p.y } });
  const gesture = (p: Point, touches = 1) => ({ dx: p.x - first.x, dy: p.y - first.y, numberActiveTouches: touches });
  act(() => lastHandlers.onPanResponderGrant?.(event(first), gesture(first)));
  act(() => {
    for (const [index, p] of points.slice(1, -1).entries()) {
      lastHandlers.onPanResponderMove?.(event(p), gesture(p, multiTouch && index === 0 ? 2 : 1));
    }
  });
  const last = points.at(-1)!;
  act(() => cancelled
    ? lastHandlers.onPanResponderTerminate?.(event(last), gesture(last, 0))
    : lastHandlers.onPanResponderRelease?.(event(last), gesture(last, 0)));
}
function traceItem(glyph: TraceItem['glyph']): TraceItem {
  return { kind: 'trace', key: `trace:${glyph}`, prompt: 'Tô theo nét', glyph };
}
function webGlyph(glyph: string) {
  const template = (strokesData as Record<string, { strokes: string[] }>)[glyph];
  const strokes = template.strokes.map(webMeasureStroke);
  return { strokes, view: viewOf(strokes) };
}
function screenPath(glyph: string, points: readonly Point[], width = 900, height = 900): Point[] {
  const { view } = webGlyph(glyph);
  const side = Math.min(width, height);
  return points.map(p => ({
    x: (width - side) / 2 + (p.x - view.minX) * side / view.box,
    y: (height - side) / 2 + (p.y - view.minY) * side / view.box,
  }));
}
function expectRejected(tree: ReactTestRenderer.ReactTestRenderer, onDone: jest.Mock) {
  expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(0);
  expect(tree.root.findAllByProps({ testID: 'trace-continue' })).toHaveLength(0);
  expect(onDone).not.toHaveBeenCalled();
}

describe('P0 strict actual Web trace geometry parity', () => {
  const invalid: { name: string; glyph: TraceItem['glyph']; points: () => Point[] }[] = [
    { name: 'long off-track stroke even with sufficient distance', glyph: 'b', points: () => [{ x: 220, y: 220 }, { x: 220, y: 500 }] },
    { name: 'tap far from dot', glyph: 'nang', points: () => [{ x: -100, y: 350 }] },
    { name: 'dot starts correctly but drags far', glyph: 'nang', points: () => [{ x: 100, y: 553 }, { x: 260, y: 553 }] },
    { name: 'reversed closed-loop stroke', glyph: 'o', points: () => [...webGlyph('o').strokes[0].points].reverse() },
    { name: 'only 60 percent coverage', glyph: 'b', points: () => [{ x: 50, y: 220 }, { x: 50, y: 388 }] },
    { name: 'starts halfway, sufficient remaining length', glyph: 'b', points: () => [{ x: 50, y: 340 }, { x: 50, y: 500 }] },
  ];
  it.each(invalid)('rejects $name like released Web', ({ glyph, points }) => {
    const path = points();
    const { strokes, view } = webGlyph(glyph);
    expect(checkStroke(strokes[0], path, view.box).ok).toBe(false);
    const { tree, onDone } = renderTrace(traceItem(glyph));
    drawPoints(screenPath(glyph, path));
    expectRejected(tree, onDone);
  });

  it.each(['b', 'o', 'huyen', 'nang', 'v'] as const)('accepts real ordered %s glyph with child-sized jitter like released Web', glyph => {
    const { strokes, view } = webGlyph(glyph);
    const { tree, onDone } = renderTrace(traceItem(glyph));
    strokes.forEach((stroke, index) => {
      const points = stroke.points.map((p,k) => ({ x: p.x + (k % 2 ? 12 : -12), y: p.y + (k % 3 ? 8 : -8) }));
      expect(checkStroke(stroke, points, view.box).ok).toBe(true);
      drawPoints(screenPath(glyph, points));
      expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(index+1);
      expect(onDone).not.toHaveBeenCalled();
    });
    act(() => tree.root.findByProps({ testID: 'trace-continue' }).props.onPress());
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith({ key: `trace:${glyph}`, correct: true, skipped: false, quality: 5, answer: glyph });
  });

  it('all actual published trace templates use the exact Web tolerances', () => {
    for (const glyph of Object.keys(strokesData)) {
      const { strokes, view } = webGlyph(glyph);
      for (const stroke of strokes) {
        expect(checkStroke(stroke, stroke.points, view.box).ok).toBe(true);
        const jitter = stroke.points.map((p,k) => ({ x: p.x + (k%2 ? 12 : -12), y: p.y + (k%3 ? 8 : -8) }));
        expect(checkStroke(stroke, jitter, view.box).ok).toBe(true);
      }
    }
  });

  it('collects actual sparse input and uses SVG meet transform for a non-square layout', () => {
    const glyph = 'b';
    const { strokes } = webGlyph(glyph);
    const { tree, onDone } = renderTrace(traceItem(glyph), jest.fn(), { width: 1000, height: 800 });
    drawPoints(screenPath(glyph, strokes[0].points, 1000, 800));
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(1);
    drawPoints(screenPath(glyph, strokes[1].points, 1000, 800));
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(2);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('cancelled real stroke and multi-touch cannot advance or expose Continue', () => {
    const glyph = 'o';
    const points = screenPath(glyph, webGlyph(glyph).strokes[0].points);
    const { tree, onDone } = renderTrace(traceItem(glyph));
    drawPoints(points, { cancelled: true });
    expectRejected(tree, onDone);
    drawPoints(points, { multiTouch: true });
    expectRejected(tree, onDone);
    const last = points.at(-1)!;
    act(() => lastHandlers.onPanResponderRelease?.({nativeEvent:{locationX:last.x,locationY:last.y}}, { dx: 100, dy: 100, numberActiveTouches:0 }));
    expectRejected(tree,onDone);
    drawPoints(points);
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('clear or layout change mid-gesture wipes old points before stale native release', () => {
    const glyph='o';
    const { tree, onDone } = renderTrace(traceItem(glyph));
    const points = screenPath(glyph, webGlyph(glyph).strokes[0].points);
    const [first] = points; const last = points.at(-1)!;
    const start = () => act(() => lastHandlers.onPanResponderGrant?.({nativeEvent:{locationX:first.x,locationY:first.y}}, {dx:0,dy:0,numberActiveTouches:1}));
    const release = () => act(() => lastHandlers.onPanResponderRelease?.({nativeEvent:{locationX:last.x,locationY:last.y}}, {dx:last.x-first.x,dy:last.y-first.y,numberActiveTouches:0}));
    start();
    act(() => {for(const p of points.slice(1,-1)) lastHandlers.onPanResponderMove?.({nativeEvent:{locationX:p.x,locationY:p.y}}, {dx:p.x-first.x,dy:p.y-first.y,numberActiveTouches:1});});
    act(() => tree.root.findByProps({testID:'trace-clear'}).props.onPress());
    release();
    expectRejected(tree,onDone);
    start();
    act(() => {for(const p of points.slice(1,-1)) lastHandlers.onPanResponderMove?.({nativeEvent:{locationX:p.x,locationY:p.y}}, {dx:p.x-first.x,dy:p.y-first.y,numberActiveTouches:1});});
    act(() => tree.root.findByProps({testID:'trace-board'}).props.onLayout({nativeEvent:{layout:{width:800,height:700}}}));
    release();
    expectRejected(tree,onDone);
    drawPoints(screenPath(glyph, webGlyph(glyph).strokes[0].points, 800, 700));
    expect(tree.root.findByProps({testID:'trace-board'}).props.accessibilityValue.now).toBe(1);
  });

  it('does not treat a point before layout, non-finite data, or a second finger as a real dot', () => {
    const { tree, onDone } = renderTrace(traceItem('nang'),jest.fn(),{width:0,height:0});
    drawPoints([{x:450,y:450}]);
    expectRejected(tree,onDone);
    act(() => tree.root.findByProps({testID:'trace-board'}).props.onLayout({nativeEvent:{layout:{width:900,height:900}}}));
    drawPoints([{x:NaN,y:450}]);
    expectRejected(tree,onDone);
    const [center] = screenPath('nang',[{x:100,y:553}]);
    act(() => lastHandlers.onPanResponderGrant?.({nativeEvent:{locationX:center.x,locationY:center.y,touches:[{},{}]}}, {dx:0,dy:0,numberActiveTouches:2}));
    act(() => lastHandlers.onPanResponderRelease?.({nativeEvent:{locationX:center.x,locationY:center.y}}, {dx:0,dy:0,numberActiveTouches:0}));
    expectRejected(tree,onDone);
    drawPoints([center]);
    expect(tree.root.findByProps({testID:'trace-board'}).props.accessibilityValue.now).toBe(1);
  });

});

describe('TraceExerciseView', () => {
  it('short/off-track drag does not advance; measured real strokes show Continue only when all are done', () => {
    const { tree, onDone } = renderTrace(itemA);
    const getBoard = () => tree.root.findByProps({ testID: 'trace-board' });
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô a, nét 1 trên 2');

    // View box for "a" is 440x440, rendered at 900x900 (ratio ~0.489).
    // Stroke 1 length > 280 SVG units => small drag must not advance.
    drag([100, 300], [180, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    expect(tree.root.findAllByProps({ testID: 'trace-continue' })).toHaveLength(0);

    // The former 50%-distance assertion accepted a completely unrelated line.
    // Reject it, then trace the real sample in its original order, as on Web.
    drag([100, 300], [900, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    const { strokes, view } = webGlyph('a');
    expect(checkStroke(strokes[0], strokes[0].points, view.box).ok).toBe(true);
    drawPoints(screenPath('a', strokes[0].points));
    expect(getBoard().props.accessibilityValue.now).toBe(1);
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô a, nét 2 trên 2');
    expect(tree.root.findAllByProps({ testID: 'trace-continue' })).toHaveLength(0);
    expect(onDone).not.toHaveBeenCalled();

    // Stroke 2: short drag must not finish, the real second sample does.
    drag([200, 300], [260, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(1);
    expect(checkStroke(strokes[1], strokes[1].points, view.box).ok).toBe(true);
    drawPoints(screenPath('a', strokes[1].points));
    expect(getBoard().props.accessibilityValue.now).toBe(2);
    expect(onDone).not.toHaveBeenCalled();

    const cont = tree.root.findByProps({ testID: 'trace-continue' });
    act(() => cont.props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:a',
      correct: true,
      skipped: false,
      quality: 5,
      answer: 'a',
    });
  });

  it('dot stroke completes with a tap', () => {
    const { tree, onDone } = renderTrace({
      kind: 'trace',
      key: 'trace:nang',
      prompt: 'Tô theo nét',
      glyph: 'nang',
    });
    const dotMetrics = measureStroke(strokesData.nang.strokes[0]);
    expect(dotMetrics.length).toBeLessThan(20);
    drawPoints(screenPath('nang', [{ x: 100, y: 553 }]));
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(1);
    act(() => tree.root.findByProps({ testID: 'trace-continue' }).props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:nang',
      correct: true,
      skipped: false,
      quality: 5,
      answer: 'nang',
    });
  });

  it('skip returns skipped: true and clear resets to stroke 1', () => {
    const { tree, onDone } = renderTrace(itemA);
    drawPoints(screenPath('a', webGlyph('a').strokes[0].points));
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(1);

    act(() => tree.root.findByProps({ testID: 'trace-clear' }).props.onPress());
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityValue.now).toBe(0);

    act(() => tree.root.findByProps({ testID: 'trace-skip' }).props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:a',
      correct: true,
      skipped: true,
      quality: 5,
      answer: 'a',
    });
  });

  it('respects reduced motion when replaying strokes', () => {
    mockReduceMotion = true;
    const raf = jest.fn(() => 1);
    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = raf;
    try {
      const { tree } = renderTrace(itemA);
      act(() => tree.root.findByProps({ testID: 'trace-replay' }).props.onPress());
      expect(raf).not.toHaveBeenCalled();
    } finally {
      globalThis.requestAnimationFrame = origRaf;
    }
  });

  it('shows Continue immediately when glyph strokes are missing', () => {
    const onDone = jest.fn();
    let tree!: ReactTestRenderer.ReactTestRenderer;
    act(() => {
      tree = ReactTestRenderer.create(
        <TraceExerciseView
          item={{ ...itemA, glyph: 'missing' as TraceItem['glyph'] }}
          onDone={onDone}
        />,
      );
    });
    mountedTrees.push(tree);
    act(() => tree.root.findByProps({ testID: 'trace-continue' }).props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:a',
      correct: true,
      skipped: false,
      quality: 5,
      answer: 'missing',
    });
  });

  it('uses English tone labels when uiLanguage is en', async () => {
    await setUiLanguage('en');
    const { tree } = renderTrace({
      kind: 'trace',
      key: 'trace:huyen',
      prompt: 'Trace the strokes',
      glyph: 'huyen',
    });
    expect(tree.root.findByProps({ testID: 'trace-board' }).props.accessibilityLabel).toBe(
      'Tracing pad for falling tone, stroke 1 of 1',
    );
    expect(tree.root.findByProps({ accessibilityLabel: 'Replay strokes' })).toBeTruthy();
    expect(tree.root.findByProps({ accessibilityLabel: 'Clear' })).toBeTruthy();
    expect(tree.root.findByProps({ accessibilityLabel: 'Skip' })).toBeTruthy();
  });
});

describe('trace parity, assemble dialect filtering, and lessonMinBuilds', () => {
  it('TRACE_GLYPHS matches web and strokes.json keys exactly', () => {
    expect([...TRACE_GLYPHS]).toEqual([...WEB_TRACE_GLYPHS]);
    expect(Object.keys(strokesData).sort()).toEqual([...TRACE_GLYPHS].sort());
  });

  it('trace-only lesson completes with 0 graded questions and 0 skipped', () => {
    const u0al7 = getCourse().units[0].lessons.find(l => l.id === 'u0al7')!;
    expect(u0al7.exercises.every(isCard)).toBe(true);
    let state = startSession(u0al7.exercises);
    while (!state.done) {
      const entry = currentEntry(state)!;
      expect(refKey(entry.ref)).toBe(`trace:${(entry.ref as { glyph: string }).glyph}`);
      expect(parseRefKey(refKey(entry.ref))).toEqual(entry.ref);
      state = answerSession(state, { key: entry.key, correct: true, skipped: false });
    }
    expect(isComplete(state)).toBe(true);
    expect(summarizeSession(state)).toMatchObject({
      total: 0,
      firstTryCorrect: 0,
      skipped: 0,
      pending: 0,
    });
  });

  it('assemble filters sound-alike distractors per dialect while keeping spelling twins', () => {
    const glyph = (id: string) => findLetter(id)?.glyph ?? '';
    const merged = {
      north: [['ch', 'tr'], ['s', 'x'], ['d', 'gi', 'r']],
      central: [['d', 'gi', 'r'], ['s', 'x'], ['ch', 'tr']],
      south: [['v', 'd', 'gi', 'r'], ['s', 'x'], ['ch', 'tr']],
    } as const;
    const introRefs = getCourse().units
      .filter(isIntroUnit)
      .flatMap(u => u.lessons.flatMap(l => l.exercises))
      .filter(r => r.type === 'assemble');
    const issues: string[] = [];
    for (const dialect of ['north', 'central', 'south'] as const) {
      for (const ref of introRefs) {
        const syl = findSyllable(ref.syllable)!;
        for (let seed = 1; seed <= 10; seed++) {
          const item = buildItem(ref, seed, 4, dialect);
          if (item.kind !== 'assemble') throw new Error('Expected assemble');
          const group = merged[dialect].find(g =>
            (g as readonly string[]).includes(glyph(syl.onset ?? '')),
          );
          const badOnsets = item.onsets.filter(
            id => id !== (syl.onset ?? '') && group?.includes(glyph(id) as never),
          );
          if (badOnsets.length) {
            issues.push(`${dialect} ${item.key}: onset ${badOnsets.map(glyph)}`);
          }
          if (dialect !== 'north') {
            const sound = (id: string) =>
              (rimeText(id) ?? id).replace(/ng$/, 'n').replace(/c$/, 't');
            const badRimes = item.rimes.filter(
              id => id !== syl.rime && sound(id) === sound(syl.rime),
            );
            if (badRimes.length) {
              issues.push(`${dialect} ${item.key}: rime ${badRimes.map(rimeText)}`);
            }
            if (
              (syl.tone === 'hoi' || syl.tone === 'nga') &&
              item.tones.includes(syl.tone === 'hoi' ? 'nga' : 'hoi')
            ) {
              issues.push(`${dialect} ${item.key}: hoi/nga`);
            }
          }
        }
      }
    }
    expect(issues).toEqual([]);
  });

  it('enforces lessonMinBuilds with setRuntimeAppBuild', () => {
    expect(RN_APP_BUILD).toBe(1_000_060);
    expect(lessonSupported('u0al7')).toBe(true);
    expect(lessonSupported('u0bl6')).toBe(true);
    expect(lessonSupported('u0cl11')).toBe(true);
    expect(lessonSupported('u0cl12')).toBe(true);

    setRuntimeAppBuild(1_000_059);
    expect(lessonSupported('u0al7')).toBe(false);
    expect(lessonSupported('u0bl6')).toBe(false);
    expect(lessonSupported('u0cl11')).toBe(false);
    expect(lessonSupported('u0cl12')).toBe(false);
    expect(lessonSupported('u0al6')).toBe(true);
    expect(lessonSupported('u0dl14')).toBe(true);

    const allBeforeTrace: Record<string, true> = {
      u0al1: true, u0al2: true, u0al3: true, u0al4: true, u0al5: true, u0al6: true,
    };
    expect(nextLessonAfter(allBeforeTrace)?.id).toBe('u0bl1');
  });
});
