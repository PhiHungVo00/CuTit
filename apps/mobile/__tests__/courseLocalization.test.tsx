import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { getCourse } from '../src/lesson/contentData';
import type { LearningState } from '../src/lesson/learningStore';
import { getCourseUnits } from '../src/shell/courseData';

let mockLang: 'vi' | 'en' = 'vi';
const mockAlert = jest.fn();

const mockLearning: LearningState = {
  lessons: {},
  testedOut: {},
  lessonsDone: 0,
  streak: 0,
  xp: 0,
  srs: [],
  studySecondsByDay: {},
  badgesSeen: [],
  onboarding: undefined,
} as unknown as LearningState;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
    Image: 'Image',
    Modal: 'Modal',
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    ScrollView: 'ScrollView',
    StyleSheet: {
      create: <T,>(styles: T): T => styles,
      absoluteFill: {},
    },
    Text: 'Text',
    TextInput: 'TextInput',
    View: 'View',
  };
});

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Path: 'Path',
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));
jest.mock('../src/i18n', () => ({
  useUiLanguage: () => mockLang,
}));

jest.mock('../src/i18n/messages', () => {
  const format = (k: string, p?: Record<string, string | number>) =>
    p ? `${k}:${JSON.stringify(p)}` : k;
  return {
    shellMessages: { useT: () => format },
    pathMessages: { useT: () => format },
  };
});

jest.mock('../src/i18n/lesson', () => {
  const format = (k: string, p?: Record<string, string | number>) =>
    p ? `${k}:${JSON.stringify(p)}` : k;
  return {
    pathFullMessages: { useT: () => format },
  };
});

jest.mock('../src/i18n/tools', () => {
  const format = (k: string, p?: Record<string, string | number>) =>
    p ? `${k}:${JSON.stringify(p)}` : k;
  return {
    speechLabMessages: { useT: () => format },
  };
});

jest.mock('../src/sync/syncEngine', () => ({ settleHomeFreezes: async () => 0 }));
jest.mock('../src/auth/session', () => ({ session: { onUserChange: () => () => undefined } }));
jest.mock('../src/lesson/BadgeNotice', () => ({ BadgeNotice: () => null }));
jest.mock('../src/lesson/LessonIcons', () => ({ SpeakerIcon: 'SpeakerIcon' }));
jest.mock('../src/lesson/lessonDraftOwner',()=>({useLessonDraftOwner:()=>undefined}));
jest.mock('../src/lesson/learningStore', () => ({
  getOwnedLessonDrafts:()=>{},
  dayKey: () => '2026-12-27',
  getDueCards: () => [],
  addCard: jest.fn(),
  useLearningState: () => mockLearning, useLearningReady: () => true,
}));
jest.mock('../src/shell/BubbleIntro', () => ({ BubbleIntro: () => null }));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ dailyGoal: 10 }),
  useReduceMotion: () => true,
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/audio/playSample', () => ({
  playSample: jest.fn(), stopSample: jest.fn(), getSpeechPreferences: async () => ({ dialect: 'north' }),
}));
jest.mock('../src/more/MoreParts', () => ({
  MoreBackButton: () => null,
  MoreZoneHeader: () => null,
}));

import { DialectSubScreen } from '../src/more/DialectSubScreen';
import { HomeScreen } from '../src/screens/HomeScreen';

function collectText(node: ReactTestRenderer): string[] {
  return node.root
    .findAllByType('Text' as never)
    .map(el => el.children.map(c => (typeof c === 'string' ? c : '')).join(''));
}

