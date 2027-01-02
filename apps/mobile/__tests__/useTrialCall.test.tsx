import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { CallTarget, useTrialCall as UseTrialCallFn } from '../src/call/useTrialCall';

type AppStateListener = (state: string) => void;

const mockAppStateListeners = new Set<AppStateListener>();
const mockAppState = {
  currentState: 'active',
  addEventListener: jest.fn((_event: string, listener: AppStateListener) => {
    mockAppStateListeners.add(listener);
    return {
      remove: jest.fn(() => {
        mockAppStateListeners.delete(listener);
      }),
    };
  }),
};

const mockRequestMultiple = jest.fn<Promise<Record<string, string>>, [string[]]>();
const mockPermissionsAndroid = {
  PERMISSIONS: {
    RECORD_AUDIO: 'android.permission.RECORD_AUDIO',
    CAMERA: 'android.permission.CAMERA',
  },
  RESULTS: {
    GRANTED: 'granted',
    DENIED: 'denied',
    NEVER_ASK_AGAIN: 'never_ask_again',
  },
  requestMultiple: mockRequestMultiple,
};

const mockSocketStateListeners = new Set<(state: string) => void>();
const mockSocket = {
  state: 'offline',
  on: jest.fn(() => jest.fn()),
  onState: jest.fn((listener: (state: string) => void) => {
    mockSocketStateListeners.add(listener);
    return () => {
      mockSocketStateListeners.delete(listener);
    };
  }),
  onNotice: jest.fn(() => jest.fn()),
  connect: jest.fn(() => {
    mockSocket.state = 'online';
    mockSocketStateListeners.forEach((listener) => listener('online'));
  }),
  send: jest.fn(() => true),
  close: jest.fn(() => {
    mockSocket.state = 'offline';
    mockSocketStateListeners.clear();
  }),
};

const mockTurn = { urls: ['turn:relay.example.test'], username: 'test', credential: 'test' };
const mockStun = { urls: ['stun:stun.example.test'] };
const mockCreateNativePeer = jest.fn();

const mockSocialRest = {
  getSocialMe: jest.fn(async () => ({ chatAvailable: true, ineligible: false })),
  listFriends: jest.fn(async () => ({ friends: [] as { id: string; displayName: string }[] })),
  getConversation: jest.fn(async (id: string) => ({
    id,
    peer: { id: 'peer-1', displayName: 'Lan' },
    title: null,
  })),
  createDm: jest.fn(async () => ({
    id: 'conv-1',
    peer: { id: 'peer-1', displayName: 'Lan' },
    title: null,
  })),
  startCall: jest.fn(async () => ({
    callId: 'call-1',
    join: { mode: 'mesh', iceServers: [] as (typeof mockTurn | typeof mockStun)[] },
  })),
  joinCall: jest.fn(async () => ({
    participants: [],
    join: { mode: 'mesh', iceServers: [] },
  })),
  leaveCall: jest.fn(async () => undefined),
  declineCall: jest.fn(async () => undefined),
  getIceServers: jest.fn(async () => ({ iceServers: [] as (typeof mockTurn | typeof mockStun)[], relayAvailable: true })),
  reportCallStats: jest.fn(async () => undefined),
};

const mockCamera = { getSettings: () => ({ facingMode: 'user' }) };
const mockStream = {
  getAudioTracks: () => [{ enabled: true, stop: jest.fn() }],
  getVideoTracks: (): typeof mockCamera[] => [],
  getTracks: () => [{ enabled: true, stop: jest.fn() }],
  release: jest.fn(),
};

const mockCurrentUser = jest.fn(async () => ({
  userId: 'user-1',
  kind: 'account' as const,
  recoveryCode: null,
  providers: [],
}));

const mockSession = {
  getAccountToken: jest.fn(async () => 'token'),
  handleUnauthorized: jest.fn(async () => false),
  onUserChange: jest.fn(() => jest.fn()),
};

const mockOpenMicrophone = jest.fn(async () => mockStream);
const mockStopMicrophone = jest.fn();
const mockSwitchCamera = jest.fn(async (_stream: unknown) => false);

