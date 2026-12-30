import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AppStateStatus } from 'react-native';
import type { LearningState, SrsCard } from '../src/lesson/learningStore';

const mockStorage = new Map<string, string>();
let mockLang: 'vi' | 'en' = 'vi';
let mockAppState: AppStateStatus = 'active';
const mockAppListeners = new Set<(state: AppStateStatus) => void>();
const mockUserListeners = new Set<(event: { reason: string; userId: string | null; deletedOwnerId?:string }) => void>();
const mockBeforeEnd = new Set<() => Promise<void>>();
const mockLocked = new Set<() => void>();
let mockOwner: string | null = null;
const mockPlaySample = jest.fn(async () => undefined);

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
    removeItem: async (key: string) => { mockStorage.delete(key); },
  },
}));
jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    AppState: {
      get currentState() { return mockAppState; },
      addEventListener: (_: string, cb: (state: AppStateStatus) => void) => {
        mockAppListeners.add(cb);
        return { remove: () => mockAppListeners.delete(cb) };
      },
    },
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    Text: 'Text', View: 'View', ScrollView: 'ScrollView', Image: 'Image',
    StyleSheet: { create: <T,>(styles: T): T => styles },
    Platform: { OS: 'android' }, NativeModules: {}, Vibration: { vibrate: jest.fn() },
  };
});
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang }),
  getDeviceSettings: () => ({ uiLanguage: mockLang }),
}));
jest.mock('../src/more/MoreParts', () => {
  const { createElement } = require('react');
  return {
    MoreZoneHeader: ({ right, ...props }: { right: React.ReactNode }) => createElement('Header', props, right),
    MoreBackButton: 'Pressable', MoreStreakPill: 'Streak',
  };
});
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => mockOwner ? { userId: mockOwner } : null,
    onUserChange: (cb: (event: { reason: string; userId: string | null; deletedOwnerId?:string }) => void) => {
      mockUserListeners.add(cb);
      return () => mockUserListeners.delete(cb);
    },
    onBeforeEnd: (cb: () => Promise<void>) => {
      mockBeforeEnd.add(cb);
      return () => mockBeforeEnd.delete(cb);
    },
  },
  onAccountLocked: (cb: () => void) => {
    mockLocked.add(cb);
    return () => mockLocked.delete(cb);
  },
}));
jest.mock('../src/audio/playSample', () => ({ playSample: (...args: unknown[]) => mockPlaySample(...args as []), stopSample: jest.fn() }));

import { View } from 'react-native';
import {
  applySyncedLearningState, dayKey, getLearningState, resetLearningState, retryLearningSave, waitForLearningHydration,
} from '../src/lesson/learningStore';
import { useStudyTimer } from '../src/lesson/useStudyTimer';
import { DrillSubScreen, drillFromKey, drillPlanFromLearning, generateSession } from '../src/more/DrillSubScreen';
import { DIALECT_DICTIONARY } from '../src/more/practiceData';
import { practiceMessages } from '../src/i18n/lesson';

const startDate = new Date(2026, 11, 28, 12, 0);
const today = dayKey(startDate);
const t = practiceMessages.t;
const validKeys = DIALECT_DICTIONARY.filter(e => e.north !== e.south).slice(0, 16).map(e => `dialect:${e.id}:south`);
let tree: ReactTestRenderer | undefined;

function card(key: string, at: number): SrsCard {
  return { itemRef: `drill:${key}`, front: 'Test due card', back: 'Test answer', source: 'drill',
    ease: 250, intervalDays: 1, repetitions: 1, dueAt: new Date(at).toISOString() };
}
function fixtureCards(keys: readonly string[]): Record<string, SrsCard> {
  return Object.fromEntries(keys.map((key, i) => {
    const c = card(key, startDate.getTime() - 100_000 + i * 1000);
    return [c.itemRef, c];
  }));
}
async function seedState(keys: readonly string[]) {
  await applySyncedLearningState(s => ({
    ...s,
    onboarding: { goal: 'test', nativeLang: 'en', dialect: 'north', level: 3, skipIntro: false },
    xpByDay: { '2026-12-26': 20 },
    frozenDays: ['2026-12-27'],
    srs: fixtureCards(keys),
  }));
}

