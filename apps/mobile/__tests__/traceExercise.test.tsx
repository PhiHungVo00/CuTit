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

function renderTrace(item: TraceItem, onDone = jest.fn()) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<TraceExerciseView item={item} onDone={onDone} />);
  });
  mountedTrees.push(tree);
  const board = tree.root.findByProps({ testID: 'trace-board' });
  act(() => {
    board.props.onLayout({ nativeEvent: { layout: { width: 900, height: 900 } } });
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

function traceStroke(glyph: keyof typeof strokesData, strokeIndex: number) {
  const strokes = strokesData[glyph].strokes.map(measureStroke);
  const view = viewOf(strokes);
  const pts = strokes[strokeIndex]!.points.map(p => ({
    x: ((p.x - view.minX) / view.box) * 900,
    y: ((p.y - view.minY) / view.box) * 900,
  }));
  const start = pts[0]!;
  act(() => {
    lastHandlers.onPanResponderGrant?.(
      { nativeEvent: { locationX: start.x, locationY: start.y } },
      { dx: 0, dy: 0 },
    );
  });
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i]!;
    act(() => {
      lastHandlers.onPanResponderMove?.(
        { nativeEvent: { locationX: p.x, locationY: p.y } },
        { dx: p.x - start.x, dy: p.y - start.y },
      );
    });
  }
  const end = pts[pts.length - 1]!;
  act(() => {
    lastHandlers.onPanResponderRelease?.(
      { nativeEvent: { locationX: end.x, locationY: end.y } },
      { dx: end.x - start.x, dy: end.y - start.y },
    );
  });
}

describe('TraceExerciseView', () => {
  it('rejects short and off-track drags; following stroke path advances and shows Continue when done', () => {
    const { tree, onDone } = renderTrace(itemA);
    const getBoard = () => tree.root.findByProps({ testID: 'trace-board' });
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô a, nét 1 trên 2');

    // Short drag and long off-track drag must not advance (matches web checkStroke).
    drag([100, 300], [180, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    drag([100, 300], [900, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(0);
    expect(tree.root.findAllByProps({ testID: 'trace-continue' })).toHaveLength(0);

    // Following stroke 1 advances to stroke 2.
    traceStroke('a', 0);
    expect(getBoard().props.accessibilityValue.now).toBe(1);
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô a, nét 2 trên 2');

    // Stroke 2: short drag must not finish, following stroke 2 finishes.
    drag([200, 300], [260, 300]);
    expect(getBoard().props.accessibilityValue.now).toBe(1);
    traceStroke('a', 1);
    expect(getBoard().props.accessibilityValue.now).toBe(2);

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
    drag([450, 450], [450, 450]);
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
    traceStroke('a', 0);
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
