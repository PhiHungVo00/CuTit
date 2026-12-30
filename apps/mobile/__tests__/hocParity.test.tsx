/**
 * Kiểm thử đối chiếu khu Học / Lộ trình / Bài học / Ôn tập / Luyện tập giữa web và app RN
 * (`docs/nhat-ky/viec/2026-12-30-rn-dong-bo-hoc.md`).
 */
import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { clearXpArrival, getXpArrival, queueXpArrival } from '../src/lesson/xpArrival';

const mockPlaySample = jest.fn<Promise<void>, [string, Record<string, unknown>?]>(async () => undefined);
const mockStopSample = jest.fn();
const mockAnswerFeedback = jest.fn();
const mockPlaySfx = jest.fn();
const mockOpenSettings = jest.fn(async () => undefined);
const mockSpeakWithLang = jest.fn<Promise<void>, [string, number, string]>(async () => undefined);
const mockSpeak = jest.fn<Promise<void>, [string, number]>(async () => undefined);
const mockPlay = jest.fn<Promise<void>, [string, number]>(async () => undefined);

let mockUiLang: 'vi' | 'en' = 'vi';
let mockWindowWidth = 800;
let mockRecorderError: string | null = null;
let mockRecorderErrorCode: string | null = null;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

jest.mock('../src/audio/playSample', () => ({
  playSample: (text: string, opts?: Record<string, unknown>) => mockPlaySample(text, opts),
  stopSample: () => mockStopSample(),
  getSpeechPreferences: async () => ({ dialect: 'north', speed: 1, voiceId: 'vi-VN-Standard-A' }),
}));

jest.mock('../src/audio/appAudio', () => ({
  playSfx: (...args: unknown[]) => mockPlaySfx(...args),
  triggerHaptic: jest.fn(),
}));

jest.mock('../src/lesson/answerFeedback', () => ({
  answerFeedback: (...args: unknown[]) => mockAnswerFeedback(...args),
  celebrateFinish: jest.fn(),
  currentStreak: () => 0,
}));

jest.mock('../src/record/usePcmRecorder', () => ({
  usePcmRecorder: () => ({
    state: mockRecorderError ? 'error' : 'idle',
    result: null,
    error: mockRecorderError,
    errorCode: mockRecorderErrorCode,
    start: async () => undefined,
    stop: async () => undefined,
    cancel: async () => undefined,
    endpointSupported: false,
  }),
}));

jest.mock('../src/i18n', () => {
  const ReactActual = require('react');
  return {
    useUiLanguage: () => mockUiLang,
    getUiLanguage: () => mockUiLang,
    defineMessages: <T extends Record<string, string>>(vi: T, en: T) => {
      const t = (key: keyof T & string, params?: Record<string, string | number>) => {
        let s: string = (mockUiLang === 'en' ? en[key] : vi[key]) ?? key;
        if (params) {
          for (const [k, v] of Object.entries(params)) {
            s = s.replace(`{${k}}`, String(v));
          }
        }
        return s;
      };
      return { useT: () => t, t };
    },
    __esModule: true,
    _react: ReactActual,
  };
});

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Alert: { alert: jest.fn() },
    Image: 'Image',
    Linking: { openSettings: () => mockOpenSettings() },
    Modal: ({ visible, children, onRequestClose }: { visible?: boolean; children?: React.ReactNode; onRequestClose?: () => void }) =>
      visible ? createElement('Modal', { onRequestClose }, children) : null,
    NativeModules: {
      CuTitPlayback: {
        stop: async () => undefined,
        play: (u: string, r: number) => mockPlay(u, r),
        speak: (t: string, r: number) => mockSpeak(t, r),
        speakWithLang: (t: string, r: number, l: string) => mockSpeakWithLang(t, r, l),
      },
    },
    Platform: { OS: 'android', select: (o: Record<string, unknown>) => o.android ?? o.default },
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((v: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    ScrollView: 'ScrollView',
    StyleSheet: { create: <T,>(s: T): T => s, absoluteFill: {} },
    Text: 'Text',
    TextInput: 'TextInput',
    useWindowDimensions: () => ({ width: mockWindowWidth }),
    View: 'View',
    PanResponder: { create: () => ({ panHandlers: {} }) },
    AccessibilityInfo: {
      announceForAccessibility: jest.fn(),
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove: () => undefined }),
    },
  };
});

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Defs: 'Defs',
  G: 'G',
  Line: 'Line',
  LinearGradient: 'LinearGradient',
  Path: 'Path',
  Polyline: 'Polyline',
  Rect: 'Rect',
  Stop: 'Stop',
  Text: 'SvgText',
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
}));

beforeEach(() => {
  mockUiLang = 'vi';
  mockRecorderError = null;
  mockRecorderErrorCode = null;
  mockPlaySample.mockClear();
  mockStopSample.mockClear();
  mockAnswerFeedback.mockClear();
  mockPlaySfx.mockClear();
  mockOpenSettings.mockClear();
  mockSpeakWithLang.mockClear();
  mockSpeak.mockClear();
  mockPlay.mockClear();
  const prev = getXpArrival(100);
  if (prev) clearXpArrival(prev);
});

describe('xpArrival (#22)', () => {
  test('queues cumulative arrival and clears once read', () => {
    queueXpArrival(15, 115);
    const first = getXpArrival(115);
    expect(first).toEqual({ from: 100, to: 115 });
    queueXpArrival(10, 125);
    const second = getXpArrival(125);
    expect(second).toEqual({ from: 100, to: 125 });
    clearXpArrival(second!);
    expect(getXpArrival(125)).toBeUndefined();
  });
});

