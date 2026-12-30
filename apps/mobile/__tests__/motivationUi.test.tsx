import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { dayKey, type LearningState } from '../src/lesson/learningStore';

const mockMarkBadgesSeen = jest.fn();
const mockUpdateDeviceSettings = jest.fn<Promise<void>, [object]>(async () => undefined);
const mockPickTime = jest.fn<Promise<{ hour: number; minute: number } | null>, [number, number]>();

let mockLearning: LearningState;
let mockSettings = {
  dailyGoal: 10 as const,
  studyReminder: 19 * 60,
  uiLanguage: 'vi' as const,
};

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  NativeModules: {
    CuTitStudyReminders: {
      notificationsAllowed: async () => true,
      schedule: async () => undefined,
      pickTime: (h: number, m: number) => mockPickTime(h, m),
    },
  },
  PermissionsAndroid: {
    PERMISSIONS: { POST_NOTIFICATIONS: 'POST_NOTIFICATIONS' },
    RESULTS: { GRANTED: 'granted' },
    request: async () => 'granted',
  },
  Platform: { OS: 'android', Version: 34 },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));

jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
}));

jest.mock('../src/i18n/messages', () => ({
  shellMessages: { useT: () => (k: string) => k },
}));

jest.mock('../src/i18n/lesson', () => {
  const format = (k: string, p?: Record<string, string | number>) =>
    p ? `${k}:${JSON.stringify(p)}` : k;
  return {
    pathFullMessages: { useT: () => format },
    motivationMessages: { useT: () => format },
  };
});

jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon' }));
jest.mock('../src/more/DetailParts', () => ({
  DetailPage: 'View',
}));

jest.mock('../src/more/deviceSettings', () => ({
  dailyGoalOptions: [5, 10, 15, 20],
  useDeviceSettings: () => mockSettings,
  getDeviceSettings: () => mockSettings,
  readDeviceSettings: async () => mockSettings,
  subscribeDeviceSettingsChanges: () => () => undefined,
  updateDeviceSettings: (patch: object) => mockUpdateDeviceSettings(patch),
}));

jest.mock('../src/lesson/learningStore', () => {
  const actual = jest.requireActual('../src/lesson/learningStore');
  return {
    ...actual,
    useLearningState: () => mockLearning,
    getLearningState: () => mockLearning,
    waitForLearningHydration: async () => mockLearning,
    subscribeLearningChanges: () => () => undefined,
    markBadgesSeen: (keys?: readonly string[]) => mockMarkBadgesSeen(keys),
  };
});

import { BadgeNotice } from '../src/lesson/BadgeNotice';
import { pickStudyReminderTime } from '../src/lesson/studyReminders';
import { DailyGoalPage } from '../src/more/DailyGoalPage';

function collectText(node: ReactTestRenderer): string[] {
  return node.root
    .findAllByType('Text' as never)
    .map(el => el.children.map(c => (typeof c === 'string' ? c : '')).join(''));
}

function makeBaseLearning(now = new Date()): LearningState {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const lastMon = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const thisDay = dayKey(monday);
  const prevDay = dayKey(lastMon);
  return {
    xpByDay: { [thisDay]: 20, [prevDay]: 15 },
    studySecondsByDay: { [thisDay]: 180, [prevDay]: 120 },
    lessons: {
      l1: { best: 1, times: 1, at: monday.toISOString() },
      l2: { best: 0.8, times: 1, at: lastMon.toISOString() },
    },
    testedOut: {},
    badges: ['testout', 'unit:u1'],
    badgeMeta: {
      testout: { at: monday.toISOString(), seen: false },
      'unit:u1': { at: monday.toISOString(), seen: true },
    },
    knownAt: {
      wThis: thisDay,
      wPrev: prevDay,
    },
    toneStats: {
      hoi: { n: 4, sum: 300 },
    },
    toneWeek: {
      week: thisDay,
      base: { hoi: { n: 2, sum: 120 } },
    },
    lessonsDone: 2,
    drafts: {},
    freezes: 0,
    frozenDays: [],
    mistakes: [],
    attempts: [],
    srs: {},
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockLearning = makeBaseLearning();
  mockSettings = {
    dailyGoal: 10,
    studyReminder: 19 * 60,
    uiLanguage: 'vi',
  };
});

test('BadgeNotice shows unseen badges and marks them seen on press', async () => {
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<BadgeNotice />);
  });
  expect(collectText(tree).join(' ')).toContain('badge.testout');
  expect(collectText(tree).join(' ')).not.toContain('badge.unit');

  const btn = tree.root.findByProps({ testID: 'badge-notice-seen' });
  await act(async () => {
    btn.props.onPress();
  });
  expect(mockMarkBadgesSeen).toHaveBeenCalledWith(['testout']);

  // Renders nothing when all badges are seen
  mockLearning = {
    ...mockLearning,
    badgeMeta: {
      ...mockLearning.badgeMeta,
      testout: { at: new Date().toISOString(), seen: true },
    },
  };
  await act(async () => {
    tree.update(<BadgeNotice />);
  });
  expect(tree.toJSON()).toBeNull();
});

test('DailyGoalPage renders lastWeek lines for all 3 tiles, bestTone line, and uses Android time picker', async () => {
  mockPickTime.mockResolvedValueOnce({ hour: 23, minute: 30 });
  let tree!: ReactTestRenderer;
  await act(async () => {
    tree = create(<DailyGoalPage onBack={() => undefined} open={() => undefined} />);
  });

  const texts = collectText(tree);
  // All 3 lastWeek lines (minutes, lessons, words)
  expect(texts.filter(t => t.startsWith('lastWeek:'))).toHaveLength(3);
  expect(texts.some(t => t === 'lastWeek:{"n":"1 words"}')).toBe(true);
  // bestTone line: hoi base avg 60, this week (300-120)/2 = 90 -> delta +30
  expect(texts.some(t => t.startsWith('bestTone:') && t.includes('"avg":90') && t.includes('"delta":"+30"'))).toBe(true);

  const pickerBtn = tree.root.findByProps({ testID: 'reminder-time-picker' });
  await act(async () => {
    pickerBtn.props.onPress();
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(mockPickTime).toHaveBeenCalledWith(19, 0);
  // Clamped from 23:30 to 21:30 (outside quiet hours 22:00-07:00)
  expect(mockUpdateDeviceSettings).toHaveBeenCalledWith({ studyReminder: 21 * 60 + 30 });
});

test('pickStudyReminderTime returns null when cancelled and clamps quiet hours', async () => {
  mockPickTime.mockResolvedValueOnce(null);
  await expect(pickStudyReminderTime(19, 0)).resolves.toBeNull();

  mockPickTime.mockResolvedValueOnce({ hour: 5, minute: 15 });
  await expect(pickStudyReminderTime(19, 0)).resolves.toEqual({ hour: 7, minute: 15 });
});