function Harness({ show }: { show: boolean }) {
  const touch = useStudyTimer();
  return <View testID="general" onTouchStart={touch}>
    {show && <DrillSubScreen onBack={() => undefined} open={() => undefined} />}
  </View>;
}
function button(id: string) {
  return tree!.root.findAllByType('Pressable' as never).find(n => n.props.testID === id)!;
}
function choiceButtons() {
  return tree!.root.findAllByType('Pressable' as never).filter(n => n.props.testID?.startsWith('drill-choice-'));
}
function studySeconds() { return getLearningState().studySecondsByDay[today] ?? 0; }
function stateChange(next: AppStateStatus) {
  mockAppState = next;
  mockAppListeners.forEach(fn => fn(next));
}
async function advance(ms: number) {
  await act(async () => { jest.advanceTimersByTime(ms); });
}
async function update(show: boolean) { await act(async () => { tree!.update(<Harness show={show} />); }); }
async function answer(key: string, correct: boolean) {
  const d = drillFromKey(key, 3, 17, t, 'vi');
  if (!d || !('answer' in d)) throw new Error('Expected deterministic choice question');
  const options = choiceButtons();
  expect(options).toHaveLength(4);
  const option = options.find(n => {
    const label = n.findAllByType('Text' as never).at(-1)?.props.children;
    return correct ? label === d.answer : label !== d.answer;
  });
  expect(option).toBeDefined();
  await act(async () => { option!.props.onPress(); });
  const next = button('drill-next').props.onPress;
  await act(async () => { next(); next(); });
  return next as () => void;
}

beforeEach(async () => {
  jest.useFakeTimers();
  jest.setSystemTime(startDate);
  mockLang = 'vi';
  mockOwner = null;
  mockAppState = 'active';
  await waitForLearningHydration();
  await resetLearningState();
});
afterEach(async () => {
  if (tree) await act(async () => { tree!.unmount(); });
  tree = undefined;
  await retryLearningSave();
  expect(mockAppListeners.size).toBe(0);
  expect(mockUserListeners.size).toBe(0);
  expect(mockBeforeEnd.size).toBe(0);
  expect(mockLocked.size).toBe(0);
  jest.useRealTimers();
});

test('real due queue uses learner level, oldest due drill cards only; seed stable and invalid cards ignored', async () => {
  await seedState(validKeys.slice(0, 3));
  await applySyncedLearningState(s => ({
    ...s,
    srs: { ...s.srs, 'not-drill': { ...card('unused', 0), itemRef: 'not-drill' },
      'drill:bad': card('bad', 0),
      [`drill:${validKeys[3]}`]: card(validKeys[3], startDate.getTime() + 1000) },
  }));
  const plan = drillPlanFromLearning(getLearningState(), 513);
  expect(plan.level).toBe(3);
  expect(plan.dueKeys).toEqual(['bad', ...validKeys.slice(0, 3)]);
  const result = generateSession(513, plan.level, 8, t, 'vi', plan.dueKeys);
  expect(result.slice(0, 3).map(d => d.key)).toEqual(validKeys.slice(0, 3));
  expect(result).toEqual(generateSession(513, plan.level, 8, t, 'vi', plan.dueKeys));
  expect(new Set(result.map(d => d.key)).size).toBe(8);
  for (const drill of result) if ('answer' in drill) {
    expect(drill.options).toContain(drill.answer);
    expect(new Set(drill.options).size).toBe(drill.options.length);
  }
  const low = generateSession(513, 1, 8, t, 'vi', plan.dueKeys);
  expect('options' in low[0] && low[0].options).toHaveLength(3);
  expect('options' in result[0] && result[0].options).toHaveLength(4);
});

test('all existing drill types can restore valid stored keys with real answers; invalid keys fail closed', () => {
  const generated = generateSession(1259, 3, 8, t, 'vi');
  expect(new Set(generated.map(d => d.type)).size).toBe(5);
  for (const old of generated) {
    const restored = drillFromKey(old.key, 3, 77, t, 'vi');
    expect(restored?.key).toBe(old.key);
    if ('answer' in old && restored && 'answer' in restored) {
      expect(restored.answer).toBe(old.answer);
      expect(restored.options).toContain(old.answer);
    } else if ('text' in old && restored && 'text' in restored) {
      expect(restored.text).toBe(old.text);
    } else if ('pairs' in old && restored && 'pairs' in restored) {
      expect(restored.pairs).toEqual(expect.arrayContaining(old.pairs));
      expect(new Set(restored.pairs.map(p => p.right)).size).toBe(restored.pairs.length);
    }
  }
  for (const key of ['not-a-drill','fill:missing:99','fill:s1:01','dialect:missing:south','dialect:d1:north','listen:tone:fake','match:d1-d1','repeat:missing']) {
    expect(drillFromKey(key, 3, 1, t, 'vi')).toBeNull();
  }
});

