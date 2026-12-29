let mockUiLanguage: 'vi' | 'en' = 'vi';
const mockStorage = new Map<string, string>();
type OwnerEvent = { reason: string; userId: string | null };
let mockOwner: string | null = 'owner-A';
let mockBlocked: string | null = null;
let mockDeleting = false;
const mockOwnerEvents = new Set<(event: OwnerEvent) => void>();
const mockBeforeEnd = new Set<() => Promise<void>>();
const mockLocked = new Set<() => void>();
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => mockOwner ? { userId: mockOwner } : null,
    blockedReason: () => mockBlocked,
    onUserChange: (cb: (event: OwnerEvent) => void) => { mockOwnerEvents.add(cb); return () => mockOwnerEvents.delete(cb); },
    onBeforeEnd: (cb: () => Promise<void>) => { mockBeforeEnd.add(cb); return () => mockBeforeEnd.delete(cb); },
  },
  onAccountLocked: (cb: () => void) => { mockLocked.add(cb); return () => mockLocked.delete(cb); },
}));
jest.mock('../src/auth/deleteAccount', () => ({ isDeletingAccount: () => mockDeleting }));

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStorage.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStorage.set(key, value); },
    removeItem: async (key: string) => { mockStorage.delete(key); },
  },
}));

jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage, listening: true, speaking: true, haptics: false }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  updateDeviceSettings: async (patch: { uiLanguage?: 'vi' | 'en' }) => {
    if (patch.uiLanguage) mockUiLanguage = patch.uiLanguage;
  },
  useDeviceSettingsReady: () => true,
  useReduceMotion: () => true,
}));

// No microphone/TTS/network in a UI/store regression. Keep the real CardReview and learningStore.
jest.mock('../src/audio/playSample', () => ({
  playSample: jest.fn(async () => undefined),
  stopSample: jest.fn(),
}));
jest.mock('../src/lesson/SessionRunner', () => ({ SessionRunner: () => null }));
jest.mock('../src/lesson/DailyQuestReview', () => ({
  DAILY_QUEST_PREVIEW: false,
  DailyQuestPanel: () => null,
}));

import React from 'react';
import ReactTestRenderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { ProgressSubScreen } from '../src/more/ProgressSubScreen';
import { CardReview } from '../src/lesson/ReviewScreen';
import { playSample, stopSample } from '../src/audio/playSample';
import { calculateSM2 } from '@vietlearning/shared';
import {
  addCard,
  addStudySeconds,
  dayKey,
  getDueCards,
  getLearningState,
  recordLearningAttempt,
  resetLearningState,
  reviewCard,
  saveOnboarding,
  waitForLearningHydration,
} from '../src/lesson/learningStore';

let mounted: ReactTestRenderer.ReactTestRenderer[] = [];

beforeEach(async () => {
  mockUiLanguage = 'vi';
  mockOwner = 'owner-A'; mockBlocked = null; mockDeleting = false;
  mockOwnerEvents.clear(); mockBeforeEnd.clear(); mockLocked.clear(); jest.clearAllMocks();
  mounted = [];
  await waitForLearningHydration();
  await resetLearningState();
});

afterEach(async () => {
  await act(async () => {
    for (const tree of mounted) tree.unmount();
    await Promise.resolve();
  });
});

function render() {
  const open = jest.fn();
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(<ProgressSubScreen open={open} onBack={() => undefined} />);
  });
  mounted.push(tree);
  return { tree, open };
}

function text(node: ReactTestInstance): string {
  return node.children.map(child => typeof child === 'string' ? child : text(child)).join('');
}

function visibleText(tree: ReactTestRenderer.ReactTestRenderer) {
  return text(tree.root);
}

function byId(tree: ReactTestRenderer.ReactTestRenderer, id: string) {
  return tree.root.findAllByProps({ testID: id });
}

function pressId(tree: ReactTestRenderer.ReactTestRenderer, id: string) {
  const target = byId(tree, id).find(node => typeof node.props.onPress === 'function');
  expect(target).toBeDefined();
  act(() => target!.props.onPress());
}

function pressText(tree: ReactTestRenderer.ReactTestRenderer, label: string) {
  const target = tree.root.findAll(node => typeof node.props.onPress === 'function' && text(node) === label)[0];
  expect(target).toBeDefined();
  act(() => target.props.onPress());
}

function addTestCard(id: string, at = new Date()) {
  addCard({ itemRef: id, front: `Từ thử ${id}`, back: `Nghĩa thử ${id}`, source: 'drill' }, at);
}

