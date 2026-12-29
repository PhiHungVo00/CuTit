import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import {
  appendRealChatTurn, clearLocalChatHistory, deleteChatHistory, listChatHistory,
  saveChatSummary,
} from '../src/chat/historyStore';
import { useConversation } from '../src/chat/useConversation';
import { ChatHistoryScreen } from '../src/chat/ChatHistoryScreen';
import { ChatScreen } from '../src/chat/ChatScreen';
import { conversationMessages } from '../src/i18n/tools';
import { setUiLanguage } from '../src/i18n';

jest.mock('react-native', () => ({ Modal: 'Modal', Pressable: 'Pressable', ScrollView: 'ScrollView', Text: 'Text', View: 'View', Image: 'Image', TextInput: 'TextInput', KeyboardAvoidingView: 'KeyboardAvoidingView', Platform: { OS: 'ios' }, NativeModules: {}, Keyboard: { addListener: () => ({ remove() {} }), dismiss: jest.fn() }, useWindowDimensions: () => ({ width: 390 }), StyleSheet: { create: (styles: object) => styles } }));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaInsetsContext: jest.requireActual('react').createContext(null) }));
jest.mock('../src/shell/serviceStatus', () => ({ serviceMessages: { t: (key: string) => key } }));
jest.mock('../src/chat/useChatVoice', () => ({ useChatVoice: () => ({ recording: false, uploading: false, note: '', clearNote: jest.fn(), toggle: jest.fn(), toggleBound: jest.fn(), showFailure: jest.fn() }) }));
jest.mock('../src/audio/playSample', () => ({ playSample: jest.fn() }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/chat/ChatIcon', () => ({ ChatIcon: 'ChatIcon' }));

const mockStorage = new Map<string, string>();
const mockGet = jest.fn(async (key: string) => mockStorage.get(key) ?? null);
const mockSet = jest.fn(async (key: string, value: string) => void mockStorage.set(key, value));
const mockRemove = jest.fn(async (key: string) => void mockStorage.delete(key));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: (key: string) => mockGet(key), setItem: (key: string, value: string) => mockSet(key, value),
    removeItem: (key: string) => mockRemove(key), getAllKeys: async () => [...mockStorage.keys()] },
}));
type Owner = { userId: string; kind: 'account' | 'guest' };
let mockOwner: Owner | null = { userId: 'alice', kind: 'account' };
let mockBlocked: string | null = null;
const mockListeners = new Set<(event: { reason: string; userId: string | null }) => void>();
const mockSend = jest.fn();
const mockSummary = jest.fn();
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => mockOwner, blockedReason: () => mockBlocked,
    onUserChange: (cb: (event: { reason: string; userId: string | null }) => void) => {
      mockListeners.add(cb); return () => mockListeners.delete(cb);
    },
  },
}));
jest.mock('../src/chat/chatGateway', () => ({
  chatOwner: async () => mockOwner,
  sendTurn: (...args: unknown[]) => mockSend(...args),
  summarize: (...args: unknown[]) => mockSummary(...args),
}));
const mockDevice = { uiLanguage: 'vi', aiProvidersAck: 3, voiceConsent: true, cameraConsent: true };
jest.mock('@vietlearning/api-client', () => ({...jest.requireActual('@vietlearning/api-client'), request: async (path: string) => {
  if (path !== '/v1/sync') throw Error('unexpected path');
  return { snapshot: { userId: mockOwner?.userId, consents:[{ key:'camera', version:'2' },{key:'voice',version:'4'}] } };
}}));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => mockDevice, readDeviceSettings: async () => mockDevice, subscribeDeviceSettingsChanges: () => () => undefined, useDeviceSettings: () => ({ uiLanguage: 'vi' }), updateDeviceSettings: async (patch: object) => { Object.assign(mockDevice, patch); }, useReduceMotion: () => true,
}));

