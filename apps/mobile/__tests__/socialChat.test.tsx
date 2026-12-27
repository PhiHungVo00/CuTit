import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockStartVoice = jest.fn<Promise<boolean>, [AbortSignal]>();
const mockStopVoice = jest.fn<Promise<unknown>, [boolean]>(async () => null);
const mockGetConversation = jest.fn(async () => ({
  id: 'c1',
  kind: 'dm',
  title: null,
  peer: { id: 'p1', displayName: 'Lan' },
  myRole: 'member',
  muted: false,
}));
const mockListMessages = jest.fn(async () => ({ messages: [], hasMore: false }));
const mockMarkRead = jest.fn(async () => undefined);
const mockAlert = jest.fn();

jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockAlert(...args) },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  Pressable: 'Pressable',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/friends/FriendParts', () => ({ AvatarCircle: 'AvatarCircle' }));
jest.mock('@vietlearning/api-client/social', () => ({
  createRealtime: () => ({
    onState: () => () => undefined,
    on: () => () => undefined,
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
  socialFullMessages: { useT: () => (key: string) => key },
  socialGroupMessages: { useT: () => (key: string) => key },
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
  },
  useSocialAction: () => ({ busy: false, notice: '', run: jest.fn() }),
}));

const { ConversationPage } = require('../src/friends/SocialChat') as typeof import('../src/friends/SocialChat');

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

  const btn = () => renderer!.root.findByProps({ testID: 'chat-record-voice' });
  await act(async () => { btn().props.onPress(); });
  expect(mockStartVoice).toHaveBeenCalledTimes(1);
  expect(capturedSignal.aborted).toBe(false);
  expect(btn().props.selected).toBe(true);
  expect(renderer!.root.findByProps({ testID: 'chat-send-image' }).props.disabled).toBe(true);
  expect(renderer!.root.findByProps({ testID: 'chat-send-file' }).props.disabled).toBe(true);

  await act(async () => { btn().props.onPress(); });
  expect(capturedSignal.aborted).toBe(true);
  expect(btn().props.selected).toBe(false);
  expect(renderer!.root.findByProps({ testID: 'chat-send-image' }).props.disabled).toBe(false);

  await act(async () => { resolveStart(true); });
  expect(mockStopVoice).toHaveBeenCalledWith(true);
  expect(mockAlert).not.toHaveBeenCalled();
});
