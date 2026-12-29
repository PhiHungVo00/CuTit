import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const OWNER_A = '11111111-1111-4111-8111-111111111111';
const OWNER_B = '22222222-2222-4222-8222-222222222222';
let mockOwner = OWNER_A;
const mockUserChanges = new Set<(event: { reason: string }) => void>();
const mockBeforeEnd = new Set<() => void>();
const mockLocked = new Set<() => void>();
const mockStorage = new Map<string, string>();
const mockRequest = jest.fn();
const mockFetch = jest.fn();
const mockToken = jest.fn();
const mockFinishSound = jest.fn();
jest.mock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: {
  getItem: async (key: string) => mockStorage.get(key) ?? null,
  setItem: async (key: string, value: string) => void mockStorage.set(key, value),
  removeItem: async (key: string) => void mockStorage.delete(key),
} }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: mockOwner, kind: 'account' }), blockedReason: () => null,
    getUserToken: (...args: unknown[]) => mockToken(...args),
    onUserChange: (fn: (event: { reason: string }) => void) => {
      mockUserChanges.add(fn); return () => mockUserChanges.delete(fn);
    },
    onBeforeEnd: (fn: () => void) => { mockBeforeEnd.add(fn); return () => mockBeforeEnd.delete(fn); },
  },
  onAccountLocked: (fn: () => void) => { mockLocked.add(fn); return () => mockLocked.delete(fn); },
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'), request: (...args: unknown[]) => mockRequest(...args),
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: 'vi', listening: true, speaking: true, haptics: false, sfx: false }),
  getDeviceSettings: () => ({ uiLanguage: 'vi', haptics: false, sfx: false }),
  useDeviceSettingsReady: () => true, useReduceMotion: () => true,
}));
jest.mock('../src/audio/playSample', () => ({
  getCachedSpeechPreferences: () => ({ dialect: 'north', speed: 1, voiceId: 'fixture' }),
  getSpeechPreferences: async () => ({ dialect: 'north', speed: 1, voiceId: 'fixture' }),
  subscribeSpeechPreferences: () => () => undefined, stopSample: jest.fn(), playSample: jest.fn(),
}));
jest.mock('../src/lesson/SessionRunner', () => ({ SessionRunner: 'UnrelatedObjectiveSessionRunner' }));
jest.mock('../src/lesson/BadgeNotice', () => ({ BadgeNotice: () => null }));
jest.mock('../src/lesson/EarnedMoment', () => ({ EarnedMoment: () => null, isFirstXpOfDay: () => false }));
jest.mock('../src/lesson/answerFeedback', () => ({
  ...jest.requireActual('../src/lesson/answerFeedback'),
  celebrateFinish: (...args: unknown[]) => mockFinishSound(...args),
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));

import { LessonScreen } from '../src/lesson/LessonScreen';
import { OfflineDialogueRunner } from '../src/lesson/OfflineDialogueRunner';
import { getCourse, findLesson, getContentSource, setContentSource } from '../../../packages/content/src/source';
import { getCourseUnits } from '../src/shell/courseData';
import { nextLessonAfter } from '../src/lesson/buildExercise';
import { getLearningState, waitForLearningHydration, resetLearningState, retryLearningSave, saveOnboarding, finishTestOut } from '../src/lesson/learningStore';

const STORE = 'cutit_rn_learning_v1';
const originalFetch = globalThis.fetch;
const cases = [
  { lesson: 'u1l5', scenario: 'sc5', choices: [1, 0, 1, 0] },
  { lesson: 'u2l5', scenario: 'sc6', choices: [2, 0, 1, 0] },
  { lesson: 'u3l5', scenario: 'sc7', choices: [1, 0, 1, 1] },
] as const;
let tree: ReactTestRenderer | undefined;
beforeEach(async () => {
  jest.clearAllMocks();
  mockOwner = OWNER_A;
  globalThis.fetch = mockFetch as unknown as typeof fetch;
  await waitForLearningHydration();
  await resetLearningState();
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); tree = undefined; });
  globalThis.fetch = originalFetch;
});
const byId = (id: string) => tree!.root.findAll(n => n.props.testID === id && typeof n.props.onPress === 'function')[0];
const renderedText = () => tree!.root.findAll(n => typeof n.type === 'string' && typeof n.props.children === 'string')
  .map(n => n.props.children).join('\n');