it('new learner uses the actual empty route and no fake stats or XP', () => {
  const { tree, open } = render();
  expect(visibleText(tree)).toContain('Chưa có thẻ nào');
  expect(visibleText(tree)).toContain('Chưa có phút học nào');
  expect(visibleText(tree)).toContain('Làm vài bài luyện tập để xem thống kê');
  expect(byId(tree, 'progress-review-due')).toHaveLength(0);
  expect(byId(tree, 'progress-week-empty').length).toBeGreaterThan(0);
  pressId(tree, 'progress-go-practice');
  expect(open).toHaveBeenCalledWith('/luyen-tap-chung');
  pressId(tree, 'progress-placement');
  expect(open).toHaveBeenLastCalledWith('/bat-dau');
  expect(getLearningState().xpByDay).toEqual({});
});

it('future cards show real all-reviewed and earliest next due, not a review CTA', () => {
  const now = new Date();
  addTestCard('earlier');
  reviewCard('earlier', 5, now);
  addTestCard('later', new Date(now.getTime() + 7 * 86_400_000));
  const { tree, open } = render();
  const allDone = byId(tree, 'progress-srs-all-done').find(node => typeof node.props.children !== 'undefined');
  expect(allDone).toBeDefined();
  expect(visibleText(tree)).toContain('Đã ôn hết 2 thẻ.');
  expect(visibleText(tree)).toContain('Thẻ tiếp theo đến hạn ngày mai.');
  expect(byId(tree, 'progress-review-due')).toHaveLength(0);
  expect(byId(tree, 'progress-go-practice')).toHaveLength(0);
  expect(open).not.toHaveBeenCalled();
  expect(getDueCards(getLearningState().srs)).toHaveLength(0);
});

it('direct review uses a fixed first 20 actual due cards, reschedules them, and never awards extra XP', () => {
  const past = Date.now() - 86_400_000;
  for (let i = 0; i < 23; i++) addTestCard(`c${i}`, new Date(past + i * 1000));
  const beforeXp = { ...getLearningState().xpByDay };
  const { tree, open } = render();
  expect(visibleText(tree)).toContain('Ôn 20 thẻ');
  pressId(tree, 'progress-review-due');
  expect(open).not.toHaveBeenCalled();
  expect(byId(tree, 'progress-review-scroll').length).toBeGreaterThan(0);
  expect(visibleText(tree)).toContain('Thẻ 1/20');
  expect(visibleText(tree)).toContain('Từ thử c0');
  for (let i = 0; i < 20; i++) {
    expect(visibleText(tree)).toContain(`Thẻ ${i + 1}/20`);
    pressText(tree, 'Lật thẻ');
    expect(visibleText(tree)).toContain(`Nghĩa thử c${i}`);
    pressText(tree, 'Nhớ');
  }
  expect(visibleText(tree)).toContain('Ôn xong! Nhớ 20/20 thẻ');
  expect(visibleText(tree)).not.toContain('+0 XP');
  expect(getLearningState().xpByDay).toEqual(beforeXp);
  const remaining = getDueCards(getLearningState().srs).map(card => card.itemRef);
  expect(remaining).toEqual(['c20', 'c21', 'c22']);
  pressText(tree, 'Xong');
  expect(byId(tree, 'progress-scroll').length).toBeGreaterThan(0);
  expect(visibleText(tree)).toContain('Ôn 3 thẻ');
});

it('raw seconds control the empty/chart state, and aggregate once before rounding like Web #487', () => {
  const now = new Date();
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
  addStudySeconds(20, today);
  const { tree } = render();
  expect(visibleText(tree)).toContain('0 phút');
  expect(visibleText(tree)).not.toContain('Chưa có phút học nào');
  expect(byId(tree, 'progress-week-chart').length).toBeGreaterThan(0);
  expect(visibleText(tree)).toContain('Nay');
  act(() => addStudySeconds(20, yesterday));
  expect(visibleText(tree)).toContain('1 phút');
  expect(getLearningState().studySecondsByDay).toEqual({ [today]: 20, [yesterday]: 20 });
  expect(getLearningState().xpByDay).toEqual({});
});