jest.mock('react-native', () => ({
  AppState: mockAppState,
  PermissionsAndroid: mockPermissionsAndroid,
  Platform: { OS: 'android' },
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    code?: string;
  },
}));
jest.mock('@vietlearning/api-client/social', () => ({
  createRealtime: () => mockSocket,
  createSocialRest: () => mockSocialRest,
}));
jest.mock('../src/call/transport/MeshTransport', () => ({
  MeshTransport: class {
    join;
    constructor(deps: { createPc: (config: { iceServers: unknown[] }, id: string) => unknown }) {
      this.join = jest.fn(async (info: { iceServers: unknown[] }) => {
        deps.createPc({ iceServers: info.iceServers }, 'peer-1');
      });
    }
    leave = jest.fn();
    on = jest.fn(() => jest.fn());
    setParticipants = jest.fn();
  },
}));
jest.mock('../src/auth/session', () => ({
  currentUser: () => mockCurrentUser(),
  session: mockSession,
}));
jest.mock('../src/update/realtime', () => ({
  appRealtimeDefaults: () => ({}),
}));
jest.mock('../src/i18n', () => ({
  getUiLanguage: () => 'vi',
}));
jest.mock('../src/i18n/social', () => ({
  socialCallMessages: { t: (key: string) => key },
}));
jest.mock('../src/call/nativeMedia', () => ({
  createNativePeer: (config: unknown) => mockCreateNativePeer(config),
  openMicrophone: () => mockOpenMicrophone(),
  readAudioStats: jest.fn(async () => ({ bytesSent: 0, bytesReceived: 0 })),
  restoreCallAudio: jest.fn(async () => undefined),
  setSpeakerphone: jest.fn(async () => true),
  stopMicrophone: (stream: unknown) => mockStopMicrophone(stream),
  switchCameraTrack: (stream: unknown) => mockSwitchCamera(stream),
  toggleCameraTrack: jest.fn(),
}));

const { useTrialCall } = require('../src/call/useTrialCall') as typeof import('../src/call/useTrialCall');

type TrialCallResult = ReturnType<typeof UseTrialCallFn>;

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let latest!: TrialCallResult;
let consoleError: jest.SpyInstance;

function Harness({ target }: { target: CallTarget }) {
  latest = useTrialCall(target);
  return null;
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function emitAppState(state: string) {
  mockAppState.currentState = state;
  mockAppStateListeners.forEach((listener) => listener(state));
}

async function flushMicrotasks() {
  await act(async () => {
    for (let i = 0; i < 10; i += 1) {
      await Promise.resolve();
    }
  });
}

async function mountPreparedCall(video = false) {
  await act(async () => {
    renderer = create(<Harness target={{ conversationId: 'conv-1', video }} />);
  });
  await flushMicrotasks();
  expect(latest.status).toBe('prepare');
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockAppState.currentState = 'active';
  mockAppStateListeners.clear();
  mockSocket.state = 'offline';
  mockSocketStateListeners.clear();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});

