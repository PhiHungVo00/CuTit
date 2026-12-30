import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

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

const mockStart = jest.fn(async () => undefined);
const mockStop = jest.fn(async () => undefined);
jest.mock('../src/record/usePcmRecorder', () => ({
  usePcmRecorder: () => ({
    state: 'idle',
    result: null,
    error: null,
    errorCode: null,
    start: mockStart,
    stop: mockStop,
    cancel: jest.fn(async () => undefined),
    endpointSupported: false,
  }),
}));

const mockSend = jest.fn();
const mockRecordAttempt = jest.fn();
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => ({ userId: 'u1', kind: 'account' }),
    blockedReason: () => null,
    onUserChange: () => () => undefined,
  },
}));
jest.mock('../src/chat/chatGateway', () => ({
  chatOwner: async () => ({ userId: 'u1', kind: 'account' }),
  sendTurn: (...args: unknown[]) => mockSend(...args),
  summarize: jest.fn(),
  transcribe: jest.fn(),
}));
jest.mock('../src/lesson/learningStore', () => ({
  recordAttempt: (...args: unknown[]) => mockRecordAttempt(...args),
}));
const mockDevice = { voiceConsent: true, cameraConsent: true, uiLanguage: 'vi', aiProvidersAck: 3 };
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice,
  useDeviceSettings: () => mockDevice,
  updateDeviceSettings: async (patch: object) => { Object.assign(mockDevice, patch); },
}));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (k: string) => k } }));
jest.mock('../src/ui/appAlert', () => ({ appAlert: jest.fn() }));
jest.mock('react-native', () => ({
  Platform: { OS: 'ios' },
}));

const { useChatVoice } = require('../src/chat/useChatVoice') as typeof import('../src/chat/useChatVoice');
const { useConversation } = require('../src/chat/useConversation') as typeof import('../src/chat/useConversation');
const { appendRealChatTurn, clearLocalChatHistory } = require('../src/chat/historyStore') as typeof import('../src/chat/historyStore');

const actEnv = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise<void>(r => setTimeout(r, 0));
};

let renderer: ReactTestRenderer | undefined;

beforeEach(async () => {
  actEnv.IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  mockStorage.clear();
  mockDevice.voiceConsent = true;
  mockSend.mockResolvedValue({ type: 'done', mock: false, reply: 'Xin chào bạn!', completedTasks: [], newWords: [] });
  await clearLocalChatHistory('u1');
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); renderer = undefined; await tick(); });
});

test('#8 useChatVoice allows recording on iOS instead of blocking by Platform.OS', async () => {
  let voice!: ReturnType<typeof useChatVoice>;
  function Probe() { voice = useChatVoice(jest.fn()); return null; }
  await act(async () => { renderer = create(<Probe />); await tick(); });
  await act(async () => { voice.toggle(); await tick(); });
  expect(mockStart).toHaveBeenCalledTimes(1);
  expect(voice.note).toBe('');
});

test('#3 & #5 useConversation forwards scenarioId and calls recordAttempt(conversation)', async () => {
  let chat!: ReturnType<typeof useConversation>;
  function Probe() { chat = useConversation({ scenarioId: 'sc3' }); return null; }
  await act(async () => { renderer = create(<Probe />); await tick(); });
  await act(async () => { chat.send('Xin chào'); await tick(); });
  expect(mockSend).toHaveBeenCalledWith(
    expect.objectContaining({ userId: 'u1' }),
    expect.objectContaining({ scenarioId: 'sc3', userText: 'Xin chào' }),
    expect.any(Function),
    expect.anything(),
  );
  expect(mockRecordAttempt).toHaveBeenCalledWith('conversation', true);
});

test('#3 useConversation opens initialConversationId from local history', async () => {
  await appendRealChatTurn('u1', {
    id: 'conv-42',
    turnsSince: 1,
    mock: false,
    user: { id: 1, role: 'user', text: 'Câu cũ' },
    tutor: { id: 2, role: 'tutor', text: 'Đáp cũ' },
  }, () => true);
  let chat!: ReturnType<typeof useConversation>;
  function Probe() { chat = useConversation({ initialConversationId: 'conv-42' }); return null; }
  await act(async () => { renderer = create(<Probe />); await tick(); });
  expect(chat.conversation.id).toBe('conv-42');
  expect(chat.conversation.messages.map(m => m.text)).toEqual(['Câu cũ', 'Đáp cũ']);
});

test('#5 quick_replies action does not call recordAttempt', async () => {
  let chat!: ReturnType<typeof useConversation>;
  function Probe() { chat = useConversation(); return null; }
  await act(async () => { renderer = create(<Probe />); await tick(); });
  await act(async () => {
    chat.send('Chào bạn', { uiAction: { blockId: 'b1', blockType: 'quick_replies', action: 'answer' } });
    await tick();
  });
  expect(mockRecordAttempt).not.toHaveBeenCalled();
});