it('actual attempts create canonical skill meters; placement label reflects actual completed level', async () => {
  await saveOnboarding({ goal: 'study', nativeLang: 'en', dialect: 'north', level: 3, skipIntro: true });
  recordLearningAttempt({ skill: 'meaning', itemRef: 'path:meaning-1', front: 'a', back: 'b', correct: true, quality: 5 });
  recordLearningAttempt({ skill: 'drill', itemRef: 'drill:question-1', front: 'c', back: 'd', correct: false, quality: 1 });
  recordLearningAttempt({ skill: 'tone', itemRef: 'tone:sac', front: 'e', back: 'f', correct: true, quality: 5 });
  const { tree, open } = render();
  expect(visibleText(tree)).toContain('B1');
  expect(visibleText(tree)).toContain('Làm lại bài xếp lớp');
  expect(visibleText(tree)).toContain('50% · 1/2 bài');
  expect(visibleText(tree)).toContain('100% · 1/1 bài');
  const drill = byId(tree, 'progress-skill-meter-drill').find(node => node.props.accessibilityValue);
  const pronunciation = byId(tree, 'progress-skill-meter-pronunciation').find(node => node.props.accessibilityValue);
  expect(drill?.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 50 });
  expect(pronunciation?.props.accessibilityValue).toMatchObject({ min: 0, max: 100, now: 100 });
  pressId(tree, 'progress-placement');
  expect(open).toHaveBeenCalledWith('/bat-dau');
});

it('English uses the actual localized calendar, due counts, and statistics', () => {
  mockUiLanguage = 'en';
  addStudySeconds(60, dayKey());
  addTestCard('review');
  reviewCard('review', 5);
  recordLearningAttempt({ skill: 'build', itemRef: 'path:build-1', front: 'a', back: 'b', correct: true, quality: 5 });
  const { tree } = render();
  expect(visibleText(tree)).toContain('Today');
  expect(visibleText(tree)).toContain('1 min');
  expect(visibleText(tree)).toContain('Next card is due tomorrow.');
  expect(visibleText(tree)).toContain('100% · 1/1 items');
});

function captureGrade(tree: ReactTestRenderer.ReactTestRenderer) {
  pressId(tree, 'progress-review-due');
  pressText(tree, 'Lật thẻ');
  const target = tree.root.findAll(node => typeof node.props.onPress === 'function' && text(node) === 'Nhớ')[0];
  expect(target).toBeDefined();
  return target.props.onPress as () => void;
}

it('owner change closes old review and stale grade cannot mutate a new owner card with the same itemRef', async () => {
  addCard({ itemRef: 'shared', front: 'Chữ riêng A', back: 'Nghĩa riêng A', source: 'drill' });
  const { tree } = render();
  await act(async () => { await Promise.resolve(); });
  const staleGrade = captureGrade(tree);
  expect(visibleText(tree)).toContain('Nghĩa riêng A');
  await act(async () => {
    mockOwner = 'owner-B';
    mockOwnerEvents.forEach(cb => cb({ reason: 'signed-in', userId: mockOwner }));
    await resetLearningState();
    addCard({ itemRef: 'shared', front: 'Chữ riêng B', back: 'Nghĩa riêng B', source: 'drill' });
    const before = getLearningState().srs.shared;
    staleGrade();
    expect(getLearningState().srs.shared).toEqual(before);
  });
  expect(byId(tree, 'progress-review-scroll')).toHaveLength(0);
  expect(visibleText(tree)).not.toContain('Nghĩa riêng A');
  expect(visibleText(tree)).not.toContain('Chữ riêng A');
  expect(getLearningState().xpByDay).toEqual({});
  expect(stopSample).toHaveBeenCalled();
  // A handler that was rendered before the boundary may not start another stale session.
  const cta = byId(tree, 'progress-review-due').find(node => typeof node.props.onPress === 'function');
  expect(cta?.props.disabled).toBe(true);
});

it.each(['signed-out', 'deleted', 'remote-deleted', 'merged-elsewhere', 'pending-deletion', 'merged'])(
  'session boundary %s synchronously fences a queued grade and clears the review',
  async reason => {
    addTestCard('boundary');
    const { tree } = render();
    await act(async () => { await Promise.resolve(); });
    const staleGrade = captureGrade(tree);
    const before = getLearningState().srs.boundary;
    act(() => {
      mockOwnerEvents.forEach(cb => cb({ reason, userId: reason === 'pending-deletion' || reason === 'merged' ? 'owner-A' : null }));
      staleGrade();
    });
    expect(getLearningState().srs.boundary).toEqual(before);
    expect(byId(tree, 'progress-review-scroll')).toHaveLength(0);
    expect(getLearningState().xpByDay).toEqual({});
  },
);

it('account locked and before-end actions fence stale review immediately before network/deletion', async () => {
  addTestCard('end');
  const { tree } = render();
  const grade = captureGrade(tree);
  const before = getLearningState().srs.end;
  await act(async () => {
    for (const end of mockBeforeEnd) await end();
    grade();
  });
  expect(getLearningState().srs.end).toEqual(before);
  expect(byId(tree, 'progress-review-scroll')).toHaveLength(0);

  const { tree: lockedTree } = render();
  const lockedGrade = captureGrade(lockedTree);
  act(() => {
    mockLocked.forEach(lock => lock());
    lockedGrade();
  });
  expect(getLearningState().srs.end).toEqual(before);
  expect(byId(lockedTree, 'progress-review-scroll')).toHaveLength(0);
});