describe('LessonDialogue (#1)', () => {
  test('runs branching dialogue, grades honorifics, handles retry and ok endings', () => {
    const { LessonDialogue } = require('../src/lesson/LessonDialogue');
    const dialogue = {
      id: 'd-test',
      unit: 'u1',
      aiScenarioId: 'market',
      title: 'Chợ',
      titleEn: 'Market',
      start: 'n1',
      reviewed: false,
      nodes: [
        {
          id: 'n1',
          cutit: 'Bà bán rau hỏi bạn.',
          cutitEn: 'The vendor asks you.',
          context: { relation: 'social', ageDiff: 30, formality: 'polite', userGender: 'neutral', partnerGender: 'female' },
          a6: { speaker: 'cháu', listener: 'bà' },
          options: [
            { text: 'Cháu chào bà ạ.', textEn: 'Hello ma’am.', next: 'end-ok', a6: { speaker: 'cháu', listener: 'bà' } },
            { text: 'Chào bạn.', textEn: 'Hi friend.', next: 'end-retry', a6: { speaker: 'tôi', listener: 'bạn' } },
          ],
        },
      ],
    };
    const onDone = jest.fn();
    const onPractice = jest.fn();
    const onClose = jest.fn();
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(
        <LessonDialogue dialogue={dialogue} pack="u1" onClose={onClose} onDone={onDone} onPractice={onPractice} />,
      );
    });
    const find = (id: string) => tree.root.findAllByProps({ testID: id })[0];

    // Wrong choice -> retry screen
    act(() => find('dialogue-opt-1').props.onPress());
    expect(find('dialogue-feedback')).toBeDefined();
    act(() => find('dialogue-next').props.onPress());
    expect(find('dialogue-end-retry')).toBeDefined();

    // Restart and pick right choice -> ok screen + onDone
    act(() => find('dialogue-retry').props.onPress());
    act(() => find('dialogue-opt-0').props.onPress());
    act(() => find('dialogue-next').props.onPress());
    expect(find('dialogue-end-ok')).toBeDefined();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDone.mock.calls[0][0].total).toBe(10);

    // Practice button
    act(() => find('dialogue-practice').props.onPress());
    expect(onPractice).toHaveBeenCalledWith('market');
    act(() => tree.unmount());
  });
});

describe('ToneLabSubScreen (#6)', () => {
  test('shows open settings button when permission-denied', () => {
    mockRecorderError = 'App chưa được phép dùng micro.';
    mockRecorderErrorCode = 'permission-denied';
    const { ToneLabSubScreen } = require('../src/more/ToneLabSubScreen');
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<ToneLabSubScreen onBack={jest.fn()} open={jest.fn()} />);
    });
    const btn = tree.root.findAllByProps({ testID: 'tone-lab-open-settings' })[0];
    expect(btn).toBeDefined();
    act(() => btn.props.onPress());
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    act(() => tree.unmount());
  });
});

describe('HonorificSubScreen (#4, #18, #19)', () => {
  test('passes selected speed, hides ageRelationText in en, toggles pair playback', () => {
    mockUiLang = 'en';
    const { HonorificSubScreen } = require('../src/more/HonorificSubScreen');
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<HonorificSubScreen onBack={jest.fn()} open={jest.fn()} />);
    });
    const speedBtn = tree.root
      .findAllByType('Pressable' as never)
      .find(n => n.findAllByType('Text' as never).some(t => t.children.join('') === '0.8x'));
    expect(speedBtn).toBeDefined();
    act(() => speedBtn!.props.onPress());

    const listenBtn = tree.root.findAllByProps({ testID: 'honorific-listen' })[0];
    act(() => listenBtn.props.onPress());
    expect(mockPlaySample).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ baseRate: 0.8 }));

    // Open drawer and check pair toggle + close stops playback
    const openDrawer = tree.root.findAllByProps({ testID: 'honorific-open-drawer' })[0];
    act(() => openDrawer.props.onPress());
    const pairBtn = tree.root
      .findAllByType('Pressable' as never)
      .find(n => typeof n.props.testID === 'string' && n.props.testID.startsWith('honorific-play-'));
    expect(pairBtn).toBeDefined();
    act(() => pairBtn!.props.onPress());
    expect(mockPlaySample).toHaveBeenCalledTimes(2);
    // Stop when tapping same pair again
    act(() => pairBtn!.props.onPress());
    expect(mockStopSample).toHaveBeenCalled();

    // Verify no Vietnamese ageRelationText badge rendered in en mode
    const allTexts = tree.root.findAllByType('Text' as never).map(t => t.children.join(''));
    expect(allTexts.some(t => t.includes('Lớn hơn nhiều') || t.includes('Bậc cha chú'))).toBe(false);
    act(() => tree.unmount());
  });
});

describe('PracticeScreen (#23c)', () => {
  test.each([[800, true], [411, false]])('renders practiceFolio at width %i when expected: %s', (width, hasFolio) => {
    mockWindowWidth = width;
    const { PracticeScreen } = require('../src/practice/PracticeScreen');
    let tree!: ReactTestRenderer;
    act(() => {
      tree = create(<PracticeScreen onOpenRoute={jest.fn()} />);
    });
    const texts = tree.root.findAllByType('Text' as never).map(t => t.children.join(''));
    expect(texts.includes('Sổ ôn')).toBe(hasFolio);
    act(() => tree.unmount());
  });
});
