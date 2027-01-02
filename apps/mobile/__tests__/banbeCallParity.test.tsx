import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockPlaySfx = jest.fn();
const mockOpenSettings = jest.fn(async () => undefined);
const mockAppListeners = new Set<(state: string) => void>();
let mockAppState = 'active';
let mockSfx = true;
let mockAudioBusy = false;

type FakeFrame = { t: string; callId?: string; from?: { id: string; displayName: string }; kind?: string; cid?: string };
const mockFrameListeners = new Set<(f: FakeFrame) => void>();
const mockStateListeners = new Set<(s: string) => void>();
let mockSocketState = 'online';

jest.mock('react-native', () => ({
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => true,
    addEventListener: () => ({ remove: () => undefined }),
  },
  ActivityIndicator: 'ActivityIndicator',
  Animated: {
    Value: class {
      setValue() {}
      stopAnimation() {}
      interpolate() { return 0; }
    },
    View: 'AnimatedView',
    loop: () => ({ start: jest.fn(), stop: jest.fn() }),
    sequence: () => ({}),
    timing: () => ({}),
  },
  AppState: {
    get currentState() { return mockAppState; },
    addEventListener: (_: string, cb: (state: string) => void) => {
      mockAppListeners.add(cb);
      return { remove: () => mockAppListeners.delete(cb) };
    },
  },
  Easing: { out: (fn: unknown) => fn, ease: () => 0 },
  Linking: { openSettings: () => mockOpenSettings() },
  NativeModules: {},
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StatusBar: 'StatusBar',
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
}));

jest.mock('@vietlearning/shared/audio/focus', () => ({
  isAudioBusy: () => mockAudioBusy,
}));

jest.mock('@vietlearning/api-client/social', () => ({
  createRealtime: () => ({
    get state() { return mockSocketState; },
    on: (cb: (f: FakeFrame) => void) => { mockFrameListeners.add(cb); return () => mockFrameListeners.delete(cb); },
    onState: (cb: (s: string) => void) => { mockStateListeners.add(cb); return () => mockStateListeners.delete(cb); },
    connect: jest.fn(),
    close: jest.fn(),
  }),
}));

jest.mock('../src/audio/appAudio', () => ({
  playSfx: (id: string) => mockPlaySfx(id),
}));

jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ sfx: mockSfx, uiLanguage: 'vi' }),
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: 'u1', kind: 'account' }),
    getAccountToken: async () => 'tok',
    onUserChange: () => () => undefined,
  },
}));

jest.mock('../src/update/realtime', () => ({ appRealtimeDefaults: () => ({}) }));
jest.mock('../src/friends/SocialRoutes', () => ({
  social: { getSocialMe: async () => ({ chatAvailable: true, ineligible: null }) },
}));
jest.mock('../src/friends/useInboxRealtime', () => ({
  invalidateInboxFromRealtime: jest.fn(),
  publishRealtimeConnectionState: jest.fn(),
}));
jest.mock('../src/friends/FriendAvatar', () => ({ FriendAvatar: 'FriendAvatar' }));
jest.mock('../src/friends/ReportForm', () => ({ ReportForm: 'ReportForm' }));
jest.mock('../src/i18n/social', () => ({
  socialCallMessages: { useT: () => (k: string) => k },
  socialFullMessages: { useT: () => (k: string) => k },
}));
jest.mock('../src/i18n/shell', () => ({
  shellFullMessages: { useT: () => (k: string) => k },
  spotlightMessages: { useT: () => (k: string) => k },
}));
jest.mock('../src/i18n', () => ({ useUiLanguage: () => 'vi' }));
jest.mock('../src/more/DetailParts', () => ({ DetailButton: 'DetailButton' }));
jest.mock('../src/more/MoreParts', () => ({ MoreZoneHeader: 'MoreZoneHeader' }));
jest.mock('../src/more/WebControls', () => ({
  PrimaryButton: ({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) =>
    require('react').createElement('PrimaryButton', { label, onPress, testID }),
  QuietButton: ({ label, onPress, testID }: { label: string; onPress?: () => void; testID?: string }) =>
    require('react').createElement('QuietButton', { label, onPress, testID }),
}));

const mockCallState = {
  status: 'prepare' as string,
  detail: null as string | null,
  friends: [],
  peerName: 'Lan',
  peerId: '22222222-2222-4222-8222-222222222222',
  lastCallId: null,
  muted: false,
  camOn: false,
  camAvailable: false,
  speaker: false,
  listenOnly: false,
  relayOff: false,
  stats: null,
  video: false,
  streams: {},
  localStream: null,
  frontCamera: false,
  refresh: jest.fn(),
  startCall: jest.fn(),
  accept: jest.fn(),
  begin: jest.fn(),
  switchToVideo: jest.fn(),
  decline: jest.fn(),
  hangUp: jest.fn(),
  toggleMute: jest.fn(),
  toggleCamera: jest.fn(),
  switchCamera: jest.fn(),
  toggleSpeaker: jest.fn(),
};

jest.mock('../src/call/useTrialCall', () => ({
  useTrialCall: () => mockCallState,
}));

import { useIncomingCall } from '../src/friends/useIncomingCall';
import { CallScreen } from '../src/screens/CallScreen';
import { PulseRings } from '../src/call/CallStage';

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  mockAppState = 'active';
  mockSfx = true;
  mockAudioBusy = false;
  mockSocketState = 'online';
  mockFrameListeners.clear();
  mockStateListeners.clear();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useIncomingCall ringtone (#12)', () => {
  test('repeats thong_bao while ringing and stops on call.end or clear', async () => {
    let hook!: ReturnType<typeof useIncomingCall>;
    function Probe() {
      hook = useIncomingCall(true);
      return null;
    }
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<Probe />);
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    await act(async () => {
      mockFrameListeners.forEach(fn => fn({ t: 'call.invite', callId: 'c1', cid: 'conv1', kind: 'voice', from: { id: 'p1', displayName: 'Lan' } }));
    });
    expect(mockPlaySfx).toHaveBeenCalledTimes(1);
    expect(mockPlaySfx).toHaveBeenCalledWith('thong_bao');

    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(mockPlaySfx).toHaveBeenCalledTimes(2);

    await act(async () => {
      mockFrameListeners.forEach(fn => fn({ t: 'call.end', callId: 'c1' }));
      jest.advanceTimersByTime(6000);
    });
    expect(mockPlaySfx).toHaveBeenCalledTimes(2);

    await act(async () => {
      mockFrameListeners.forEach(fn => fn({ t: 'call.invite', callId: 'c2', cid: 'conv1', kind: 'voice', from: { id: 'p1', displayName: 'Lan' } }));
    });
    expect(mockPlaySfx).toHaveBeenCalledTimes(3);
    await act(async () => {
      hook.clear();
      jest.advanceTimersByTime(6000);
    });
    expect(mockPlaySfx).toHaveBeenCalledTimes(3);
    await act(async () => { tree.unmount(); });
  });
});

