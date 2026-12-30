import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { EventBus } from '@vietlearning/shared';

const mockStorage = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (k: string) => mockStorage.get(k) ?? null,
    setItem: async (k: string, v: string) => { mockStorage.set(k, v); },
    removeItem: async (k: string) => { mockStorage.delete(k); },
    getAllKeys: async () => [...mockStorage.keys()],
  },
}));

const mockRequest = jest.fn();
const mockFlush = jest.fn(async () => true);
const mockLearning = { onboarding: { level: 4 } };
const mockDevice = { persona: 'be_cu_tit', correctionLevel: 'gentle', voiceConsent: true, uiLanguage: 'vi', aiProvidersAck: 3, cameraConsent: true };
const mockSpeech = { dialect: 'south' as const, speed: 1, voiceId: 'vi-VN-Standard-C' };

jest.mock('@vietlearning/api-client', () => {
  class GatewayRequestError extends Error {
    kind: string; status?: number; code?: string; details?: Record<string, unknown>;
    constructor(kind: string, message: string, status?: number, code?: string, details?: Record<string, unknown>) {
      super(message);
      this.kind = kind; this.status = status; this.code = code; this.details = details;
    }
  }
  return {
    GatewayRequestError,
    kindForStatus: (s: number) => s >= 500 ? 'server' : 'invalid-request',
    request: (...args: unknown[]) => mockRequest(...args),
  };
});
jest.mock('@vietlearning/api-client/config', () => ({
  gatewayConfig: () => ({ baseUrl: 'http://localhost:4000', timeoutMs: 5000 }),
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: 'u1', kind: 'account' }),
    getToken: async () => 'tok',
    getUserToken: async () => 'tok',
    blockedReason: () => null,
    onUserChange: () => () => undefined,
  },
}));
jest.mock('../src/lesson/learningStore', () => ({
  getLearningState: () => mockLearning,
  recordAttempt: jest.fn(),
}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  readDeviceSettings: async () => mockDevice,
  useDeviceSettings: () => mockDevice,
}));
jest.mock('../src/audio/playSample', () => ({
  getSpeechPreferences: async () => mockSpeech,
}));
jest.mock('../src/sync/syncEngine', () => ({
  flush: () => mockFlush(),
}));
jest.mock('../src/update/bridge', () => ({ handleUpdateRequiredBody: jest.fn() }));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (k: string) => k } }));
jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  Text: 'Text',
  View: 'View',
  StyleSheet: { create: (s: object) => s },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));

const { GatewayRequestError } = require('@vietlearning/api-client') as typeof import('@vietlearning/api-client');
const { sendTurn, transcribe } = require('../src/chat/chatGateway') as typeof import('../src/chat/chatGateway');
const { archiveFailedChatText, appendRealChatTurn, listChatHistory, clearLocalChatHistory } = require('../src/chat/historyStore') as typeof import('../src/chat/historyStore');
const { ListenControls } = require('../src/chat/ListenControls') as typeof import('../src/chat/ListenControls');

const actEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;

beforeEach(async () => {
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  mockStorage.clear();
  mockFlush.mockResolvedValue(true);
  await clearLocalChatHistory('u1');
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); renderer = undefined; });
});

test('#1 & #2 sendTurn sends targetDialect and learnerLevel', async () => {
  const sentBodies: string[] = [];
  class FakeXHR {
    status = 200;
    responseText = 'data: {"type":"done","turnId":"00000000-0000-4000-8000-000000000002","reply":"Chào","completedTasks":[],"mock":false,"newWords":[]}\n\n';
    onprogress: (() => void) | null = null;
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    open() {}
    setRequestHeader() {}
    abort() {}
    send(body: string) {
      sentBodies.push(body);
      queueMicrotask(() => this.onprogress?.());
    }
  }
  const origXHR = globalThis.XMLHttpRequest;
  (globalThis as unknown as { XMLHttpRequest: typeof FakeXHR }).XMLHttpRequest = FakeXHR;
  try {
    await sendTurn(
      { userId: 'u1', kind: 'account' },
      { sessionId: '00000000-0000-4000-8000-000000000001', userText: 'Chào bạn', history: [] },
      jest.fn(),
      new AbortController().signal,
    );
  } finally {
    globalThis.XMLHttpRequest = origXHR;
  }
  const parsed = JSON.parse(sentBodies[0]);
  expect(parsed.targetDialect).toBe('south');
  expect(parsed.learnerLevel).toBe(4);
  expect(parsed.dialect).toBeUndefined();
});

test('#6 transcribe flushes consent sync and retries once on voice_consent_required', async () => {
  mockRequest
    .mockRejectedValueOnce(new GatewayRequestError('invalid-request', 'consent', 403, 'voice_consent_required'))
    .mockResolvedValueOnce({ text: 'Xin chào', mock: false });
  const res = await transcribe('/tmp/a.wav', new AbortController().signal);
  expect(res.text).toBe('Xin chào');
  expect(mockFlush).toHaveBeenCalledTimes(2);
  expect(mockRequest).toHaveBeenCalledTimes(2);
});

test('#11 archiveFailedChatText stores failed text only and promotes on real turn completion', async () => {
  expect(await archiveFailedChatText('u1', {
    id: 'conv-f',
    turnsSince: 0,
    user: { id: 1, text: 'Tin gửi lỗi' },
  }, () => true)).toBe(true);
  const afterFail = await listChatHistory('u1', () => true);
  expect(afterFail[0].messages).toEqual([{ id: 1, role: 'user', text: 'Tin gửi lỗi', status: 'failed' }]);

  expect(await appendRealChatTurn('u1', {
    id: 'conv-f',
    turnsSince: 1,
    mock: false,
    user: { id: 1, role: 'user', text: 'Tin gửi lỗi' },
    tutor: { id: 2, role: 'tutor', text: 'Trả lời sau thử lại' },
  }, () => true)).toBe(true);
  const promoted = await listChatHistory('u1', () => true);
  expect(promoted[0].messages).toEqual([
    { id: 1, role: 'user', text: 'Tin gửi lỗi' },
    { id: 2, role: 'tutor', text: 'Trả lời sau thử lại' },
  ]);
});

test('#12 ListenControls shows inline error when playback returns false', async () => {
  const onListen = jest.fn(async () => false);
  await act(async () => {
    renderer = create(<ListenControls label="Nghe" slowLabel="Nghe chậm" onListen={onListen} />);
  });
  await act(async () => {
    renderer!.root.findAllByProps({ accessibilityRole: 'button' })[0].props.onPress();
  });
  const text = JSON.stringify(renderer!.toJSON());
  expect(text).toContain('Chưa phát được âm thanh.');
  expect(onListen).toHaveBeenCalledWith(false);
});

test('#13 EventBus emits cutit:thinking and agent.ui.action payloads', () => {
  const seen: string[] = [];
  const off1 = EventBus.getInstance().subscribe('cutit:thinking', () => seen.push('thinking'));
  const off2 = EventBus.getInstance().subscribe('agent.ui.action', () => seen.push('action'));
  try {
    EventBus.getInstance().emit('cutit:thinking', { thinking: true });
    EventBus.getInstance().emit('agent.ui.action', { blockId: 'b1', action: 'answer', payload: {} });
    expect(seen).toEqual(['thinking', 'action']);
  } finally {
    off1();
    off2();
  }
});