test('completed real UI session adds foreground seconds only once, old callbacks fail, new session takes fresh due queue', async () => {
  expect(validKeys).toHaveLength(16);
  await seedState(validKeys);
  await act(async () => { tree = create(<Harness show={false} />); });
  await act(async () => { tree!.root.findByProps({ testID: 'general' }).props.onTouchStart(); });
  await advance(4000);
  await update(true);
  expect(studySeconds()).toBe(4); // prior general time flushed (not lost)
  expect(tree!.root.findByType('Streak' as never).props.days).toBe(2); // XP + freeze, not minutes
  let stale: (() => void) | undefined;
  for (let i = 0; i < 8; i++) {
    await advance(1000);
    const next = await answer(validKeys[i], i !== 0);
    if (i === 0) stale = next;
    if (i === 1) {
      await act(async () => { stale!(); stateChange('background'); });
      await advance(35_000);
      await act(async () => { stateChange('active'); });
    }
  }
  expect(getLearningState().attempts.map(a => a.itemRef)).toEqual(validKeys.slice(0, 8).map(k => 'drill:' + k));
  expect(getLearningState().attempts[0].correct).toBe(false);
  expect(getLearningState().attempts.slice(1).every(a => a.correct)).toBe(true);
  expect(studySeconds()).toBe(12); // exactly 4 prior + 8 foreground; background excluded
  expect(getLearningState().xpByDay).toEqual({ '2026-12-26': 20 });
  expect(button('drill-new-session')).toBeDefined();
  await act(async () => stale!());
  await advance(40_000);
  expect(studySeconds()).toBe(12); // no idle/double charge on the result screen
  const newSession = button('drill-new-session').props.onPress;
  await act(async () => { newSession(); newSession(); });
  for (let i = 8; i < 16; i++) {
    await advance(2000);
    await answer(validKeys[i], true);
  }
  expect(getLearningState().attempts.map(a => a.itemRef)).toEqual(validKeys.map(k => 'drill:' + k));
  expect(studySeconds()).toBe(28);
  await retryLearningSave();
  expect(JSON.parse(mockStorage.get('cutit_rn_learning_v1')!).studySecondsByDay[today]).toBe(28);
});

test('abandoned session never credits time; global tracking resumes correctly and stale callback after unmount cannot record', async () => {
  await seedState(validKeys);
  await act(async () => { tree = create(<Harness show={false} />); });
  await act(async () => tree!.root.findByProps({ testID: 'general' }).props.onTouchStart());
  await advance(2000);
  await update(true);
  expect(studySeconds()).toBe(2);
  await advance(3000);
  const stale = await answer(validKeys[0], true);
  await advance(20_000);
  await update(false);
  await act(async () => stale());
  expect(studySeconds()).toBe(2);
  expect(getLearningState().attempts).toHaveLength(1);
  await act(async () => tree!.root.findByProps({ testID: 'general' }).props.onTouchStart());
  await advance(6000);
  await act(async () => stateChange('background'));
  expect(studySeconds()).toBe(8);
  await advance(60_000);
  expect(studySeconds()).toBe(8);
});

test('completion without any positive elapsed time never fabricates a minute; invalid old callback after deletion cannot write', async () => {
  await seedState(validKeys);
  await act(async () => { tree = create(<Harness show />); });
  for (let i = 0; i < 8; i++) await answer(validKeys[i], true);
  expect(studySeconds()).toBe(0);
  await act(async () => button('drill-new-session').props.onPress());
  await advance(1000);
  await act(async () => { choiceButtons()[0].props.onPress(); });
  const next = button('drill-next').props.onPress;
  const count = getLearningState().attempts.length;
  await act(async () => mockUserListeners.forEach(cb => cb({ reason: 'remote-deleted', userId: null })));
  await act(async () => next());
  expect(getLearningState().attempts).toHaveLength(count);
  expect(studySeconds()).toBe(0);
});

