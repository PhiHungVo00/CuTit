import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockStartVoice = jest.fn<Promise<boolean>, [AbortSignal]>();
const mockStopVoice = jest.fn<Promise<unknown>, [boolean]>(async () => null);
const mockGetConversation = jest.fn();
const mockListMessages = jest.fn();
const mockMarkRead = jest.fn(async (..._args: unknown[]) => undefined);
const mockSendMessage = jest.fn();
const mockListGroupMembers = jest.fn();
const mockListGroupReaders = jest.fn();
const mockAlert = jest.fn();
const mockRealtimeListeners = new Set<(frame: unknown) => void>();
const mockSessionListeners = new Set<(event: { reason: string; userId: string | null }) => void>();
type TokenGetter = (rejected?: string) => Promise<string>;
type MockOwner = { userId: string; kind: 'account' | 'guest' } | null;
let mockSessionOwner: MockOwner = { userId: 'u1', kind: 'account' };
const mockSessionInfo = jest.fn<Promise<MockOwner>, []>(async () => mockSessionOwner);
const mockGetAccountToken = jest.fn(async (owner: string, rejected?: string) => {
  if (mockSessionOwner?.userId !== owner || mockSessionOwner.kind !== 'account') throw new Error('stale owner');
  return rejected ? 'refreshed-test-token-' + owner : 'test-token-' + owner;
});
const mockCreateSocialRest = jest.fn((getToken: TokenGetter) => ({
  sendMessage: async (...args: unknown[]) => {
    await getToken();
    return mockSendMessage(...args);
  },
}));
const mockCleanupMedia = jest.fn();
const mockPickImage = jest.fn();
const mockPickVoice = jest.fn();
const mockUploadAttachment = jest.fn();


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
  createSocialRest: (getToken: TokenGetter) => mockCreateSocialRest(getToken),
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
    info: () => mockSessionInfo(),
    getAccountToken: (owner: string, rejected?: string) => mockGetAccountToken(owner, rejected),
    onUserChange: (cb: (event: { reason: string; userId: string | null }) => void) => {
      mockSessionListeners.add(cb);
      return () => mockSessionListeners.delete(cb);
    },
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
  cleanupPickedMedia: (uri: string) => mockCleanupMedia(uri),
  pickChatImage: () => mockPickImage(),
  pickChatVoiceFile: () => mockPickVoice(),
  startChatVoiceRecording: (signal: AbortSignal) => mockStartVoice(signal),
  stopChatVoiceRecording: (cancel: boolean) => mockStopVoice(cancel),
  uploadChatAttachment: (...args: unknown[]) => mockUploadAttachment(...args),
}));
jest.mock('../src/friends/SocialRoutes', () => ({
  social: {
    getConversation: (...args: unknown[]) => mockGetConversation(...args),
    listMessages: (...args: unknown[]) => mockListMessages(...args),
    markRead: (...args: unknown[]) => mockMarkRead(...args),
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
  mockSessionOwner = { userId: 'u1', kind: 'account' };
  mockSessionInfo.mockReset().mockImplementation(async () => mockSessionOwner);
  mockPickImage.mockReset().mockResolvedValue(null);
  mockPickVoice.mockReset().mockResolvedValue(null);
  mockUploadAttachment.mockReset().mockImplementation(async (...args: unknown[]) => {
    await (args[4] as TokenGetter)();
    return 'attachment-ok';
  });
  mockSendMessage.mockReset().mockResolvedValue({ id: 'message-ok', seq: 1, createdAt: '2026-12-27T01:00:00.000Z' });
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

const route = (cid: string) => <ConversationPage route={'/tin-nhan/' + cid} cid={cid} onBack={jest.fn()} open={jest.fn()} />;
const composer = () => renderer!.root.findByProps({ accessibilityLabel: 'chat.compose' });
const renderedText = () => renderer!.root.findAll(n => String(n.type) === 'Text').map(n => n.props.children).flat().join(' ');
async function mountRoute(cid: string) {
  await act(async () => { renderer = create(route(cid)); });
  await flush();
}
async function changeRoute(cid: string) {
  await act(async () => { renderer!.update(route(cid)); });
  await flush();
}
async function changeOwner(id: string | null, reason = 'signed-in') {
  await act(async () => {
    mockSessionOwner = id ? { userId: id, kind: 'account' } : null;
    for (const cb of [...mockSessionListeners]) cb({ reason, userId: id });
  });
  await flush();
}
async function typeDraft(text: string) {
  await act(async () => { composer().props.onChangeText(text); });
}
const photo = { uri: 'file:///test-private-cache/a.jpg', name: 'a.jpg', type: 'image/jpeg', width: 20, height: 20, size: 100 };
const newMessage = (cid: string, seq: number, body: string) => ({
  id: cid + '-m' + seq, cid, seq, kind: 'text', body,
  createdAt: '2026-12-27T01:00:00.000Z', mine: false,
});

test('drafts belong to owner and cid, survive same owner returning and clear on deletion', async () => {
  await mountRoute('owner-draft');
  await typeDraft('only A');
  await changeOwner('u2');
  expect(composer().props.value).toBe('');
  await typeDraft('only B');
  await changeOwner('u1');
  expect(composer().props.value).toBe('only A');
  await changeRoute('other-draft');
  expect(composer().props.value).toBe('');
  await typeDraft('other cid');
  await changeRoute('owner-draft');
  expect(composer().props.value).toBe('only A');
  await changeOwner(null, 'deleted');
  expect(renderer!.root.findAllByProps({ accessibilityLabel: 'chat.compose' })).toHaveLength(0);
  await changeOwner('u1');
  expect(composer().props.value).toBe('');
  await changeOwner('u2');
  expect(composer().props.value).toBe('only B');
});

test('captured draft or send handler from c1→c2→c1 cannot mutate new incarnation', async () => {
  await mountRoute('route-1');
  await typeDraft('original user text');
  const oldChange = composer().props.onChangeText;
  const oldSend = renderer!.root.findByProps({ testID: 'chat-send' }).props.onPress;
  await changeRoute('route-2');
  await changeRoute('route-1');
  expect(composer().props.value).toBe('original user text');
  await act(async () => { oldChange('stale text'); oldSend(); });
  expect(composer().props.value).toBe('original user text');
  expect(mockSendMessage).not.toHaveBeenCalled();
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send' }).props.onPress(); });
  expect(mockSendMessage).toHaveBeenCalledTimes(1);
  expect(mockSendMessage.mock.calls[0][0]).toBe('route-1');
  expect(mockSendMessage.mock.calls[0][1].body).toBe('original user text');
});

test('text provider remains owner-bound on 401 refresh and late response cannot show in another account', async () => {
  let resolveSend!: (value: unknown) => void;
  mockSendMessage.mockImplementationOnce(() => new Promise(resolve => { resolveSend = resolve; }));
  await mountRoute('text-account');
  await typeDraft('old owner private text');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send' }).props.onPress(); });
  const provider = mockCreateSocialRest.mock.calls[0][0];
  expect(mockGetAccountToken).toHaveBeenCalledWith('u1', undefined);
  await expect(provider('rejected-test-token')).resolves.toBe('refreshed-test-token-u1');
  expect(mockGetAccountToken).toHaveBeenCalledWith('u1', 'rejected-test-token');
  const signal = mockSendMessage.mock.calls[0][2] as AbortSignal;
  expect(signal.aborted).toBe(false);
  await changeOwner('u2');
  expect(signal.aborted).toBe(true);
  const calls = mockGetAccountToken.mock.calls.length;
  await expect(provider('rejected-test-token')).rejects.toThrow('stale conversation');
  expect(mockGetAccountToken).toHaveBeenCalledTimes(calls);
  await act(async () => { resolveSend({ id: 'late-msg', seq: 51, createdAt: '2026-12-27T01:00:00.000Z' }); });
  expect(renderedText()).not.toContain('old owner private text');
  expect(composer().props.value).toBe('');
});

test('media upload and send use same owner provider and abort signal, then clean temp file', async () => {
  mockPickImage.mockResolvedValueOnce(photo);
  await mountRoute('media-owner');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send-image' }).props.onPress(); });
  expect(mockUploadAttachment).toHaveBeenCalledTimes(1);
  const [cid, , kind, signal, getToken] = mockUploadAttachment.mock.calls[0];
  expect(cid).toBe('media-owner');
  expect(kind).toBe('image');
  expect(mockCreateSocialRest.mock.calls[0][0]).toBe(getToken);
  expect(mockSendMessage.mock.calls[0][2]).toBe(signal);
  expect(mockSendMessage.mock.calls[0][1]).toMatchObject({ kind: 'image', attachmentId: 'attachment-ok' });
  expect(mockGetAccountToken).toHaveBeenCalledTimes(2);
  await expect((getToken as TokenGetter)('rejected')).resolves.toBe('refreshed-test-token-u1');
  expect(mockGetAccountToken).toHaveBeenCalledWith('u1', 'rejected');
  expect(mockCleanupMedia).toHaveBeenCalledWith(photo.uri);
});

test('late picker from previous conversation is cleaned without upload or resend', async () => {
  let resolvePhoto!: (value: unknown) => void;
  mockPickImage.mockImplementationOnce(() => new Promise(resolve => { resolvePhoto = resolve; }));
  await mountRoute('picker-old');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send-image' }).props.onPress(); });
  await changeRoute('picker-new');
  await act(async () => { resolvePhoto(photo); });
  expect(mockCleanupMedia).toHaveBeenCalledWith(photo.uri);
  expect(mockUploadAttachment).not.toHaveBeenCalled();
  expect(mockSendMessage).not.toHaveBeenCalled();
});

test('late upload after owner change cannot send or show a stale pending media', async () => {
  let resolveUpload!: (value: string) => void;
  mockPickImage.mockResolvedValueOnce(photo);
  mockUploadAttachment.mockImplementationOnce((..._args: unknown[]) => new Promise(resolve => { resolveUpload = resolve; }));
  await mountRoute('upload-old');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send-image' }).props.onPress(); });
  const signal = mockUploadAttachment.mock.calls[0][3] as AbortSignal;
  const provider = mockUploadAttachment.mock.calls[0][4] as TokenGetter;
  await changeOwner('u2');
  expect(signal.aborted).toBe(true);
  await expect(provider('rejected')).rejects.toThrow('stale conversation');
  await act(async () => { resolveUpload('late-attachment'); });
  expect(mockSendMessage).not.toHaveBeenCalled();
  expect(mockCleanupMedia).toHaveBeenCalledWith(photo.uri);
  expect(mockCleanupMedia).toHaveBeenCalledTimes(1);
  expect(renderedText()).not.toContain('chat.sending');
});

test('late voice stop after owner change cleans recording without uploading', async () => {
  let resolveVoice!: (value: unknown) => void;
  mockStartVoice.mockResolvedValueOnce(true);
  mockStopVoice.mockImplementationOnce(() => new Promise(resolve => { resolveVoice = resolve; }));
  await mountRoute('voice-old');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-record-voice' }).props.onPress(); });
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-record-voice' }).props.onPress(); });
  await changeOwner('u2');
  const recording = { uri: 'file:///test-private-cache/voice.m4a', name: 'voice.m4a', type: 'audio/mp4', durationMs: 1000, size: 100 };
  await act(async () => { resolveVoice(recording); });
  expect(mockCleanupMedia).toHaveBeenCalledWith(recording.uri);
  expect(mockUploadAttachment).not.toHaveBeenCalled();
});

test('late message list from old route is ignored and read sequence restarts on new route', async () => {
  let resolvePage!: (value: unknown) => void;
  mockListMessages.mockImplementationOnce(() => new Promise(resolve => { resolvePage = resolve; }));
  await mountRoute('old-list');
  const oldSignal = mockListMessages.mock.calls[0][2] as AbortSignal;
  mockListMessages.mockResolvedValueOnce({ messages: [newMessage('new-list', 1, 'new message')], hasMore: false });
  await changeRoute('new-list');
  expect(oldSignal.aborted).toBe(true);
  expect(renderedText()).toContain('new message');
  await act(async () => { resolvePage({ messages: [newMessage('old-list', 50, 'old message')], hasMore: false }); });
  expect(renderedText()).not.toContain('old message');
  expect(mockMarkRead.mock.calls.some(args => args[0] === 'new-list' && args[1] === 1)).toBe(true);
  expect(mockMarkRead.mock.calls.some(args => args[0] === 'old-list')).toBe(false);
});


test('slow initial owner resolution cannot reactivate previous account after newer event', async () => {
  let resolveOwner!: (owner: MockOwner) => void;
  mockSessionInfo.mockImplementationOnce(() => new Promise(resolve => { resolveOwner = resolve; }));
  await mountRoute('late-owner');
  expect(mockListMessages).not.toHaveBeenCalled();
  await changeOwner('u2');
  expect(mockListMessages).toHaveBeenCalledTimes(1);
  await typeDraft('belongs to B');
  await act(async () => { resolveOwner({ userId: 'u1', kind: 'account' }); });
  expect(composer().props.value).toBe('belongs to B');
  expect(mockListMessages).toHaveBeenCalledTimes(1);
  await changeOwner('u1');
  expect(composer().props.value).toBe('');
});

test('token returned after invalidation cannot dispatch old text', async () => {
  let resolveToken!: (token: string) => void;
  mockGetAccountToken.mockImplementationOnce(() => new Promise(resolve => { resolveToken = resolve; }));
  await mountRoute('waiting-token');
  await typeDraft('old private intent');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send' }).props.onPress(); });
  await changeOwner('u2');
  await act(async () => { resolveToken('old-owner-token'); });
  expect(mockSendMessage).not.toHaveBeenCalled();
  expect(renderedText()).not.toContain('old private intent');
});

test('same media retry keeps client message id and only cleans after successful delivery', async () => {
  mockPickImage.mockResolvedValueOnce(photo);
  mockSendMessage.mockRejectedValueOnce(new GatewayRequestError('chat_rate', 'rate'));
  await mountRoute('media-retry');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send-image' }).props.onPress(); });
  expect(mockSendMessage).toHaveBeenCalledTimes(1);
  expect(mockCleanupMedia).not.toHaveBeenCalled();
  const firstId = mockSendMessage.mock.calls[0][1].clientMsgId;
  await act(async () => { renderer!.root.findByProps({ accessibilityLabel: 'chat.resend' }).props.onPress(); });
  expect(mockUploadAttachment).toHaveBeenCalledTimes(2);
  expect(mockSendMessage).toHaveBeenCalledTimes(2);
  expect(mockSendMessage.mock.calls[1][1].clientMsgId).toBe(firstId);
  expect(mockCleanupMedia).toHaveBeenCalledTimes(1);
});

test('late voice file picker returns to wrong owner and is cleaned without uploading', async () => {
  let resolveFile!: (value: unknown) => void;
  mockPickVoice.mockImplementationOnce(() => new Promise(resolve => { resolveFile = resolve; }));
  await mountRoute('voice-file-old');
  await act(async () => { renderer!.root.findByProps({ testID: 'chat-send-file' }).props.onPress(); });
  await changeOwner('u2');
  const file = { uri: 'file:///test-private-cache/file.m4a', name: 'file.m4a', type: 'audio/mp4', durationMs: 1200, size: 100 };
  await act(async () => { resolveFile(file); });
  expect(mockCleanupMedia).toHaveBeenCalledWith(file.uri);
  expect(mockUploadAttachment).not.toHaveBeenCalled();
});