test('publishes local video on attachment and clears it on hangup and refresh', async () => {
  mockRequestMultiple.mockResolvedValueOnce({
    [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted',
    [mockPermissionsAndroid.PERMISSIONS.CAMERA]: 'granted',
  });
  const stream = { ...mockStream, getVideoTracks: () => [mockCamera] };
  mockOpenMicrophone.mockResolvedValueOnce(stream);
  await mountPreparedCall(true);
  expect(latest.localStream).toBeNull();

  await act(async () => { latest.begin(false); });
  expect(latest.localStream).toBe(stream);
  expect(latest.frontCamera).toBe(true);
  expect(latest.camOn).toBe(true);
  expect(latest.streams).toEqual({});

  await act(async () => { latest.switchCamera(); });
  expect(mockSwitchCamera).toHaveBeenCalledWith(stream);
  expect(latest.frontCamera).toBe(false);

  await act(async () => { latest.hangUp(); });
  expect(latest.localStream).toBeNull();
  expect(latest.frontCamera).toBe(false);
  expect(mockStopMicrophone).toHaveBeenCalledWith(stream);
  await act(async () => { latest.refresh(); });
  expect(latest.status).toBe('prepare');
  expect(latest.localStream).toBeNull();
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  jest.useRealTimers();
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('giữ TURN đã cấp khi yêu cầu ICE tiếp theo chỉ trả STUN', async () => {
  mockRequestMultiple.mockResolvedValueOnce({ [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted' });
  mockSocialRest.startCall.mockResolvedValueOnce({
    callId: 'call-1',
    join: { mode: 'mesh', iceServers: [mockStun, mockTurn] },
  });
  mockSocialRest.getIceServers.mockResolvedValueOnce({ iceServers: [mockStun], relayAvailable: false });
  await mountPreparedCall();
  await act(async () => { latest.begin(false); });
  expect(mockCreateNativePeer).toHaveBeenCalledWith({ iceServers: [mockStun, mockTurn] });
  expect(latest.relayOff).toBe(false);
});

test('keeps the call alive when permission dialog pauses the app and requestMultiple resolves before active', async () => {
  const permission = createDeferred<Record<string, string>>();
  mockRequestMultiple.mockReturnValueOnce(permission.promise);

  await mountPreparedCall();

  await act(async () => { latest.begin(false); });
  await flushMicrotasks();
  expect(mockRequestMultiple).toHaveBeenCalledTimes(1);

  await act(async () => { emitAppState('background'); });
  expect(latest.status).toBe('calling');

  permission.resolve({ [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted' });
  await flushMicrotasks();
  expect(latest.status).toBe('calling');
  expect(mockOpenMicrophone).toHaveBeenCalledTimes(1);
  expect(mockSocialRest.startCall).toHaveBeenCalledTimes(1);

  await act(async () => { jest.advanceTimersByTime(200); });
  await act(async () => { emitAppState('active'); });
  await act(async () => { jest.advanceTimersByTime(1_500); });

  expect(latest.status).toBe('calling');
  expect(mockSocket.send).not.toHaveBeenCalled();
  expect(mockSocialRest.leaveCall).not.toHaveBeenCalled();
});

test('hangs up immediately when leaving the app without a permission dialog', async () => {
  mockRequestMultiple.mockResolvedValueOnce({
    [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted',
  });

  await mountPreparedCall();

  await act(async () => { latest.begin(false); });
  await flushMicrotasks();
  expect(latest.status).toBe('calling');
  expect(latest.lastCallId).toBe('call-1');

  await act(async () => { emitAppState('background'); });

  expect(latest.status).toBe('ended');
  expect(latest.detail).toBe('call.endedHangup');
  expect(mockSocket.send).toHaveBeenCalledWith({ t: 'call.leave', callId: 'call-1' });
});

test('hangs up after the grace delay when truly leaving the app while the permission dialog is open', async () => {
  const permission = createDeferred<Record<string, string>>();
  mockRequestMultiple.mockReturnValueOnce(permission.promise);

  await mountPreparedCall();

  await act(async () => { latest.begin(false); });
  await flushMicrotasks();

  await act(async () => { emitAppState('background'); });
  expect(latest.status).toBe('calling');

  permission.resolve({ [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted' });
  await flushMicrotasks();
  expect(latest.status).toBe('calling');

  await act(async () => { jest.advanceTimersByTime(1_000); });

  expect(latest.status).toBe('ended');
  expect(latest.detail).toBe('call.endedHangup');
  expect(mockSocket.send).toHaveBeenCalledWith({ t: 'call.leave', callId: 'call-1' });
});

test('clears pending background timer when hanging up or unmounting', async () => {
  const firstPermission = createDeferred<Record<string, string>>();
  mockRequestMultiple.mockReturnValueOnce(firstPermission.promise);

  const setSpy = jest.spyOn(globalThis, 'setTimeout');
  const clearSpy = jest.spyOn(globalThis, 'clearTimeout');
  const graceTimer = () => {
    const index = setSpy.mock.calls.map((c) => c[1]).lastIndexOf(1000);
    expect(index).toBeGreaterThanOrEqual(0);
    return setSpy.mock.results[index].value;
  };

  await mountPreparedCall();
  await act(async () => { latest.begin(false); });
  await flushMicrotasks();
  await act(async () => { emitAppState('background'); });
  firstPermission.resolve({ [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted' });
  await flushMicrotasks();
  const pending1 = graceTimer();
  clearSpy.mockClear();
  setSpy.mockClear();

  await act(async () => { latest.hangUp(); });
  expect(clearSpy).toHaveBeenCalledWith(pending1);

  await act(async () => { renderer?.unmount(); });
  renderer = undefined;

  const secondPermission = createDeferred<Record<string, string>>();
  mockRequestMultiple.mockReturnValueOnce(secondPermission.promise);
  mockAppState.currentState = 'active';
  mockSocket.state = 'offline';

  await mountPreparedCall();
  await act(async () => { latest.begin(false); });
  await flushMicrotasks();
  await act(async () => { emitAppState('background'); });
  secondPermission.resolve({ [mockPermissionsAndroid.PERMISSIONS.RECORD_AUDIO]: 'granted' });
  await flushMicrotasks();
  const pending2 = graceTimer();
  clearSpy.mockClear();
  setSpy.mockClear();

  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  expect(clearSpy).toHaveBeenCalledWith(pending2);
});
