import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockCallAudio = {
  setSpeaker: jest.fn(async () => true),
  restore: jest.fn(async () => undefined),
};

const mockTrialCall = {
  status: 'connected' as string,
  detail: null as string | null,
  friends: [] as { id: string; name: string }[],
  peerName: 'Lan',
  muted: false,
  camOn: true,
  camAvailable: false,
  speaker: false,
  stats: { bytesSent: 120, bytesReceived: 340 } as { bytesSent: number; bytesReceived: number } | null,
  video: false,
  streams: {} as Record<string, { toURL(): string }>,
  refresh: jest.fn(),
  startCall: jest.fn(),
  accept: jest.fn(),
  decline: jest.fn(),
  hangUp: jest.fn(),
  toggleMute: jest.fn(),
  toggleCamera: jest.fn(),
  switchCamera: jest.fn(),
  toggleSpeaker: jest.fn(),
};

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => undefined }),
  },
  ActivityIndicator: 'ActivityIndicator',
  Animated: {
    Value: class {
      current: number;
      constructor(v: number) {
        this.current = v;
      }
      setValue(v: number) {
        this.current = v;
      }
      stopAnimation() {}
      interpolate() {
        return 0;
      }
    },
    View: 'AnimatedView',
    loop: () => ({ start: jest.fn(), stop: jest.fn() }),
    sequence: () => ({}),
    timing: () => ({}),
  },
  Easing: { out: (fn: unknown) => fn, ease: () => 0 },
  NativeModules: { CuTitCallAudio: mockCallAudio },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
}));
jest.mock('react-native-webrtc', () => ({
  RTCView: 'RTCView',
  mediaDevices: { getUserMedia: jest.fn() },
  registerGlobals: jest.fn(),
  RTCPeerConnection: class {},
}));
jest.mock('@vietlearning/shared/audio/focus', () => ({
  acquireAudio: () => jest.fn(),
}));
jest.mock('../src/call/useTrialCall', () => ({
  useTrialCall: () => mockTrialCall,
}));
jest.mock('../src/i18n/social', () => ({
  socialCallMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/i18n/shell', () => ({
  shellFullMessages: { useT: () => (key: string) => key },
  spotlightMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
}));
jest.mock('../src/more/DetailParts', () => ({
  DetailButton: 'DetailButton',
}));

const { CallScreen } = require('../src/screens/CallScreen') as typeof import('../src/screens/CallScreen');
const {
  restoreCallAudio,
  setSpeakerphone,
  switchCameraTrack,
  toggleCameraTrack,
} = require('../src/call/nativeMedia') as typeof import('../src/call/nativeMedia');

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
  Object.assign(mockTrialCall, {
    status: 'connected',
    detail: null,
    friends: [],
    peerName: 'Lan',
    muted: false,
    camOn: true,
    camAvailable: false,
    speaker: false,
    stats: { bytesSent: 120, bytesReceived: 340 },
    video: false,
    streams: {},
  });
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('renders pulsing rings and big icon buttons when ringing incoming call', async () => {
  mockTrialCall.status = 'ringing';
  mockTrialCall.video = false;

  await act(async () => {
    renderer = create(<CallScreen onBack={jest.fn()} />);
  });

  expect(renderer!.root.findByProps({ testID: 'call-pulse-ring-1' })).toBeTruthy();
  expect(renderer!.root.findByProps({ testID: 'call-pulse-ring-2' })).toBeTruthy();
  expect(renderer!.root.findByProps({ testID: 'call-status' })).toBeTruthy();
  expect(renderer!.root.findByProps({ testID: 'call-stats' })).toBeTruthy();

  await act(async () => { renderer!.root.findByProps({ testID: 'call-decline' }).props.onPress(); });
  expect(mockTrialCall.decline).toHaveBeenCalledTimes(1);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-accept' }).props.onPress(); });
  expect(mockTrialCall.accept).toHaveBeenCalledTimes(1);
});

test('renders mute, speaker, camera toggle, flip camera, and hangup controls in video call', async () => {
  mockTrialCall.status = 'connected';
  mockTrialCall.video = true;
  mockTrialCall.camAvailable = true;
  mockTrialCall.camOn = true;

  await act(async () => {
    renderer = create(<CallScreen onBack={jest.fn()} />);
  });

  expect(renderer!.root.findAllByProps({ testID: 'call-pulse-ring-1' })).toHaveLength(0);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-mute' }).props.onPress(); });
  expect(mockTrialCall.toggleMute).toHaveBeenCalledTimes(1);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-speaker' }).props.onPress(); });
  expect(mockTrialCall.toggleSpeaker).toHaveBeenCalledTimes(1);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-camera' }).props.onPress(); });
  expect(mockTrialCall.toggleCamera).toHaveBeenCalledTimes(1);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-flip-cam' }).props.onPress(); });
  expect(mockTrialCall.switchCamera).toHaveBeenCalledTimes(1);

  await act(async () => { renderer!.root.findByProps({ testID: 'call-hangup' }).props.onPress(); });
  expect(mockTrialCall.hangUp).toHaveBeenCalledTimes(1);
});

test('nativeMedia helpers toggle speakerphone, camera track, and switch camera safely', async () => {
  expect(await setSpeakerphone(true)).toBe(true);
  expect(mockCallAudio.setSpeaker).toHaveBeenCalledWith(true);

  await restoreCallAudio();
  expect(mockCallAudio.restore).toHaveBeenCalledTimes(1);

  const track = { enabled: true, _switchCamera: jest.fn() };
  const stream = { getVideoTracks: () => [track] } as unknown as Parameters<typeof toggleCameraTrack>[0];

  expect(toggleCameraTrack(stream, false)).toBe(false);
  expect(track.enabled).toBe(false);

  expect(toggleCameraTrack(stream, true)).toBe(true);
  expect(track.enabled).toBe(true);

  expect(switchCameraTrack(stream)).toBe(true);
  expect(track._switchCamera).toHaveBeenCalledTimes(1);
});
