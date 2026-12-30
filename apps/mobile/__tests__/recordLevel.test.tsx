import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
  StyleSheet,
} from 'react-native';
import { rmsToLevel, useRecordLevel } from '../src/record/useRecordLevel';
import { useCallVoice } from '../src/call/useCallVoice';
import { SpeakExerciseView, ToneExerciseView } from '../src/lesson/ExerciseViews';
import { ToneLabSubScreen } from '../src/more/ToneLabSubScreen';
import { buildItem, type ExerciseItem } from '../src/lesson/buildExercise';
import { getCourse } from '../src/lesson/contentData';
import type { PcmResult } from '../src/record/usePcmRecorder';
import { updateDeviceSettings } from '../src/more/deviceSettings';

const mockInfo = jest.fn(async () => ({ userId: '11111111-1111-4111-8111-111111111111', kind: 'account' as const }));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockInfo(),
    getUserToken: async () => 'tok',
    onUserChange: () => () => {},
    onBeforeEnd: () => () => {},
  },
  onAccountLocked: () => () => {},
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: jest.fn(),
}));
jest.mock('@vietlearning/shared/audio/focus', () => ({
  acquireAudio: () => () => {},
  isRecording: () => false,
  isAudioBusy: () => false,
  onAudioBusyChange: () => () => {},
}));
jest.mock('../src/audio/playSample', () => ({ stopSample: jest.fn(), playSample: jest.fn() }));
jest.mock('../src/audio/appAudio', () => ({ playSfx: jest.fn() }));
jest.mock('../src/chat/chatGateway', () => ({ transcribe: jest.fn(async () => ({ text: '', mock: false })) }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/lesson/ContourChart', () => ({ ContourChart: 'ContourChart' }));
jest.mock('../src/lesson/LessonIcons', () => ({ SpeakerIcon: 'SpeakerIcon' }));
jest.mock('../src/more/MoreParts', () => ({
  MoreBackButton: 'MoreBackButton',
  MoreIcon: 'MoreIcon',
  MoreZoneHeader: 'MoreZoneHeader',
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => undefined,
    removeItem: async () => undefined,
  },
}));

const exercises = getCourse().units.flatMap(u => u.lessons).flatMap(l => l.exercises);
const toneRef = exercises.find(r => r.type === 'tone')!;
const toneActual = buildItem(toneRef, 17, 4, 'north');
if (toneActual.kind !== 'tone') throw new Error('tone fixture unavailable');
const toneItem: Extract<ExerciseItem, { kind: 'tone' }> = toneActual;

const speakRef = exercises.find(r => r.type === 'speak')!;
const speakActual = buildItem(speakRef, 17, 4, 'north');
if (speakActual.kind !== 'speak') throw new Error('speak fixture unavailable');
const speakItem: Extract<ExerciseItem, { kind: 'speak' }> = speakActual;

const originalNative = NativeModules.CuTitRecord;
const originalPlatform = Platform.OS;

let complete: ((v: PcmResult) => void) | undefined;
const startNative = (_id: string, onStarted: () => void) =>
  new Promise<PcmResult>(resolve => {
    complete = resolve;
    onStarted();
  });

const makeNative = () => ({
  start: jest.fn(startNative),
  startWithSpeechEnd: jest.fn(startNative),
  stop: jest.fn(() => {
    complete?.({
      path: '/synthetic/clip.wav',
      sampleRate: 16000,
      channels: 1,
      bitsPerSample: 16,
      durationMs: 200,
      bytes: 6400,
      rms: 0.05,
      peak: 0.2,
      endpointReason: 'manual',
    });
    complete = undefined;
  }),
  discard: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
});

const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

const emitLevel = async (event: unknown) => {
  await act(async () => {
    DeviceEventEmitter.emit('pcmRecordLevel', event);
    await flush();
  });
};

const ringStyleOf = (tree: ReactTestRenderer, testID: string) => {
  const node = tree.root.findByProps({ testID });
  return StyleSheet.flatten(node.props.style) as {
    opacity?: number;
    transform?: Array<{ scale?: number }>;
  };
};

describe('rmsToLevel', () => {
  test('scales RMS by 6 and clamps to [0, 1]', () => {
    expect(rmsToLevel(0)).toBe(0);
    expect(rmsToLevel(0.05)).toBeCloseTo(0.3, 5);
    expect(rmsToLevel(0.1)).toBeCloseTo(0.6, 5);
    expect(rmsToLevel(0.5)).toBe(1);
    expect(rmsToLevel(-0.1)).toBe(0);
  });

  test('ignores non-finite or non-numeric values', () => {
    expect(rmsToLevel(NaN)).toBeNull();
    expect(rmsToLevel(Infinity)).toBeNull();
    expect(rmsToLevel(-Infinity)).toBeNull();
    expect(rmsToLevel(undefined)).toBeNull();
    expect(rmsToLevel('0.1')).toBeNull();
  });
});

describe('useRecordLevel', () => {
  let native: ReturnType<typeof makeNative>;
  let tree: ReactTestRenderer | undefined;
  let value = -1;

  function Harness({ recording }: { recording: boolean }) {
    value = useRecordLevel(recording);
    return null;
  }

  beforeEach(() => {
    native = makeNative();
    NativeModules.CuTitRecord = native;
    (Platform as { OS: string }).OS = 'android';
  });

  afterEach(async () => {
    await act(async () => {
      tree?.unmount();
      tree = undefined;
      await flush();
    });
    NativeModules.CuTitRecord = originalNative;
    (Platform as { OS: string }).OS = originalPlatform;
  });

  test('subscribes only while recording, updates level, cleans up on stop', async () => {
    await act(async () => {
      tree = create(<Harness recording={false} />);
      await flush();
    });
    expect(value).toBe(0);
    expect(native.addListener).not.toHaveBeenCalled();

    await act(async () => {
      tree!.update(<Harness recording={true} />);
      await flush();
    });
    expect(native.addListener).toHaveBeenCalledWith('pcmRecordLevel');

    await emitLevel({ rms: 0.1 });
    expect(value).toBeCloseTo(0.6, 5);

    await emitLevel({ rms: NaN });
    expect(value).toBeCloseTo(0.6, 5);

    await emitLevel({ rms: 0.5 });
    expect(value).toBe(1);

    await act(async () => {
      tree!.update(<Harness recording={false} />);
      await flush();
    });
    expect(value).toBe(0);
    expect(native.removeListeners).toHaveBeenCalledWith(1);
  });

  test('safely stays at 0 when native bridge lacks emitter methods', async () => {
    NativeModules.CuTitRecord = { start: native.start, stop: native.stop, discard: native.discard };
    await act(async () => {
      tree = create(<Harness recording={true} />);
      await flush();
    });
    expect(value).toBe(0);
    await emitLevel({ rms: 0.15 });
    expect(value).toBe(0);
  });
});

describe('level ring UI parity with web', () => {
  let native: ReturnType<typeof makeNative>;
  let tree: ReactTestRenderer | undefined;

  beforeEach(async () => {
    await updateDeviceSettings({ voiceConsent: true });
    native = makeNative();
    NativeModules.CuTitRecord = native;
    (Platform as { OS: string }).OS = 'android';
    jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue(PermissionsAndroid.RESULTS.GRANTED);
  });

  afterEach(async () => {
    await act(async () => {
      tree?.unmount();
      tree = undefined;
      await flush();
    });
    NativeModules.CuTitRecord = originalNative;
    (Platform as { OS: string }).OS = originalPlatform;
    jest.restoreAllMocks();
  });

  test('ToneExerciseView shows ring only while recording and scales with rms', async () => {
    await act(async () => {
      tree = create(<ToneExerciseView item={toneItem} onDone={jest.fn()} onSkip={jest.fn()} />);
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'lesson-tone-mic-ring' })).toHaveLength(0);

    await act(async () => {
      tree!.root.findByProps({ testID: 'lesson-tone-mic' }).props.onPress();
      await flush();
    });
    await emitLevel({ rms: 0.1 }); // level = 0.6
    const style = ringStyleOf(tree!, 'lesson-tone-mic-ring');
    expect(style.transform?.[0]?.scale).toBeCloseTo(1 + 0.6 * 0.35, 5);
    expect(style.opacity).toBeCloseTo(0.35 + 0.6 * 0.5, 5);

    await act(async () => {
      tree!.root.findByProps({ testID: 'lesson-tone-mic' }).props.onPress();
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'lesson-tone-mic-ring' })).toHaveLength(0);
  });

  test('SpeakExerciseView shows ring only while recording and scales with rms', async () => {
    await act(async () => {
      tree = create(<SpeakExerciseView item={speakItem} onDone={jest.fn()} onSkip={jest.fn()} />);
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'lesson-speak-record-ring' })).toHaveLength(0);

    await act(async () => {
      tree!.root.findByProps({ testID: 'lesson-speak-record' }).props.onPress();
      await flush();
    });
    await emitLevel({ rms: 0.25 }); // clamped level = 1
    const style = ringStyleOf(tree!, 'lesson-speak-record-ring');
    expect(style.transform?.[0]?.scale).toBeCloseTo(1.35, 5);
    expect(style.opacity).toBeCloseTo(0.85, 5);

    await act(async () => {
      tree!.root.findByProps({ testID: 'lesson-speak-record' }).props.onPress();
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'lesson-speak-record-ring' })).toHaveLength(0);
  });

  test('ToneLabSubScreen (/phat-am) shows ring only while recording and scales with rms', async () => {
    await act(async () => {
      tree = create(<ToneLabSubScreen onBack={jest.fn()} open={jest.fn()} />);
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'tone-lab-mic-ring' })).toHaveLength(0);

    await act(async () => {
      tree!.root.findByProps({ testID: 'tone-lab-mic' }).props.onPress();
      await flush();
    });
    await emitLevel({ rms: 0.05 }); // level = 0.3
    const style = ringStyleOf(tree!, 'tone-lab-mic-ring');
    expect(style.transform?.[0]?.scale).toBeCloseTo(1 + 0.3 * 0.35, 5);
    expect(style.opacity).toBeCloseTo(0.35 + 0.3 * 0.5, 5);

    await act(async () => {
      tree!.root.findByProps({ testID: 'tone-lab-mic' }).props.onPress();
      await flush();
    });
    expect(tree!.root.findAllByProps({ testID: 'tone-lab-mic-ring' })).toHaveLength(0);
  });

  test('useCallVoice updates call wave level from pcmRecordLevel events and resets on cancel', async () => {
    let voice!: ReturnType<typeof useCallVoice>;
    function CallHarness() {
      voice = useCallVoice({ onText: jest.fn(), onError: jest.fn() });
      return null;
    }
    await act(async () => {
      tree = create(<CallHarness />);
      await flush();
    });
    expect(voice.level).toBe(0);

    await act(async () => {
      await voice.start();
      await flush();
    });
    expect(voice.recording).toBe(true);

    await emitLevel({ rms: 0.1 });
    expect(voice.level).toBeCloseTo(0.6, 5);

    await act(async () => {
      voice.cancel();
      await flush();
    });
    expect(voice.level).toBe(0);
  });
});