async function press(id: string, twice = false) {
  const handler = byId(id).props.onPress;
  await act(async () => { handler(); if (twice) handler(); });
}
async function choose(i: number) {
  await press(`dialogue-choice-${i}`);
  await press('dialogue-next', true);
}
async function mount(lessonId: string, expectRunner = true) {
  const onBack = jest.fn(), onOpen = jest.fn();
  await act(async () => { tree = create(<LessonScreen lessonId={lessonId} onBack={onBack} onOpen={onOpen} />); });
  if (expectRunner) {
    for (let i = 0; i < 30 && !tree!.root.findAllByType(OfflineDialogueRunner).length; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
    }
    expect(tree!.root.findAllByType(OfflineDialogueRunner)).toHaveLength(1);
  }
  return { onBack, onOpen };
}
async function finishObjectiveLesson(lessonId: string, onOpen: (route: string) => void, onBack = jest.fn()) {
  await act(async () => {
    const screen = <LessonScreen key={lessonId} lessonId={lessonId} onBack={onBack} onOpen={onOpen} />;
    if (tree) tree.update(screen);
    else tree = create(screen);
  });
  const objectiveRunners = () => tree!.root.findAll(n => String(n.type) === 'UnrelatedObjectiveSessionRunner');
  for (let i = 0; i < 30 && !objectiveRunners().length; i++) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  }
  expect(objectiveRunners()).toHaveLength(1);
  // Drive a local completion; the ordinary exercise engine has its own coverage.
  await act(async () => {
    objectiveRunners()[0]!.props.onFinish({
      total: 1, firstTryCorrect: 1, accuracy: 1, skipped: 0, pending: 0,
      pendingSpeak: 0, mistakes: [], weakTones: [],
    });
  });
  expect(tree!.root.findAllByProps({ testID: 'lesson-summary' }).length).toBeGreaterThan(0);
}

function noNetwork() {
  expect(mockRequest).not.toHaveBeenCalled();
  expect(mockFetch).not.toHaveBeenCalled();
  expect(mockToken).not.toHaveBeenCalled();
  expect(tree!.root.findAll(n => String(n.type) === 'UnrelatedObjectiveSessionRunner')).toHaveLength(0);
}

test.each(cases)('actual owned LessonScreen and local learning store record genuine reviewed $lesson once', async c => {
  await mount(c.lesson);
  expect(renderedText()).toContain(findLesson(c.lesson)!.lesson.title);
  expect(getLearningState().lessons[c.lesson]).toBeUndefined();
  for (const i of c.choices) await choose(i);
  expect(renderedText()).toContain('Hoàn thành tình huống!');
  expect(getLearningState().lessons[c.lesson]).toMatchObject({ times: 1, best: 1 });
  expect(getLearningState().lessonsDone).toBe(1);
  expect(Object.values(getLearningState().xpByDay).reduce((a,b)=>a+b,0)).toBe(25);
  expect(mockFinishSound).toHaveBeenCalledTimes(1);
  await retryLearningSave();
  expect(JSON.parse(mockStorage.get(STORE)!).lessons[c.lesson]).toMatchObject({ times: 1, best: 1 });
  await press('dialogue-summary', true);
  expect(tree!.root.findAllByType(OfflineDialogueRunner)).toHaveLength(0);
  expect(getLearningState().lessons[c.lesson]?.times).toBe(1);
  noNetwork();
});