describe('CallScreen prepare / denied / listenOnly / relayOff / avatar (#13, #14, #15)', () => {
  test('renders prepare stage with rationale, toVideo, and real FriendAvatar', async () => {
    Object.assign(mockCallState, { status: 'prepare', video: false, listenOnly: false, relayOff: false });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<CallScreen target={{ conversationId: 'conv1', video: false }} onBack={jest.fn()} />);
    });
    expect(tree.root.findByProps({ testID: 'call-prepare-rationale' })).toBeTruthy();
    const controls = tree.root.findByProps({ testID: 'call-controls' });
    expect(controls.props.style).toMatchObject({ flexDirection: 'row', flexWrap: 'nowrap' });
    expect(controls.findByProps({ testID: 'call-prepare-start', accessibilityRole: 'button' }).props.accessibilityLabel)
      .toBe('call.start');
    expect(tree.root.findByType('FriendAvatar' as React.ElementType).props.id).toBe(mockCallState.peerId);

    await act(async () => {
      tree.root.findByProps({ testID: 'call-prepare-to-video' }).props.onPress();
      tree.root.findByProps({ testID: 'call-prepare-start' }).props.onPress();
    });
    expect(mockCallState.switchToVideo).toHaveBeenCalledTimes(1);
    expect(mockCallState.begin).toHaveBeenCalledWith(false);
    await act(async () => { tree.unmount(); });
  });

  test('renders denied stage with openSettings, tryAgain, and listenOnly', async () => {
    Object.assign(mockCallState, { status: 'denied' });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<CallScreen target={{ conversationId: 'conv1', video: false }} onBack={jest.fn()} />);
    });
    await act(async () => {
      tree.root.findByProps({ testID: 'call-open-settings' }).props.onPress();
      tree.root.findByProps({ testID: 'call-try-again' }).props.onPress();
      tree.root.findByProps({ testID: 'call-listen-only' }).props.onPress();
    });
    expect(mockOpenSettings).toHaveBeenCalledTimes(1);
    expect(mockCallState.begin).toHaveBeenCalledWith(false);
    expect(mockCallState.begin).toHaveBeenCalledWith(true);
    await act(async () => { tree.unmount(); });
  });

  test('renders listenOnly badge, relayOff warning, and active toVideo button', async () => {
    Object.assign(mockCallState, { status: 'connected', video: false, camAvailable: false, listenOnly: true, relayOff: true });
    let tree!: ReactTestRenderer;
    await act(async () => {
      tree = create(<CallScreen target={{ conversationId: 'conv1', video: false }} onBack={jest.fn()} />);
    });
    expect(tree.root.findByProps({ testID: 'call-listen-only-badge' })).toBeTruthy();
    expect(tree.root.findByProps({ testID: 'call-relay-off' })).toBeTruthy();
    await act(async () => {
      tree.root.findByProps({ testID: 'call-to-video' }).props.onPress();
    });
    expect(mockCallState.switchToVideo).toHaveBeenCalledTimes(1);
    await act(async () => { tree.unmount(); });
  });

  // Màn gọi thoại và video trên RN dùng chung khung toàn màn hình.
  test.each([false, true])('shares the full-screen stage and warning overlays when video=%s', async (video) => {
    Object.assign(mockCallState, { status: 'connecting', video, listenOnly: true, relayOff: true });
    let tree!: ReactTestRenderer;
    const insets = { top: 36, right: 0, bottom: 24, left: 0 };
    await act(async () => {
      tree = create(<CallScreen target={{ conversationId: 'conv1', video }} insets={insets} />);
    });
    const stage = tree.root.findByProps({ testID: 'call-stage' });
    expect(stage.findByType('FriendAvatar' as React.ElementType).props.id).toBe(mockCallState.peerId);
    expect(stage.findByType(PulseRings).props.active).toBe(true);
    expect(stage.findByProps({ testID: 'call-listen-only-badge' })).toBeTruthy();
    expect(stage.findByProps({ testID: 'call-relay-off' })).toBeTruthy();
    expect(stage.findAllByProps({ testID: 'call-stats' })).toHaveLength(0);
    expect(stage.findByProps({ testID: 'call-header' }).props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ paddingTop: 44 })]),
    );
    expect(stage.findByProps({ testID: 'call-footer' }).props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ paddingBottom: 40 })]),
    );
    await act(async () => { tree.unmount(); });
  });
});