describe('course title localization', () => {
  beforeEach(() => {
    mockLang = 'vi';
    mockAlert.mockClear();
  });

  test('COURSE_UNITS matches title and titleEn from unit-*.json', () => {
    expect(getCourseUnits().length).toBe(getCourse().units.length);
    for (const unit of getCourseUnits()) {
      const source = getCourse().units.find(item => item.id === unit.id);
      expect(source).toBeDefined();
      expect(unit.title).toBe(source!.title);
      expect(unit.titleEn).toBe(source!.titleEn);
      expect(unit.lessons.length).toBe(source!.lessons.length);
      for (const lesson of unit.lessons) {
        const sourceLesson = source!.lessons.find(item => item.id === lesson.id);
        expect(sourceLesson).toBeDefined();
        expect(lesson.title).toBe(sourceLesson!.title);
        expect(lesson.titleEn).toBe(sourceLesson!.titleEn);
      }
    }
  });

  test('HomeScreen shows English unit/lesson titles and picker rows when lang is en', () => {
    mockLang = 'en';
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<HomeScreen onOpenRoute={jest.fn()} />);
    });

    act(() => { renderer.root.findByProps({ testID: 'home-chapter-picker' }).props.onPress(); });
    const texts = collectText(renderer);
    expect(texts).toContain('Vowels');
    expect(texts).toContain('a and o');
    expect(texts).toContain('Trace the vowels');
    expect(texts).toContain('Tones');
    expect(texts).toContain('Greetings & forms of address');
    expect(texts).not.toContain('Nguyên âm');
    expect(texts).not.toContain('a và o');
    expect(texts).not.toContain('Dấu thanh');

    const pressables = renderer.root.findAllByType('Pressable' as never);
    const labels = pressables.map(el => el.props.accessibilityLabel).filter(Boolean);
    expect(labels.some((l: string) => l.includes('Vowels'))).toBe(true);
    expect(labels).toContain('Trace the vowels');
    expect(labels.some((l: string) => l.includes('Nguyên âm'))).toBe(false);

    const traceStop = pressables.find(el => el.props.accessibilityLabel === 'Trace the vowels');
    expect(traceStop).toBeDefined();
    act(() => {
      traceStop!.props.onPress();
    });
    expect(collectText(renderer)).toEqual(expect.arrayContaining(['studyEarly', 'studyLater', 'studyAnyway']));
    expect(mockAlert).not.toHaveBeenCalled();
  });

  test('HomeScreen shows Vietnamese unit/lesson titles when lang is vi', () => {
    mockLang = 'vi';
    let renderer!: ReactTestRenderer;
    act(() => {
      renderer = create(<HomeScreen onOpenRoute={jest.fn()} />);
    });

    act(() => { renderer.root.findByProps({ testID: 'home-chapter-picker' }).props.onPress(); });
    const texts = collectText(renderer);
    expect(texts).toContain('Nguyên âm');
    expect(texts).toContain('a và o');
    expect(texts).toContain('Tập tô nguyên âm');
    expect(texts).toContain('Dấu thanh');
    expect(texts).not.toContain('Vowels');
    expect(texts).not.toContain('a and o');
  });

  test('DialectSubScreen shows localized chapter chip titles', () => {
    mockLang = 'en';
    let enRenderer!: ReactTestRenderer;
    act(() => {
      enRenderer = create(<DialectSubScreen onBack={jest.fn()} open={jest.fn()} />);
    });
    act(() => {
      enRenderer.root.findByProps({ testID: 'dialect-compare-toggle' }).props.onPress();
    });
    const enTexts = collectText(enRenderer);
    expect(enTexts).toContain('Greetings & forms of address');
    expect(enTexts).not.toContain('Chào hỏi & xưng hô');

    mockLang = 'vi';
    let viRenderer!: ReactTestRenderer;
    act(() => {
      viRenderer = create(<DialectSubScreen onBack={jest.fn()} open={jest.fn()} />);
    });
    act(() => {
      viRenderer.root.findByProps({ testID: 'dialect-compare-toggle' }).props.onPress();
    });
    const viTexts = collectText(viRenderer);
    expect(viTexts).toContain('Chào hỏi & xưng hô');
    expect(viTexts).not.toContain('Greetings & forms of address');
  });
});
