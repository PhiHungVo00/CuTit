import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockRequest = jest.fn();
const mockPermission = jest.fn();
const mockDevice = { liveConsent: true, liveVideoConsent: false, persona: 'tutor', uiLanguage: 'vi' };
const mockUpdate = jest.fn(async patch => { Object.assign(mockDevice, patch); });
const mockEmitterListeners = new Map<string, Array<(event?: unknown) => void>>();
const mockRemove = jest.fn();
const mockRelease = jest.fn();
const mockMedia = {
  startMic: jest.fn(async () => true),
  stopMic: jest.fn(),
  startCamera: jest.fn(async () => true),
  stopCamera: jest.fn(),
  preparePlayer: jest.fn(),
  enqueuePcm: jest.fn(),
  disposePlayer: jest.fn(),
};

jest.mock('react-native', () => ({
  AppState: { addEventListener: () => ({ remove: mockRemove }) },
  Image: 'Image', Modal: 'Modal', ScrollView: 'ScrollView', Text: 'Text', View: 'View',
  StyleSheet: { create: (styles: object) => styles },
  NativeModules: { CuTitLiveMedia: mockMedia },
  NativeEventEmitter: class {
    addListener(event: string, cb: (payload?: unknown) => void) {
      const list = mockEmitterListeners.get(event) ?? [];
      list.push(cb);
      mockEmitterListeners.set(event, list);
      return { remove: mockRemove };
    }
  },
  PermissionsAndroid: {
    PERMISSIONS: { RECORD_AUDIO: 'mic', CAMERA: 'camera' },
    RESULTS: { GRANTED: 'granted' },
    request: (...args: unknown[]) => mockPermission(...args),
  },
  Platform: { OS: 'android' },
  requireNativeComponent: () => 'CameraPreview',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: Error,
  request: (...args: unknown[]) => mockRequest(...args),
  send: jest.fn(async () => undefined),
}));
jest.mock('@vietlearning/contracts/api', () => ({}));
jest.mock('@vietlearning/shared/audio/focus', () => ({ acquireAudio: () => mockRelease }));
jest.mock('../src/audio/playSample', () => ({ getSpeechPreferences: async () => ({ dialect: 'north' }) }));
jest.mock('../src/i18n/messages', () => ({ liveCallMessages: { useT: () => (key: string) => key } }));
jest.mock('../src/lesson/learningStore', () => ({ useLearningState: () => ({}) }));
jest.mock('../src/more/DetailParts', () => ({
  DetailButton: 'DetailButton', DetailCard: 'DetailCard',
  DetailText: 'DetailText', DetailField: 'DetailField',
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  readDeviceSettings: async () => mockDevice,
  useDeviceSettings: () => mockDevice,
  updateDeviceSettings: (patch: object) => mockUpdate(patch),
}));
jest.mock('../src/sync/syncEngine', () => ({ flush: async () => true }));

const { LiveTutorCall } = require('../src/call/LiveTutorCall') as typeof import('../src/call/LiveTutorCall');

class TestSocket {
  static OPEN = 1;
  static last: TestSocket;
  readyState = TestSocket.OPEN;
  close = jest.fn();
  send = jest.fn();
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor() { TestSocket.last = this; }
  frame(payload: object) { this.onmessage?.({ data: JSON.stringify(payload) }); }
}

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
const originalSocket = globalThis.WebSocket;
let consoleError: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockEmitterListeners.clear();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.WebSocket = TestSocket as unknown as typeof WebSocket;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
  mockDevice.liveVideoConsent = false;
  mockPermission.mockResolvedValue('granted');
  mockRequest.mockImplementation(async path => path === '/v1/live/session' ? {
    sessionId: 'test',
    url: 'wss://example.test/live',
    token: 'test',
    model: 'test',
    maxSeconds: 60,
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    heartbeatSeconds: 10,
  } : {});
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  globalThis.WebSocket = originalSocket;
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

async function start(fallback = jest.fn(), video = false) {
  await act(async () => {
    renderer = create(<LiveTutorCall video={video} onBack={jest.fn()} onFallback={fallback} />);
  });
  const ws = TestSocket.last;
  await act(async () => { ws.frame({ setupComplete: {} }); });
  return ws;
}

async function press(testID: string) {
  await act(async () => { renderer!.root.findByProps({ testID }).props.onPress(); });
}

test('keeps the socket open on setup and tears down media on a dropped connection', async () => {
  const fallback = jest.fn();
  const socket = await start(fallback);
  expect(mockMedia.startMic).toHaveBeenCalledTimes(1);
  expect(socket.close).not.toHaveBeenCalled();
  await act(async () => { socket.onclose?.(); });
  expect(fallback).toHaveBeenCalledWith('connection');
  expect(mockMedia.stopMic).toHaveBeenCalledTimes(1);
  expect(mockMedia.stopCamera).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
  expect(mockRequest).toHaveBeenCalledWith('/v1/live/session/test/end', expect.anything());
});

test('voice-to-video waits for explicit consent and honors an OS camera denial', async () => {
  await start();
  mockPermission.mockResolvedValueOnce('denied');
  await press('live-camera-btn');
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(mockPermission).toHaveBeenCalledTimes(1);
  await press('live-video-consent-cancel');
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
  await press('live-camera-btn');
  await press('live-video-consent-agree');
  expect(mockUpdate).toHaveBeenCalledWith({ liveVideoConsent: true });
  expect(mockPermission).toHaveBeenLastCalledWith('camera');
  expect(mockMedia.startCamera).not.toHaveBeenCalled();
});

test('cleans up if processing a socket frame throws', async () => {
  const fallback = jest.fn();
  const socket = await start(fallback);
  mockMedia.enqueuePcm.mockImplementationOnce(() => { throw new Error('playback failed'); });
  await act(async () => {
    socket.frame({ serverContent: { modelTurn: { parts: [{ inlineData: { data: 'aQ==' } }] } } });
  });
  expect(fallback).toHaveBeenCalledWith('connection');
  expect(socket.close).toHaveBeenCalledTimes(1);
  expect(mockRelease).toHaveBeenCalledTimes(1);
});

test('shows a notice when starting the camera fails or liveCameraError fires', async () => {
  mockDevice.liveVideoConsent = true;
  mockMedia.startCamera.mockResolvedValueOnce(false);
  await start(jest.fn(), true);
  expect(renderer!.root.findByProps({ testID: 'live-notice' }).props.children).toBe('cameraUnavailable');

  mockMedia.startCamera.mockResolvedValueOnce(true);
  await press('live-camera-btn');
  expect(mockMedia.startCamera).toHaveBeenCalledTimes(2);
  expect(renderer!.root.findAllByProps({ testID: 'live-notice' })).toHaveLength(0);

  await act(async () => {
    for (const cb of mockEmitterListeners.get('liveCameraError') ?? []) cb();
  });
  expect(renderer!.root.findByProps({ testID: 'live-notice' }).props.children).toBe('cameraUnavailable');
});