const yes = () => true;
const turn = (id: string, userId = 1, tutorId = 2) => ({
  id, turnsSince: 1, mock: false,
  user: { id: userId, role: 'user' as const, text: 'Câu hỏi thật' },
  tutor: { id: tutorId, role: 'tutor' as const, text: 'Trả lời thật' },
});
const done = { mock: false, reply: 'Trả lời thật' };
const tick = async () => {
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await new Promise<void>(r => setTimeout(r, 0));
};
let renderer: ReactTestRenderer | undefined;
let api: ReturnType<typeof useConversation>;
function Probe() { api = useConversation(); return null; }
async function mount() { await act(async () => { renderer = create(<Probe />); await tick(); }); }
async function unmount() { await act(async () => { renderer?.unmount(); renderer = undefined; await tick(); }); }
function change(owner: Owner | null, reason: string) {
  mockOwner = owner;
  mockListeners.forEach(cb => cb({ reason, userId: owner?.userId ?? null }));
}
beforeEach(() => {
  mockStorage.clear(); jest.clearAllMocks(); mockListeners.clear();
  mockBlocked = null; mockOwner = { userId: 'alice', kind: 'account' };
  mockSend.mockResolvedValue(done);
  setUiLanguage('vi');
});
afterEach(async () => { await unmount(); await clearLocalChatHistory('alice'); await clearLocalChatHistory('bob'); });

