import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockStartVoice = jest.fn<Promise<boolean>, [AbortSignal]>();
const mockStopVoice = jest.fn<Promise<unknown>, [boolean]>(async () => null);
const mockGetConversation = jest.fn();
const mockListMessages = jest.fn();
const mockMarkRead = jest.fn(async () => undefined);
const mockSendMessage = jest.fn();
const mockListGroupMembers = jest.fn();
const mockListGroupReaders = jest.fn();
const mockAlert = jest.fn();
const mockRealtimeListeners = new Set<(frame: unknown) => void>();

jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Keyboard: { addListener: () => ({ remove: () => undefined }) },
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  Platform: { OS: 'android' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    code?: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/friends/FriendParts', () => ({ AvatarCircle: 'AvatarCircle' }));
jest.mock('../src/more/WebControls', () => ({
  PrimaryButton: 'PrimaryButton',
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
  WebField: 'WebField',
}));
jest.mock('@vietlearning/api-client/social', () => ({
  createRealtime: () => ({
    onState: () => () => undefined,
    on: (cb: (frame: unknown) => void) => {
      mockRealtimeListeners.add(cb);
      return () => mockRealtimeListeners.delete(cb);
    },
    connect: () => undefined,
    close: () => undefined,
  }),
}));
jest.mock('@vietlearning/contracts/api/chat-social', () => ({
  CHAT_LIMITS: { bodyMax: 2000, groupTitleMax: 60, reportNoteMax: 300 },
  REPORT_REASONS: ['spam'],
}));
jest.mock('../src/auth/session', () => ({
  authErrorMessage: (err: unknown) => String(err),
  session: {
    info: async () => ({ userId: 'u1', kind: 'account' }),
    getAccountToken: async () => 'token',
    onUserChange: () => () => undefined,
  },
}));
jest.mock('../src/i18n/messages', () => ({
  socialMessages: { useT: () => (key: string) => key },
  liveCallMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/i18n/social', () => ({
  socialFullMessages: { useT: () => (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key },
  socialGroupMessages: { useT: () => (key: string, params?: Record<string, unknown>) => params ? `${key}:${JSON.stringify(params)}` : key },
}));
jest.mock('../src/i18n/learner', () => ({
  settingsFullMessages: { useT: () => (key: string) => key },
}));
jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
}));
jest.mock('../src/more/DetailParts', () => ({
  DetailButton: 'DetailButton',
  DetailCard: 'DetailCard',
  DetailField: 'DetailField',
  DetailPage: 'DetailPage',
  DetailText: 'DetailText',
}));
jest.mock('../src/friends/ChatAttachment', () => ({
  ChatAttachment: 'ChatAttachment',
}));
jest.mock('../src/push/PushPromptCard', () => ({
  SocialPushCard: () => null,
}));
jest.mock('../src/friends/mediaPicker', () => ({
  cleanupPickedMedia: jest.fn(),
  pickChatImage: jest.fn(),
  pickChatVoiceFile: jest.fn(),
  startChatVoiceRecording: (signal: AbortSignal) => mockStartVoice(signal),
  stopChatVoiceRecording: (cancel: boolean) => mockStopVoice(cancel),
  uploadChatAttachment: jest.fn(),
}));
jest.mock('../src/friends/SocialRoutes', () => ({
  social: {
    getConversation: () => mockGetConversation(),
    listMessages: () => mockListMessages(),
    markRead: () => mockMarkRead(),
    sendMessage: (...args: unknown[]) => mockSendMessage(...args),
    listGroupMembers: (...args: unknown[]) => mockListGroupMembers(...args),
    listGroupReaders: (...args: unknown[]) => mockListGroupReaders(...args),
  },
  useSocialAction: () => ({ busy: false, notice: '', run: jest.fn() }),
}));