test('clock caps unattended foreground, rejects inactive answers and uses monotonic elapsed rather than wall time', async () => {
  await seedState(validKeys);
  await act(async () => { tree = create(<Harness show />); });
  await advance(180_000); // idle cap is 120 seconds
  await act(async () => { choiceButtons()[0].props.onPress(); });
  const next = button('drill-next').props.onPress;
  await act(async () => { stateChange('background'); next(); });
  expect(getLearningState().attempts).toHaveLength(0);
  await advance(30_000);
  await act(async () => { stateChange('active'); next(); });
  // A wall-clock correction within today must not add synthetic study seconds.
  jest.setSystemTime(new Date(2026, 11, 28, 16, 0));
  for (let i = 1; i < 8; i++) await answer(validKeys[i], true);
  expect(studySeconds()).toBe(120);
});

test('known same owner can upgrade and change password; different owner cannot finish or restart old mounted drill', async () => {
  mockOwner = 'learner-a';
  await seedState(validKeys);
  await act(async () => { tree = create(<Harness show />); });
  await act(async () => mockUserListeners.forEach(cb => cb({ reason: 'signed-in', userId: 'learner-a' })));
  await advance(1000);
  await answer(validKeys[0], true);
  await act(async () => mockUserListeners.forEach(cb => cb({ reason: 'password-changed', userId: 'learner-a' })));
  for (let i = 1; i < 8; i++) {
    await advance(1000);
    await answer(validKeys[i], true);
  }
  expect(studySeconds()).toBe(8);
  await act(async () => button('drill-new-session').props.onPress());
  await advance(1000);
  await act(async () => choiceButtons()[0].props.onPress());
  const next = button('drill-next').props.onPress;
  mockOwner = 'learner-b';
  await act(async () => mockUserListeners.forEach(cb => cb({ reason: 'signed-in', userId: 'learner-b' })));
  await act(async () => next());
  expect(getLearningState().attempts).toHaveLength(8);
  expect(studySeconds()).toBe(8);
});

test.each(['signed-out', 'merged-elsewhere', 'merged', 'pending-deletion', 'recovered', 'unknown-guest', 'lock', 'beforeEnd'])(
  'invalidates the old mounted drill on %s without credit to another owner',
  async boundary => {
    mockOwner = boundary === 'unknown-guest' ? null : 'learner-a';
    await seedState(validKeys);
    await act(async () => { tree = create(<Harness show />); });
    for (let i = 0; i < 7; i++) {
      await advance(500);
      await answer(validKeys[i], true);
    }
    await advance(500);
    await act(async () => choiceButtons()[0].props.onPress());
    const next = button('drill-next').props.onPress;
    await act(async () => {
      if (boundary === 'lock') mockLocked.forEach(cb => cb());
      else if (boundary === 'beforeEnd') await Promise.all([...mockBeforeEnd].map(cb => cb()));
      else mockUserListeners.forEach(cb => cb({
        reason: boundary === 'unknown-guest' ? 'guest' : boundary,
        userId: ['signed-out', 'merged-elsewhere'].includes(boundary) ? null : boundary === 'pending-deletion' || boundary === 'merged' ? 'learner-a' : 'learner-b',
      }));
    });
    await act(async () => next());
    expect(getLearningState().attempts).toHaveLength(7);
    expect(studySeconds()).toBe(0);
  },
);

test('general timer stops immediately only for actual matching confirmed deletion owner',async()=>{
 mockOwner='learner-a';await act(async()=>{tree=create(<Harness show={false}/>);});
 await act(async()=>tree!.root.findByProps({testID:'general'}).props.onTouchStart());
 await advance(5000);
 await act(async()=>mockUserListeners.forEach(cb=>cb({reason:'deletion-confirmed',userId:null,deletedOwnerId:'learner-b'})));
 await advance(10000);expect(studySeconds()).toBe(15);
 await act(async()=>tree!.root.findByProps({testID:'general'}).props.onTouchStart());
 await advance(5000);
 await act(async()=>mockUserListeners.forEach(cb=>cb({reason:'deletion-confirmed',userId:null,deletedOwnerId:'learner-a'})));
 await advance(10000);expect(studySeconds()).toBe(15);
});
test('actual same owner preliminary deletion invalidates old mounted Drill before final cleanup',async()=>{
 mockOwner='learner-a';await seedState(validKeys);
 await act(async()=>{tree=create(<Harness show/>);});
 await advance(1000);await act(async()=>choiceButtons()[0].props.onPress());
 const next=button('drill-next').props.onPress;
 await act(async()=>mockUserListeners.forEach(cb=>cb({reason:'deletion-confirmed',userId:null,deletedOwnerId:'learner-a'})));
 await act(async()=>next());expect(getLearningState().attempts).toHaveLength(0);expect(studySeconds()).toBe(0);
});
