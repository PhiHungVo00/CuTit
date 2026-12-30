import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockWidth = 390;
const mockDevice = { persona: 'co_giao', uiLanguage: 'vi', dailyGoal: 15, aiProvidersAck: 3, voiceConsent: true, cameraConsent: true };

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined, getAllKeys: async () => [] },
}));
jest.mock('react-native', () => ({
  Modal: 'Modal',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  View: 'View',
  Image: 'Image',
  TextInput: 'TextInput',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Linking: { openSettings: jest.fn() },
  Platform: { OS: 'ios' },
  NativeModules: {},
  Keyboard: { addListener: () => ({ remove() {} }), dismiss: jest.fn() },
  useWindowDimensions: () => ({ width: mockWidth, height: 844 }),
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaInsetsContext: jest.requireActual('react').createContext(null) }));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (key: string) => key } }));
jest.mock('../src/chat/useChatVoice', () => ({
  useChatVoice: () => ({ recording: false, uploading: false, note: '', clearNote: jest.fn(), toggle: jest.fn(), start: jest.fn(), stop: jest.fn(), secondsLeft: null, hitLimit: false }),
}));
jest.mock('../src/audio/playSample', () => ({ playSample: jest.fn() }));
jest.mock('../src/audio/appAudio', () => ({ playSfx: jest.fn() }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));
jest.mock('../src/auth/session', () => ({
  session: { info: async () => null, blockedReason: () => null, onUserChange: () => () => undefined },
}));
jest.mock('../src/chat/chatGateway', () => ({
  chatOwner: async () => ({ userId: 'u1', kind: 'account' }),
  sendTurn: jest.fn(),
  summarize: jest.fn(),
}));
jest.mock('../src/lesson/learningStore', () => ({
  dayKey: () => '2026-12-30',
  recordAttempt: jest.fn(),
  useLearningState: () => ({ studySecondsByDay: { '2026-12-30': 600 }, srs: {} }),
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  useDeviceSettings: () => mockDevice,
  updateDeviceSettings: async () => undefined,
  useReduceMotion: () => true,
}));
jest.mock('@vietlearning/api-client', () => {
  class GatewayRequestError extends Error {
    kind: string; status?: number; code?: string; details?: Record<string, unknown>;
    constructor(kind: string, message: string, status?: number, code?: string, details?: Record<string, unknown>) {
      super(message);
      this.kind = kind; this.status = status; this.code = code; this.details = details;
    }
  }
  return { GatewayRequestError };
});

const { GatewayRequestError } = require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
const { ChatScreen } = require('../src/chat/ChatScreen') as typeof import('../src/chat/ChatScreen');
const { chatFailure } = require('../src/chat/chatFailure') as typeof import('../src/chat/chatFailure');

const actEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;

beforeEach(() => {
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  mockWidth = 390;
  mockDevice.persona = 'co_giao';
});
afterEach(async () => {
  await act(async () => { renderer?.unmount(); renderer = undefined; });
});

test('#4 shows Teacher Lan and hides Cu Tit avatar when persona is co_giao', async () => {
  await act(async () => { renderer = create(<ChatScreen />); });
  const json = JSON.stringify(renderer!.toJSON());
  expect(json).toContain('Cô giáo Lan');
  expect(renderer!.root.findAllByType('Image' as never)).toHaveLength(0);
});

test('#14 renders ChatAside on wide screens (>= 1180 px)', async () => {
  mockWidth = 1280;
  mockDevice.persona = 'be_cu_tit';
  await act(async () => { renderer = create(<ChatScreen onOpenRoute={jest.fn()} />); });
  expect(renderer!.root.findByProps({ testID: 'chat-aside' })).toBeTruthy();
  expect(JSON.stringify(renderer!.toJSON())).toContain('10');
});

test('#23 chatFailure formats specific resetAt time for quota_exceeded', () => {
  const resetAt = '2026-12-30T17:00:00.000Z';
  const expectedTime = new Date(resetAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const res = chatFailure(new GatewayRequestError('quota', 'quota', 429, 'quota_exceeded', { resetAt }));
  expect(res.retry).toBe(false);
  expect(res.text).toContain(expectedTime);
});