const { ConversationPage } = require('../src/friends/SocialChat') as typeof import('../src/friends/SocialChat');
const { GatewayRequestError } = require('@vietlearning/api-client') as {
  GatewayRequestError: new (code: string, message: string) => Error;
};

const actEnvironment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
let renderer: ReactTestRenderer | undefined;
let consoleError: jest.SpyInstance;

const flush = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockRealtimeListeners.clear();
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
  mockGetConversation.mockResolvedValue({
    id: 'c1',
    kind: 'dm',
    title: null,
    peer: { id: 'p1', displayName: 'Lan' },
    myRole: 'member',
    muted: false,
  });
  mockListMessages.mockResolvedValue({ messages: [], hasMore: false });
  mockListGroupMembers.mockResolvedValue({
    members: [
      { id: 'u1', displayName: 'Tôi', role: 'owner', joinedAt: '2026-12-27T00:00:00.000Z' },
      { id: 'u2', displayName: 'Minh', role: 'member', joinedAt: '2026-12-27T00:00:00.000Z' },
    ],
    nextCursor: null,
  });
  mockListGroupReaders.mockResolvedValue({
    count: 1,
    readers: [{ id: 'u2', displayName: 'Minh' }],
    nextCursor: null,
  });
});

afterEach(async () => {
  await act(async () => { renderer?.unmount(); });
  renderer = undefined;
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('cancels voice recording while it is still preparing', async () => {
  let resolveStart!: (started: boolean) => void;
  let capturedSignal!: AbortSignal;
  mockStartVoice.mockImplementationOnce(signal => {
    capturedSignal = signal;
    return new Promise(resolve => { resolveStart = resolve; });
  });

  await act(async () => {
    renderer = create(<ConversationPage route="/tin-nhan/c1" cid="c1" onBack={jest.fn()} open={jest.fn()} />);
  });
  await flush();

  expect(renderer!.root.findByProps({ testID: 'chat-head' })).toBeTruthy();

  const btn = () => renderer!.root.findByProps({ testID: 'chat-record-voice' });
  await act(async () => { btn().props.onPress(); });
  expect(mockStartVoice).toHaveBeenCalledTimes(1);
  expect(capturedSignal.aborted).toBe(false);
  expect(btn().props.accessibilityState.selected).toBe(true);
  expect(renderer!.root.findByProps({ testID: 'chat-send-image' }).props.disabled).toBe(true);
  expect(renderer!.root.findByProps({ testID: 'chat-send-file' }).props.disabled).toBe(true);

  await act(async () => { btn().props.onPress(); });
  expect(capturedSignal.aborted).toBe(true);
  expect(btn().props.accessibilityState.selected).toBe(false);
  expect(renderer!.root.findByProps({ testID: 'chat-send-image' }).props.disabled).toBe(false);

  await act(async () => { resolveStart(true); });
  expect(mockStopVoice).toHaveBeenCalledWith(true);
  expect(mockAlert).not.toHaveBeenCalled();
});

test('shows pending bubble, failure error with resend/discard, and clears on resend', async () => {
  let rejectFirst!: (err: unknown) => void;
  mockSendMessage
    .mockImplementationOnce(() => new Promise((_res, rej) => { rejectFirst = rej; }))
    .mockResolvedValueOnce({ id: 'm-ok', seq: 1, createdAt: '2026-12-27T01:00:00.000Z' });

  await act(async () => {
    renderer = create(<ConversationPage route="/tin-nhan/c1" cid="c1" onBack={jest.fn()} open={jest.fn()} />);
  });
  await flush();

  const input = renderer!.root.findByProps({ accessibilityLabel: 'chat.compose' });
  await act(async () => { input.props.onChangeText('Chào Lan'); });
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send' }).props.onPress(); });

  const texts = () =>
    renderer!.root
      .findAll(node => (node.type as unknown) === 'Text')
      .map(n => n.props.children)
      .flat()
      .join(' ');
  expect(texts()).toContain('chat.sending');

  await act(async () => { rejectFirst(new GatewayRequestError('chat_rate', 'rate')); });
  await flush();
  expect(texts()).toContain('chat.failed');
  expect(texts()).toContain('chat.rate');

  const resendBtn = renderer!.root.findByProps({ accessibilityLabel: 'chat.resend' });
  await act(async () => { resendBtn.props.onPress(); });
  await flush();
  expect(mockSendMessage).toHaveBeenCalledTimes(2);
  expect(texts()).toContain('Chào Lan');
  expect(texts()).not.toContain('chat.failed');
});

test('shows typing indicator, lazy ReadBy, and full-screen GroupInfo for groups', async () => {
  mockGetConversation.mockResolvedValue({
    id: 'g1',
    kind: 'group',
    title: 'Nhóm Học',
    memberCount: 2,
    myRole: 'owner',
    muted: false,
  });
  mockListMessages.mockResolvedValue({
    messages: [
      { id: 'm1', cid: 'g1', seq: 1, kind: 'text', body: 'Xin chào', createdAt: '2026-12-27T01:00:00.000Z', mine: true },
    ],
    hasMore: false,
  });

  await act(async () => {
    renderer = create(<ConversationPage route="/tin-nhan/g1" cid="g1" onBack={jest.fn()} open={jest.fn()} />);
  });
  await flush();

  // Trigger typing frame
  await act(async () => {
    for (const listener of mockRealtimeListeners) {
      listener({ t: 'typing', cid: 'g1', userId: 'u2' });
    }
  });
  const typing = renderer!.root.findByProps({ testID: 'chat-typing' });
  expect(typing.props.children).toContain('Minh');

  // Lazy ReadBy only fetches when tapped
  expect(mockListGroupReaders).not.toHaveBeenCalled();
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-read-by' }).props.onPress(); });
  await flush();
  expect(mockListGroupReaders).toHaveBeenCalledWith('g1', 1, undefined);
  expect(renderer!.root.findByProps({ testID: 'chat-read-by-result' })).toBeTruthy();

  // Full-screen GroupInfo replaces ConversationPage
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-group-info' }).props.onPress(); });
  await flush();
  expect(renderer!.root.findByProps({ testID: 'group-info-screen' })).toBeTruthy();
});

test('shows "Có tin mới ↓" button when user is scrolled up and peer sends a message', async () => {
  mockListMessages.mockResolvedValue({
    messages: [
      { id: 'm1', cid: 'c1', seq: 1, kind: 'text', body: 'Tin cũ', createdAt: '2026-12-27T01:00:00.000Z', mine: false, sender: { id: 'p1', displayName: 'Lan' } },
    ],
    hasMore: false,
  });

  await act(async () => {
    renderer = create(<ConversationPage route="/tin-nhan/c1" cid="c1" onBack={jest.fn()} open={jest.fn()} />);
  });
  await flush();

  // Simulate scrolling up (> NEAR_BOTTOM from bottom)
  await act(async () => {
    renderer!.root.findByProps({ testID: 'chat-scroll' }).props.onScroll({
      nativeEvent: {
        contentOffset: { y: 0 },
        contentSize: { height: 1000 },
        layoutMeasurement: { height: 400 },
      },
    });
  });

  await act(async () => {
    for (const listener of mockRealtimeListeners) {
      listener({
        t: 'msg',
        message: { id: 'm2', cid: 'c1', seq: 2, kind: 'text', body: 'Tin mới', createdAt: '2026-12-27T01:05:00.000Z', mine: false, sender: { id: 'p1', displayName: 'Lan' } },
      });
    }
  });

  const newBelow = renderer!.root.findByProps({ testID: 'chat-new-below' });
  expect(newBelow).toBeTruthy();

  await act(async () => { newBelow.props.onPress(); });
  expect(renderer!.root.findAllByProps({ testID: 'chat-new-below' })).toHaveLength(0);
});