test('retry earns nothing and separate explicit practice opens canonical RN roleplay route without lesson ID', async () => {
  const { onOpen } = await mount('u1l5');
  await choose(2);
  expect(renderedText()).toContain('Chưa xong, thử lại nhé');
  expect(getLearningState().lessons.u1l5).toBeUndefined();
  expect(getLearningState().lessonsDone).toBe(0);
  expect(mockFinishSound).not.toHaveBeenCalled();
  await press('dialogue-practice', true);
  expect(onOpen).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledWith('/nhap-vai?tinh-huong=sc5');
  expect(getLearningState().lessons.u1l5).toBeUndefined();
  noNetwork();
});

test('real owner scope invalidation while answer feedback is showing prevents late completion', async () => {
  const { onBack } = await mount('u1l5');
  for (const i of [1, 0, 1]) await choose(i);
  await press('dialogue-choice-0');
  const late = byId('dialogue-next').props.onPress;
  await act(async () => {
    mockOwner = OWNER_B;
    for (const changed of mockUserChanges) changed({ reason: 'account' });
    late();
  });
  expect(onBack).toHaveBeenCalledTimes(1);
  expect(getLearningState().lessons.u1l5).toBeUndefined();
  expect(getLearningState().lessonsDone).toBe(0);
  expect(mockFinishSound).not.toHaveBeenCalled();
  await retryLearningSave();
  expect(JSON.parse(mockStorage.get(STORE)!).lessons.u1l5).toBeUndefined();
  noNetwork();
});

test('unreviewed dialogue hidden in path/next/direct route while completed historical progress is retained', async () => {
  await mount('u1l5');
  for (const i of [1, 0, 1, 0]) await choose(i);
  expect(getLearningState().lessons.u1l5?.times).toBe(1);
  await act(async () => { tree?.unmount(); tree = undefined; });
  const original = getContentSource();
  try {
    setContentSource({ ...original, dialogues: original.dialogues.map(d => d.id === 'd-u1' ? { ...d, reviewed: false } : d) });
    const unit = getCourseUnits().find(u => u.id === 'u1')!;
    expect(unit.lessons.some(l => l.id === 'u1l5')).toBe(false);
    expect(unit.lessons.some(l => l.id === 'u1l1')).toBe(true);
    const allOtherDone = Object.fromEntries(getCourse().units.flatMap(u => u.lessons)
      .filter(l => l.id !== 'u1l5').map(l => [l.id, true]));
    expect(nextLessonAfter(allOtherDone)).toBeUndefined();
    const { onBack } = await mount('u1l5', false);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(tree!.toJSON()).toBeNull();
    expect(getLearningState().lessons.u1l5?.times).toBe(1);
    noNetwork();
  } finally { setContentSource(original); }
});

test.each([
  { situation: 'placement skipped the intro', current: 'u0al1', next: 'u1l1', skipIntro: true },
  { situation: 'completed a non-intro lesson', current: 'u1l1', next: 'u1l2' },
  { situation: 'passed chapter 1', current: 'u2l1', next: 'u2l2', passed: 'u1' },
])('lesson summary continues at the correct lesson after $situation', async ({ current, next, skipIntro, passed }) => {
  if (skipIntro) await saveOnboarding({ goal: 'fixture', nativeLang: 'en', dialect: 'north', level: 1, skipIntro: true });
  if (passed) finishTestOut(passed, true);
  const onOpen = jest.fn();

  await finishObjectiveLesson(current, onOpen);
  await press('lesson-summary-next');

  expect(onOpen).toHaveBeenCalledWith('/bai-hoc/' + next);
  noNetwork();
});

test('two ordinary lessons in sequence return directly to the study tab from the summary', async () => {
  const onOpen = jest.fn();
  const onBack = jest.fn();

  await finishObjectiveLesson('u0al1', onOpen, onBack);
  await press('lesson-summary-next');
  expect(onOpen).toHaveBeenLastCalledWith('/bai-hoc/u0al2');

  await finishObjectiveLesson('u0al2', onOpen, onBack);
  await press('lesson-summary-path');

  expect(onOpen.mock.calls).toEqual([['/bai-hoc/u0al2'], ['/']]);
  expect(onBack).not.toHaveBeenCalled();
  noNetwork();
});