test('stores only completed real paired text, strips media/token/raw legacy payload, verifies owner isolation', async () => {
  const item = turn('one');
  const user = { ...item.user, image: { base64: 'PRIVATE_IMAGE', uri: 'file:///private' }, accessToken: 'PRIVATE_TOKEN' };
  const tutor = { ...item.tutor, blocks: [{ id: 'legacy', type: 'culture_pill' as const, title: 'Gợi ý', payload: { tip: 'Chào', image: 'PRIVATE_IMAGE', url: 'https://evil.example' } }] };
  expect(await appendRealChatTurn('alice', { ...item, user, tutor }, yes)).toBe(true);
  expect(await appendRealChatTurn('alice', { ...turn('mock'), mock: true }, yes)).toBe(false);
  expect(await appendRealChatTurn('alice', { ...turn('failed'), user: { ...item.user, failure: 'failed' } }, yes)).toBe(false);
  expect(await appendRealChatTurn('alice', { ...turn('pending'), tutor: { ...item.tutor, pending: true } }, yes)).toBe(false);
  expect(await appendRealChatTurn('alice', { ...item, user, tutor }, yes)).toBe(false);
  const rows = await listChatHistory('alice', yes);
  expect(rows.map(r => r.id)).toEqual(['one']);
  expect(rows[0].messages).toHaveLength(2);
  expect(rows[0].messages[1].blocks?.[0].payload).toEqual({ tip: 'Chào' });
  expect([...mockStorage.values()].join('')).not.toMatch(/PRIVATE_|evil\.example|file:\/\//);
  expect(await listChatHistory('bob', yes)).toEqual([]);
});

test('roleplay metadata is real text only and deleting one/all does not affect another owner', async () => {
  await appendRealChatTurn('alice', { ...turn('role'), scenarioId: 'sc1' }, yes);
  await appendRealChatTurn('alice', turn('other'), yes);
  await appendRealChatTurn('bob', turn('role'), yes);
  await saveChatSummary('alice', 'role', 'Tóm tắt thật', 0, yes);
  expect((await listChatHistory('alice', yes)).find(r => r.id === 'role')).toMatchObject({ scenarioId: 'sc1', summary: 'Tóm tắt thật', turnsSince: 0 });
  await deleteChatHistory('alice', yes, 'role');
  expect((await listChatHistory('alice', yes)).map(r => r.id)).toEqual(['other']);
  await deleteChatHistory('alice', yes);
  expect(await listChatHistory('alice', yes)).toEqual([]);
  expect((await listChatHistory('bob', yes)).map(r => r.id)).toEqual(['role']);
  await appendRealChatTurn('alice', turn('retained-A'), yes);
  await clearLocalChatHistory('bob');
  expect(await listChatHistory('bob', yes)).toEqual([]);
  expect((await listChatHistory('alice', yes)).map(r => r.id)).toEqual(['retained-A']);
  mockGet.mockClear(); mockRemove.mockClear();
  await clearLocalChatHistory(undefined);
  expect(mockGet).not.toHaveBeenCalled(); expect(mockRemove).not.toHaveBeenCalled();
});

test('queued stale owner write cannot resurrect archive after local device cleanup; unrelated keys remain', async () => {
  mockStorage.set('unrelated', 'unchanged');
  let release!: (value: string | null) => void;
  let started!: () => void;
  const entered = new Promise<void>(r => { started = r; });
  mockGet.mockImplementationOnce(() => new Promise(r => { release = r; started(); }));
  const pending = appendRealChatTurn('alice', turn('stale'), yes);
  await entered;
  const clearing = clearLocalChatHistory('alice');
  release(null);
  expect(await pending).toBe(false);
  await clearing;
  expect(await listChatHistory('alice', yes)).toEqual([]);
  expect(mockStorage.get('unrelated')).toBe('unchanged');
});

test('actual completed turn persists after screen remount, failed/mock turn only remains retryable in UI', async () => {
  await mount();
  await act(async () => { api.send('Câu hỏi thật'); await tick(); });
  expect(api.rows).toHaveLength(1);
  const id = api.rows[0].id;
  await unmount(); await mount();
  expect(api.rows.map(r => r.id)).toEqual([id]);
  await act(async () => { api.open(api.rows[0]); await tick(); });
  expect(api.conversation.messages.map(m => m.text)).toEqual(['Câu hỏi thật', 'Trả lời thật']);
  mockSend.mockResolvedValueOnce({ mock: true, reply: 'Trả lời giả' });
  await act(async () => { api.send('Thử lại thật'); await tick(); });
  expect(api.conversation.messages.at(-1)).toMatchObject({ text: 'Thử lại thật', failure: { retry: true } });
  expect(api.rows[0].messages.map(m => m.text)).toEqual(['Câu hỏi thật', 'Trả lời thật']);
  expect([...mockStorage.values()].join('')).not.toContain('Trả lời giả');
});

test('session changes hide old transcript before a delayed turn completes; retained history returns only to its owner', async () => {
  await appendRealChatTurn('alice', turn('old'), yes);
  await mount();
  await act(async () => { api.open(api.rows[0]); await tick(); });
  const stale = api;
  let resolve!: (value: typeof done) => void;
  mockSend.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
  await act(async () => { api.send('Không chuyển sang Bob'); await tick(); });
  await act(async () => { change({ userId: 'bob', kind: 'account' }, 'signed-in'); await tick(); });
  expect(api.rows).toEqual([]);
  expect(api.conversation.messages).toEqual([]);
  await appendRealChatTurn('bob', turn('bob-safe'), yes);
  await act(async () => { await stale.removeHistory(); expect(stale.send('stale message')).toBe(false); await tick(); });
  expect((await listChatHistory('bob', yes)).map(r => r.id)).toEqual(['bob-safe']);
  await act(async () => { resolve(done); await tick(); });
  expect(api.conversation.messages).toEqual([]);
  expect((await listChatHistory('bob', yes)).map(r => r.id)).toEqual(['bob-safe']);
  expect((await listChatHistory('alice', yes))[0].messages).toHaveLength(2);
  await act(async () => { mockBlocked = 'signed_out'; change(null, 'signed-out'); await tick(); });
  expect(api.rows).toEqual([]);
  mockBlocked = null;
  await act(async () => { change({ userId: 'alice', kind: 'account' }, 'signed-in'); await tick(); });
  expect(api.rows.map(r => r.id)).toEqual(['old']);
});

test('normal same-user refresh does not clear archive, guest upgrade same ID rehydrates, explicit cleanup clears', async () => {
  mockOwner = { userId: 'alice', kind: 'guest' };
  await appendRealChatTurn('alice', turn('kept'), yes);
  await mount();
  // A real token refresh emits no owner-change event.
  await act(async () => { await tick(); });
  expect(api.rows.map(r => r.id)).toEqual(['kept']);
  await act(async () => { change({ userId: 'alice', kind: 'account' }, 'signed-in'); await tick(); });
  expect(api.rows.map(r => r.id)).toEqual(['kept']);
  await act(async () => { change(null, 'signed-out'); await clearLocalChatHistory('alice'); await tick(); });
  await act(async () => { change({ userId: 'alice', kind: 'account' }, 'signed-in'); await tick(); });
  expect(api.rows).toEqual([]);
});

test('new full-screen history has local-only notice, open/delete-one and confirmed delete-all controls', async () => {
  const onOpen = jest.fn(), onDelete = jest.fn(async () => undefined), onClose = jest.fn(), onNew = jest.fn();
  await appendRealChatTurn('alice', turn('old'), yes);
  const rows = await listChatHistory('alice', yes);
  await act(async () => { renderer = create(<ChatHistoryScreen rows={rows} status="ready" disabled={false} reduceMotion
    onClose={onClose} onNew={onNew} onOpen={onOpen} onDelete={onDelete} onRetry={jest.fn()} />); });
  expect(renderer!.root.findByProps({ testID: 'chat-history-fullscreen' })).toBeTruthy();
  const press = (label: string) => renderer!.root.findAllByProps({ accessibilityLabel: label }).find(n => typeof n.props.onPress === 'function')!.props.onPress();
  await act(async () => { press('Câu hỏi thật'); });
  expect(onOpen).toHaveBeenCalledWith(rows[0]);
  await act(async () => { press('Xóa cuộc trò chuyện này: Câu hỏi thật'); await tick(); });
  expect(onDelete).toHaveBeenCalledWith('old');
  const buttonByText = (label: string) => renderer!.root.findAll(n => typeof n.props.onPress === 'function' && n.findAll(child => child.props.children === label).length > 0)[0];
  await act(async () => { buttonByText('Xóa tất cả').props.onPress(); });
  expect(onDelete).toHaveBeenCalledTimes(1);
  await act(async () => { buttonByText('Giữ lại').props.onPress(); });
  expect(onDelete).toHaveBeenCalledTimes(1);
  await act(async () => { buttonByText('Xóa tất cả').props.onPress(); });
  await act(async () => { buttonByText('Xóa hết').props.onPress(); await tick(); });
  expect(onDelete).toHaveBeenLastCalledWith(undefined);
});

test('new history conversation aborts pending prior-conversation photo capture instead of sending it in the new thread', async () => {
  let signal!: AbortSignal;
  let finish!: (image: { base64: string; uri: string }) => void;
  const capturePhoto = jest.fn((value: AbortSignal) => {
    signal = value;
    return new Promise<{ base64: string; uri: string }>(r => { finish = r; });
  });
  await act(async () => { renderer = create(<ChatScreen capturePhoto={capturePhoto} />); await tick(); });
  const press = (label: string) => renderer!.root.findAllByProps({ accessibilityLabel: label }).find(n => typeof n.props.onPress === 'function')!.props.onPress();
  await act(async () => { press(conversationMessages.t('takePhoto')); await tick(); });
  expect(capturePhoto).toHaveBeenCalledTimes(1);
  await act(async () => { press(conversationMessages.t('openHistory')); await tick(); });
  await act(async () => { press(conversationMessages.t('newChat')); await tick(); });
  expect(signal.aborted).toBe(true);
  await act(async () => { finish({ base64: 'SYNTHETIC', uri: 'file:///synthetic' }); await tick(); });
  expect(mockSend).not.toHaveBeenCalled();
});

test('lần đầu bấm gọi: hỏi đồng ý dịch vụ AI trước, để sau thì không gọi, đồng ý thì không hỏi lại', async () => {
  Object.assign(mockDevice, { aiProvidersAck: 0, voiceConsent: true, cameraConsent: false });
  const onCall = jest.fn();
  await act(async () => { renderer = create(<ChatScreen onCall={onCall} />); await tick(); });
  const call = async () => {
    await act(async () => {
      renderer!.root.findAllByProps({ accessibilityLabel: conversationMessages.t('voiceCall') })
        .find(n => typeof n.props.onPress === 'function')!.props.onPress();
      await tick();
    });
  };
  const byId = (testID: string) => renderer!.root.findAllByProps({ testID }).find(n => typeof n.props.onPress === 'function')!;
  await call();
  expect(renderer!.root.findAllByProps({ testID: 'ai-consent' }).length).toBeGreaterThan(0);
  await act(async () => { byId('ai-consent-later').props.onPress(); await tick(); });
  expect(onCall).not.toHaveBeenCalled();
  await call();
  await act(async () => { byId('ai-consent-camera').props.onPress(); });
  await act(async () => { byId('ai-consent-ok').props.onPress(); await tick(); });
  expect(onCall).toHaveBeenCalledWith(false);
  expect(mockDevice).toMatchObject({ aiProvidersAck: 3, voiceConsent: true, cameraConsent: true });
  await call();
  expect(renderer!.root.findAllByProps({ testID: 'ai-consent' })).toHaveLength(0);
  expect(onCall).toHaveBeenCalledTimes(2);
});
