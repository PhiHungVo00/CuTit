import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { getCourse, lessonSupported } from '../src/lesson/contentData';
import { getContentVersion } from '../src/content/source';
import { withTeachCards } from '../src/lesson/buildExercise';
import { answerSession, currentEntry, startSession } from '../src/lesson/lessonSession';
import type { LearningState } from '../src/lesson/learningStore';

let mockLearning: LearningState;
const mockAlert = jest.fn();
let mockReady = true;
const mockSettleHomeFreezes = jest.fn<Promise<number>, []>(async () => 0);
let mockOwnerChange: (() => void) | undefined;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
    Image: 'Image', Modal: 'Modal', ScrollView: 'ScrollView', Text: 'Text', View: 'View',
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((value: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    StyleSheet: { create: <T,>(styles: T): T => styles, absoluteFill: {} },
  };
});
jest.mock('react-native-svg', () => ({
  __esModule: true, default: 'Svg', Circle: 'Circle', Line: 'Line', Path: 'Path',
}));
jest.mock('../src/i18n', () => ({ useUiLanguage: () => 'vi' }));
jest.mock('../src/i18n/messages', () => {
  const format = (key: string, params?: object) => params ? `${key}:${JSON.stringify(params)}` : key;
  return { shellMessages: { useT: () => format }, pathMessages: { useT: () => format } };
});
jest.mock('../src/i18n/lesson', () => {
  const format = (key: string, params?: object) => params ? `${key}:${JSON.stringify(params)}` : key;
  return { pathFullMessages: { useT: () => format } };
});
jest.mock('../src/sync/syncEngine', () => ({ settleHomeFreezes: () => mockSettleHomeFreezes() }));
jest.mock('../src/auth/session', () => ({ session: { onUserChange: (fn: () => void) => { mockOwnerChange = fn; return () => { if (mockOwnerChange === fn) mockOwnerChange = undefined; }; } } }));
jest.mock('../src/lesson/BadgeNotice', () => ({ BadgeNotice: () => null }));
jest.mock('../src/shell/BubbleIntro', () => ({ BubbleIntro: () => null }));
jest.mock('../src/lesson/learningStore', () => ({
  dayKey: () => '2026-12-28', getDueCards: () => [], useLearningState: () => mockLearning, useLearningReady: () => mockReady,
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ dailyGoal: 10 }), useReduceMotion: () => true,
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon' }));
jest.mock('../src/more/DailyGoalPage', () => ({
  DailyGoalPage: ({ onBack }: { onBack(): void }) => require('react').createElement('Pressable', {
    testID: 'goal-fixture-back', onPress: onBack,
  }),
}));

import { HomeScreen, homeLessonState, homeResume } from '../src/screens/HomeScreen';

const course = getCourse();
const starters = course.units[0]!.lessons.filter(lesson => lessonSupported(lesson.id));
const allLessons = course.units.flatMap(unit => unit.lessons).filter(lesson => lessonSupported(lesson.id));
const record = { best: 1, times: 1, at: '2026-12-28T00:00:00Z' };

function render(open = jest.fn()) {
  let tree!: ReactTestRenderer;
  act(() => { tree = create(<HomeScreen onOpenRoute={open} />); });
  const press = (testID: string) => {
    const node = tree.root.findAllByType('Pressable' as never).find(n => n.props.testID === testID);
    expect(node).toBeDefined();
    act(() => node!.props.onPress());
  };
  const pressLabel = (label: string) => {
    const node = tree.root.findAllByType('Pressable' as never).find(n => n.props.accessibilityLabel === label);
    expect(node).toBeDefined();
    act(() => node!.props.onPress());
  };
  const texts = () => tree.root.findAllByType('Text' as never)
    .map(node => node.children.filter(c => typeof c === 'string').join(''));
  return { tree, press, pressLabel, texts, open };
}

beforeEach(() => {
  mockLearning = { lessons: {}, testedOut: {}, drafts: {}, studySecondsByDay: {}, srs: {} } as LearningState;
  mockAlert.mockClear();
  mockReady = true; mockSettleHomeFreezes.mockReset().mockResolvedValue(0); mockOwnerChange = undefined;
});

test('real completion outranks a chapter pass; pass never invents completed lessons', () => {
  const unit = course.units[0]!;
  const a = starters[0]!, b = starters[1]!;
  mockLearning.lessons[a.id] = record;
  mockLearning.testedOut[unit.id] = record.at;
  expect(homeLessonState(mockLearning, unit.id, a.id, b.id)).toBe('done');
  expect(homeLessonState(mockLearning, unit.id, b.id, b.id)).toBe('skipped');
  const { tree, press, texts, open } = render();
  press('home-chapter-picker');
  press(`home-chapter-${unit.id}`);
  expect(tree.root.findAllByProps({ testID: `home-stop-${a.id}-done` }).length).toBeGreaterThan(0);
  expect(tree.root.findAllByProps({ testID: `home-stop-${b.id}-skipped` }).length).toBeGreaterThan(0);
  expect(texts()).toContain('unitPassed');
  expect(texts()).toContain('rewardReady');
  press(`home-stop-${b.id}-skipped`);
  expect(open).toHaveBeenCalledWith(`/bai-hoc/${b.id}`);
  expect(mockAlert).not.toHaveBeenCalled();
  expect(Object.keys(mockLearning.lessons)).toEqual([a.id]);
});

test('resume counter is derived from real queue; stale or changed content hides the resume', () => {
  const lesson = starters[0]!;
  let draft = startSession(withTeachCards(lesson));
  while (currentEntry(draft)?.ref.type === 'teach') {
    draft = answerSession(draft, { key: currentEntry(draft)!.key, correct: true, skipped: false });
  }
  draft = answerSession(draft, { key: currentEntry(draft)!.key, correct: true, skipped: false });
  mockLearning.drafts[lesson.id] = { ...draft, contentVersion: getContentVersion() };
  expect(homeResume(mockLearning, lesson.id)).toMatchObject({ done: 1, pending: 0, tracing: false });
  const { tree, press, texts, open } = render();
  expect(texts()).toContain('resumeLesson');
  expect(tree.root.findAllByProps({ testID: 'home-mission-resume' }).length).toBeGreaterThan(0);
  press('start-first-lesson');
  expect(open).toHaveBeenCalledWith(`/bai-hoc/${lesson.id}`);
  mockLearning.drafts[lesson.id] = { ...draft, contentVersion: getContentVersion() + 1 };
  expect(homeResume(mockLearning, lesson.id)).toBeUndefined();
  mockLearning.drafts[lesson.id] = { ...draft, contentVersion: getContentVersion(),
    queue: [{ ...draft.queue[0]!, key: 'stale-content' }, ...draft.queue.slice(1)] };
  expect(homeResume(mockLearning, lesson.id)).toBeUndefined();
});

test('listening item actually deferred is reported pending; traced letters are counted separately', () => {
  const listening = allLessons.find(l => l.exercises.some(ref => ref.type === 'listen' || ref.type === 'listenPick'))!;
  let draft = startSession(withTeachCards(listening));
  while (currentEntry(draft)?.ref.type !== 'listen' && currentEntry(draft)?.ref.type !== 'listenPick') {
    const entry = currentEntry(draft)!;
    draft = answerSession(draft, { key: entry.key, correct: true, skipped: false });
  }
  draft = answerSession(draft, { key: currentEntry(draft)!.key, correct: false, skipped: true, hold: 'listen' });
  mockLearning.drafts[listening.id] = { ...draft, contentVersion: getContentVersion() };
  expect(homeResume(mockLearning, listening.id)?.pending).toBe(1);
  const tracing = allLessons.find(l => l.exercises.length > 1 && l.exercises.every(ref => ref.type === 'trace'))!;
  let trace = startSession(withTeachCards(tracing));
  trace = answerSession(trace, { key: currentEntry(trace)!.key, correct: true, skipped: false });
  mockLearning.drafts[tracing.id] = { ...trace, contentVersion: getContentVersion() };
  expect(homeResume(mockLearning, tracing.id)).toEqual({ done: 1, total: tracing.exercises.length, pending: 0, tracing: true });
});

test('traceLetter-only lesson counts letters/marks and reports tracing resume', () => {
  const first = starters[0]!;
  const origExercises = first.exercises;
  first.exercises = [
    { type: 'traceLetter', letter: 'l9001' },
    { type: 'traceLetter', letter: 'l9002' },
  ];
  try {
    let trace = startSession(withTeachCards(first));
    trace = answerSession(trace, { key: currentEntry(trace)!.key, correct: true, skipped: false });
    mockLearning.drafts[first.id] = { ...trace, contentVersion: getContentVersion() };
    expect(homeResume(mockLearning, first.id)).toEqual({ done: 1, total: 2, pending: 0, tracing: true });
    const { texts } = render();
    expect(texts()).toContain('CHẶNG 01 · 2 CHỮ/DẤU');
    expect(texts()).toContain('Đang làm dở: xong 1/2 chữ/dấu');
  } finally {
    first.exercises = origExercises;
  }
});

test('chapter sheet lists every chapter like Web and closes after a pick; a later lesson asks first', () => {
  const { tree, press, open } = render();
  expect(tree.root.findAllByProps({ testID: 'home-chapters-sheet' })).toHaveLength(0);
  press('home-chapter-picker');
  const rows = tree.root.findAllByType('Pressable' as never).filter(node => /^home-chapter-u/.test(node.props.testID ?? ''));
  expect(rows).toHaveLength(course.units.filter(unit => unit.lessons.some(lesson => lessonSupported(lesson.id))).length);
  const first = rows.find(node => node.props.testID === `home-chapter-${course.units[0]!.id}`)!;
  expect(first.props.accessibilityLabel).toContain('currentChapter');
  press(`home-chapter-${course.units[0]!.id}`);
  expect(tree.root.findAllByProps({ testID: 'home-chapters-sheet' })).toHaveLength(0);

  const later = starters[1]!;
  press(`home-stop-${later.id}-open`);
  expect(open).not.toHaveBeenCalled();
  press('early-lesson-later');
  expect(tree.root.findAllByProps({ testID: 'early-lesson' })).toHaveLength(0);
  press(`home-stop-${later.id}-open`);
  press('early-lesson-start');
  expect(open).toHaveBeenCalledWith(`/bai-hoc/${later.id}`);
  expect(mockAlert).not.toHaveBeenCalled();
});

test('More is an overlay; goal back reopens menu; progress and placement keep real routes', () => {
  const { tree, press, pressLabel, open } = render();
  press('home-more-open');
  expect(tree.root.findAllByProps({ testID: 'home-more-sheet' }).length).toBeGreaterThan(0);
  expect(open).not.toHaveBeenCalled();
  pressLabel('badgesShortcut');
  expect(tree.root.findAllByProps({ testID: 'home-more-sheet' })).toHaveLength(0);
  press('goal-fixture-back');
  expect(tree.root.findAllByProps({ testID: 'home-more-sheet' }).length).toBeGreaterThan(0);
  pressLabel('progressShortcut');
  expect(open).toHaveBeenLastCalledWith('/tien-do');
  expect(tree.root.findAllByProps({ testID: 'home-more-sheet' })).toHaveLength(0);
  press('home-more-open');
  pressLabel('pathPlacement');
  expect(open).toHaveBeenLastCalledWith('/bat-dau');
});

test.each(['#ct-week-sum', '#ct-goal', '#ct-reminder'])('hộp mục tiêu mở lại với cùng %s trên màn Học', hash => {
  const { tree, press } = render();
  const onGoalDismissed = jest.fn();
  for (let visit = 0; visit < 2; visit += 1) {
    act(() => tree.update(<HomeScreen hash={hash} onGoalDismissed={onGoalDismissed} />));
    expect(tree.root.findByProps({ testID: 'goal-fixture-back' })).toBeTruthy();
    press('goal-fixture-back');
    expect(onGoalDismissed).toHaveBeenCalledTimes(visit + 1);
    act(() => tree.update(<HomeScreen onGoalDismissed={onGoalDismissed} />));
    expect(tree.root.findAllByProps({ testID: 'goal-fixture-back' })).toHaveLength(0);
  }
  act(() => tree.unmount());
});


test('valid hydration triggers genuine freeze notice once and revokes it on owner change', async () => {
  mockReady = false;
  const { tree } = render();
  expect(mockSettleHomeFreezes).not.toHaveBeenCalled();
  mockReady = true;
  mockSettleHomeFreezes.mockResolvedValueOnce(1);
  await act(async () => { tree.update(<HomeScreen onOpenRoute={jest.fn()} />); });
  expect(mockSettleHomeFreezes).toHaveBeenCalledTimes(1);
  expect(tree.root.findByProps({testID:'home-freeze-used'}).children.join('')).toContain('freezeUsed:{"n":1}');
  act(() => mockOwnerChange?.());
  expect(tree.root.findAllByProps({testID:'home-freeze-used'})).toHaveLength(0);
  act(() => tree.unmount());
});