it('same known owner password/upgrade events keep the active review and only reschedule real cards', async () => {
  addTestCard('same-owner');
  const { tree } = render();
  await act(async () => { await Promise.resolve(); });
  const grade = captureGrade(tree);
  const before = getLearningState().srs['same-owner'];
  act(() => {
    mockOwnerEvents.forEach(cb => cb({ reason: 'password-changed', userId: 'owner-A' }));
    mockOwnerEvents.forEach(cb => cb({ reason: 'signed-in', userId: 'owner-A' }));
  });
  expect(byId(tree, 'progress-review-scroll').length).toBeGreaterThan(0);
  act(() => grade());
  expect(getLearningState().srs['same-owner']).not.toEqual(before);
  expect(getLearningState().xpByDay).toEqual({});
  expect(visibleText(tree)).toContain('Ôn xong! Nhớ 1/1 thẻ');
});

it('blocked session/deletion pending and unmounted callback cannot grade even before a render', () => {
  addTestCard('guard');
  const { tree } = render();
  const grade = captureGrade(tree);
  const before = getLearningState().srs.guard;
  mockBlocked = 'signed_out';
  act(() => grade());
  expect(getLearningState().srs.guard).toEqual(before);
  mockBlocked = null; mockDeleting = true;
  act(() => grade());
  expect(getLearningState().srs.guard).toEqual(before);
  mockDeleting = false;
  act(() => tree.unmount());
  mounted = mounted.filter(item => item !== tree);
  act(() => grade());
  expect(getLearningState().srs.guard).toEqual(before);
});

it('ordinary ReviewScreen CardReview without C1 guard retains the existing real card XP behavior', () => {
  addTestCard('ordinary');
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => { tree = ReactTestRenderer.create(<CardReview cards={getDueCards(getLearningState().srs)} onClose={() => undefined} onGoHome={() => undefined} />); });
  mounted.push(tree);
  pressText(tree, 'Lật thẻ');
  pressText(tree, 'Nhớ');
  expect(getLearningState().xpByDay[dayKey()]).toBe(1);
  expect(getDueCards(getLearningState().srs)).toHaveLength(0);
});


it('P1 Web due review has four actual grades: Good stores SM2 quality four without XP or invented success', () => {
  addTestCard('four');
  const {tree} = render();
  pressId(tree,'progress-review-due');
  pressText(tree,'Lật thẻ');
  expect(visibleText(tree)).toContain('Dễ'); // Web grade5 distinct from Nhớ (4), not just a test ID.
  for (const q of [1,3,4,5]) expect(byId(tree,`progress-review-grade-${q}`).some(node=>typeof node.props.onPress==='function')).toBe(true);
  const before = getLearningState().srs.four;
  const expected = calculateSM2(before.ease,before.intervalDays,before.repetitions,4,new Date());
  const grade5 = calculateSM2(before.ease,before.intervalDays,before.repetitions,5,new Date());
  expect(expected.ease).not.toBe(grade5.ease);
  pressId(tree,'progress-review-grade-4');
  expect(getLearningState().srs.four).toMatchObject({ease:expected.ease,intervalDays:expected.intervalDays,repetitions:expected.repetitions});
  expect(getLearningState().srs.four.ease).not.toBe(grade5.ease);
  expect(getLearningState().xpByDay).toEqual({});
  expect(visibleText(tree)).toContain('Ôn xong! Nhớ 1/1 thẻ');
});

it('P1 Web due review normal and slow playback and explicit stop are real existing actions', () => {
  addTestCard('audio');
  const {tree} = render();
  pressId(tree,'progress-review-due');
  expect(visibleText(tree)).toContain('Dừng phiên ôn');
  expect(tree.root.findAllByProps({accessibilityLabel:'Nghe chậm'}).length).toBeGreaterThan(0);
  pressId(tree,'progress-review-listen');
  expect(playSample).toHaveBeenLastCalledWith('Từ thử audio',{baseRate:0.85});
  pressId(tree,'progress-review-listen-slow');
  expect(playSample).toHaveBeenLastCalledWith('Từ thử audio',{baseRate:0.85,slow:true});
  const before = getLearningState().srs.audio;
  pressId(tree,'progress-review-stop');
  expect(stopSample).toHaveBeenCalled();
  expect(getLearningState().srs.audio).toEqual(before);
  expect(getLearningState().xpByDay).toEqual({});
  expect(byId(tree,'progress-review-scroll')).toHaveLength(0);
});
