/// <reference types="node" />

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useReduceMotion: () => false,
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
  updateDeviceSettings: async () => undefined,
}));

import { createHash } from 'node:crypto';
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { PanResponder } from 'react-native';
import { CUSTOM_TRACE_MIN_APP_BUILD, lessonMinAppBuild, refsMinAppBuild } from '../../../packages/contracts/src/course/minAppBuild';
import { BUNDLED, setContentSource } from '../../../packages/content/src/source';
import { resolveTraceTarget } from '../../../packages/exercises/src/trace/resolveTrace';
import strokesData from '../../../packages/exercises/src/trace/strokes.json';
import { applyContent, getContentVersion } from '../src/content/source';
import { createContentSync } from '../src/content/sync';
import {
  RN_APP_BUILD,
  findLetter,
  lessonSupported,
  setRuntimeAppBuild,
  testOutSupported,
} from '../src/lesson/contentData';
import { buildItem, isResolvable, nextLessonAfter, parseRefKey, type ExerciseItem } from '../src/lesson/buildExercise';
import { isCard, refKey } from '../src/lesson/lessonSession';
import { TraceExerciseView, measureStroke, viewOf } from '../src/lesson/TraceExerciseView';
import { getCourseUnits } from '../src/shell/courseData';

type TraceItem = Extract<ExerciseItem, { kind: 'trace' }>;

const customLetter = {
  id: 'l9001',
  glyph: 'f',
  kind: 'consonant' as const,
  sound: 'ép',
  reviewed: true,
  traceGuide: { width: 440, strokes: ['M 150 240 L 150 500', 'M 100 320 L 220 320'] },
};

const letterNoGuide = {
  id: 'l9002',
  glyph: 'j',
  kind: 'consonant' as const,
  sound: 'gi',
  reviewed: true,
};

let lastHandlers: {
  onPanResponderGrant?: (evt: any, gs: any) => void;
  onPanResponderMove?: (evt: any, gs: any) => void;
  onPanResponderRelease?: (evt: any, gs: any) => void;
} = {};

let mountedTrees: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(() => {
  lastHandlers = {};
  mountedTrees = [];
  setRuntimeAppBuild(RN_APP_BUILD);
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
  applyContent(null);
  setContentSource(BUNDLED);
  setRuntimeAppBuild(RN_APP_BUILD);
  jest.restoreAllMocks();
});

function renderTrace(item: TraceItem, onDone = jest.fn()) {
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<TraceExerciseView item={item} onDone={onDone} />);
  });
  mountedTrees.push(tree);
  const boards = tree.root.findAllByProps({ testID: 'trace-board' });
  if (boards.length > 0) {
    act(() => {
      boards[0].props.onLayout({ nativeEvent: { layout: { width: 900, height: 900 } } });
    });
  }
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

function traceCustomStroke(strokePaths: string[], strokeIndex: number) {
  const strokes = strokePaths.map(measureStroke);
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

function response(status: number, body = ''): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    json: async () => JSON.parse(body),
    arrayBuffer: async () => Uint8Array.from(Buffer.from(body)).buffer,
  } as Response;
}

describe('custom trace guides in React Native', () => {
  it('gates custom traces above released 1.1.0 (1_001_000) and RN_APP_BUILD matches', () => {
    expect(CUSTOM_TRACE_MIN_APP_BUILD).toBe(1_001_001);
    expect(CUSTOM_TRACE_MIN_APP_BUILD).toBeGreaterThan(1_001_000);
    expect(RN_APP_BUILD).toBe(CUSTOM_TRACE_MIN_APP_BUILD);
    expect(refsMinAppBuild([{ type: 'trace', glyph: 'a' }])).toBe(1_000_060);
    expect(refsMinAppBuild([{ type: 'trace', glyph: 'l9001' }])).toBe(CUSTOM_TRACE_MIN_APP_BUILD);
    expect(lessonMinAppBuild({ exercises: [{ type: 'trace', glyph: 'l9001' }] })).toBe(CUSTOM_TRACE_MIN_APP_BUILD);
  });

  it('resolveTraceTarget resolves bundled glyphs, custom letters with traceGuide, and missing guides', () => {
    const lookup = (id: string) =>
      id === 'l9001' ? customLetter : id === 'l9002' ? letterNoGuide : undefined;
    expect(resolveTraceTarget('a', lookup)).toEqual({ label: 'a', data: strokesData.a });
    expect(resolveTraceTarget('l9001', lookup)).toEqual({ label: 'f', data: customLetter.traceGuide });
    expect(resolveTraceTarget('l9002', lookup)).toEqual({ label: 'j', data: undefined });
    expect(resolveTraceTarget('l9999', lookup)).toEqual({ label: 'l9999', data: undefined });
  });

  it('renders, checks, and finishes a custom letter trace using letter.glyph as label and id as answer', () => {
    setContentSource({ ...BUNDLED, letters: [...BUNDLED.letters, customLetter] });
    const ref = { type: 'trace' as const, glyph: 'l9001' as const };
    expect(isCard(ref)).toBe(true);
    expect(refKey(ref)).toBe('trace:l9001');
    expect(parseRefKey('trace:l9001')).toEqual(ref);
    expect(isResolvable(ref)).toBe(true);

    const item = buildItem(ref, 1);
    expect(item.kind).toBe('trace');
    if (item.kind !== 'trace') return;

    const { tree, onDone } = renderTrace(item);
    const getBoard = () => tree.root.findByProps({ testID: 'trace-board' });
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô f, nét 1 trên 2');
    expect(getBoard().props.accessibilityValue.now).toBe(0);

    // Off-track drag must not advance.
    drag([50, 50], [850, 50]);
    expect(getBoard().props.accessibilityValue.now).toBe(0);

    // Following both custom strokes finishes the card.
    traceCustomStroke(customLetter.traceGuide.strokes, 0);
    expect(getBoard().props.accessibilityValue.now).toBe(1);
    expect(getBoard().props.accessibilityLabel).toBe('Khung tô f, nét 2 trên 2');

    traceCustomStroke(customLetter.traceGuide.strokes, 1);
    expect(getBoard().props.accessibilityValue.now).toBe(2);

    act(() => tree.root.findByProps({ testID: 'trace-continue' }).props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:l9001',
      correct: true,
      skipped: false,
      quality: 5,
      answer: 'l9001',
    });
  });

  it('shows Continue with letter glyph label when a custom letter lacks traceGuide', () => {
    setContentSource({ ...BUNDLED, letters: [...BUNDLED.letters, letterNoGuide] });
    const { tree, onDone } = renderTrace({
      kind: 'trace',
      key: 'trace:l9002',
      prompt: 'Tô theo nét',
      glyph: 'l9002',
    });
    expect(tree.root.findAllByProps({ testID: 'trace-board' })).toHaveLength(0);
    act(() => tree.root.findByProps({ testID: 'trace-continue' }).props.onPress());
    expect(onDone).toHaveBeenCalledWith({
      key: 'trace:l9002',
      correct: true,
      skipped: false,
      quality: 5,
      answer: 'l9002',
    });
  });

  it('preserves traceGuide through content pack sync and filters lessons/testOut by app build', async () => {
    const packs = new Map<string, string>();
    const pack = (value: unknown) => {
      const body = JSON.stringify(value);
      const hash = createHash('sha256').update(body).digest('hex');
      packs.set(hash, body);
      return hash;
    };
    const traceLesson = {
      id: 'u7l1',
      title: 'Tô chữ mới',
      titleEn: 'Trace new letter',
      exercises: [{ type: 'trace', glyph: 'l9001' }],
    };
    const plainLesson = {
      id: 'u7l2',
      title: 'Bài thường',
      titleEn: 'Regular lesson',
      exercises: [{ type: 'meaning', word: 'w999', dir: 'vi-en' }],
    };
    const unit = {
      id: 'u7',
      title: 'Chương thử',
      titleEn: 'Test unit',
      level: 'A1',
      icon: '',
      reviewed: true,
      lessons: [traceLesson, plainLesson],
      testOut: [
        { type: 'trace', glyph: 'l9001' },
        { type: 'meaning', word: 'w999', dir: 'vi-en' },
      ],
    };
    const unitHash = pack({
      unit,
      items: {
        letters: [customLetter],
        words: [{ id: 'w999', vi: 'chào', en: 'hello', reviewed: true }],
      },
    });
    const sharedHash = pack({});
    const manifest = {
      version: 99,
      publishedAt: '2027-01-02T00:00:00.000Z',
      shared: { hash: sharedHash },
      units: {
        u7: {
          hash: unitHash,
          order: 0,
          lessons: {
            u7l1: lessonMinAppBuild(traceLesson as Parameters<typeof lessonMinAppBuild>[0]),
            u7l2: 0,
          },
          testOut: refsMinAppBuild(unit.testOut as Parameters<typeof refsMinAppBuild>[0]),
        },
      },
    };

    const contents = new Map<string, string>();
    const storage = {
      getItem: async (key: string) => contents.get(key) ?? null,
      setItem: async (key: string, value: string) => { contents.set(key, value); },
      removeItem: async (key: string) => { contents.delete(key); },
    };
    const fetch = jest.fn(async (url: string) => {
      if (url.endsWith('/manifest')) return response(200, JSON.stringify(manifest));
      const hash = url.split('/').pop()!.slice(0, -5);
      return response(200, packs.get(hash));
    });

    await createContentSync({
      baseUrl: 'http://gateway.test',
      storage,
      fetch,
      bundledVersion: 0,
      onRelease: applyContent,
    })();

    expect(getContentVersion()).toBe(99);
    expect(findLetter('l9001')?.traceGuide).toEqual(customLetter.traceGuide);

    // Released 1.1.0 (1_001_000) must hide custom trace lesson and testOut.
    setRuntimeAppBuild(1_001_000);
    expect(lessonSupported('u7l1')).toBe(false);
    expect(lessonSupported('u7l2')).toBe(true);
    expect(testOutSupported('u7')).toBe(false);
    expect(getCourseUnits()[0].hasTestOut).toBe(false);
    expect(nextLessonAfter({})?.id).toBe('u7l2');

    // New RN >= 1.1.1 (1_001_001) shows both custom trace lesson and testOut.
    setRuntimeAppBuild(RN_APP_BUILD);
    expect(lessonSupported('u7l1')).toBe(true);
    expect(testOutSupported('u7')).toBe(true);
    expect(getCourseUnits()[0].hasTestOut).toBe(true);
    expect(getCourseUnits()[0].lessons[0].questionCount).toBe(0);
    expect(nextLessonAfter({})?.id).toBe('u7l1');

    // Web dev (runtimeBuild 0) sees everything.
    setRuntimeAppBuild(0);
    expect(lessonSupported('u7l1')).toBe(true);
    expect(testOutSupported('u7')).toBe(true);
  });
});
