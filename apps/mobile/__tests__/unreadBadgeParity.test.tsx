import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '../src/auth/session';

const A = { userId: '11111111-1111-4111-8111-111111111111', kind: 'account' } as AuthUser;
const B = { userId: '22222222-2222-4222-8222-222222222222', kind: 'account' } as AuthUser;
let mockOwner: AuthUser | null = A;
let mockBlocked: string | null = null;
const mockUserListeners = new Set<() => void>();
const mockEndListeners = new Set<() => Promise<void>>();
const mockAppListeners = new Set<(state: string) => void>();
const mockPushListeners = new Set<(event: { type: string }) => void>();
const mockRequest = jest.fn();
const mockGetToken = jest.fn(async (owner: AuthUser) => owner.userId);
let mockLanguage = 'vi';

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (_: string, fn: (state: string) => void) => {
      mockAppListeners.add(fn);
      return { remove: () => mockAppListeners.delete(fn) };
    },
  },
  Platform: { OS: 'android' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (s: object) => s },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('../src/i18n', () => {
  const format = (template: string, vars?: Record<string, string | number>) =>
    vars ? template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : template;
  return {
    useUiLanguage: () => mockLanguage,
    defineMessages: (vi: Record<string, string>, en: Record<string, string>) => {
      const lookup = (lang: string, key: string, vars?: Record<string, string | number>) =>
        format((lang === 'en' ? en : vi)[key] ?? vi[key] ?? key, vars);
      return {
        useT: () => (key: string, vars?: Record<string, string | number>) => lookup(mockLanguage, key, vars),
        t: (key: string, vars?: Record<string, string | number>) => lookup(mockLanguage, key, vars),
        in: lookup,
      };
    },
  };
});
jest.mock('../src/i18n/messages', () => ({
  shellMessages: { useT: () => (key: string) => key },
  settingsMessages: { useT: () => (key: string) => key },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle', G: 'G', Line: 'Line', Path: 'Path', Rect: 'Rect' }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon' }));
jest.mock('../src/friends/FriendParts', () => ({ AddFriendIcon: 'AddFriendIcon', LetterNoteIcon: 'LetterNoteIcon' }));
jest.mock('../src/friends/FriendsPanel', () => ({ FriendsPanel: 'FriendsPanel' }));
jest.mock('../src/friends/FriendDiscovery', () => ({ ChatSetup: 'ChatSetup', FriendDiscovery: 'FriendDiscovery' }));
jest.mock('../src/friends/ConversationParts', () => ({ ChatActionIcon: 'ChatActionIcon' }));
jest.mock('../src/friends/SocialRoutes', () => ({ useSocialChatAvailable: () => true }));
jest.mock('../src/friends/friendsApi', () => ({ loadFriendActivityFlags: jest.fn(async () => ({})) }));
jest.mock('../src/push/nativePush', () => ({
  nativePush: {
    onPushReceived(fn: (event: { type: string }) => void) {
      mockPushListeners.add(fn);
      return () => mockPushListeners.delete(fn);
    },
  },
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => mockOwner,
    blockedReason: () => mockBlocked,
    getUserToken: (owner: AuthUser) => mockGetToken(owner),
    onUserChange: (fn: () => void) => {
      mockUserListeners.add(fn);
      return () => mockUserListeners.delete(fn);
    },
    onBeforeEnd: (fn: () => Promise<void>) => {
      mockEndListeners.add(fn);
      return () => mockEndListeners.delete(fn);
    },
  },
}));
jest.mock('@vietlearning/api-client', () => ({ request: (...args: unknown[]) => mockRequest(...args) }));

import { FriendsScreen } from '../src/friends/FriendsScreen';
import { TabBar } from '../src/shell/TabBar';
import { useUnreadBadge } from '../src/push/useUnreadBadge';

const me = {
  handle: 'test_user', suggestedHandle: null, chatAvailable: true, ineligible: null,
  settings: { discoverable: true, showOnline: false, showReadReceipts: false, showPushPreview: false },
};
const page = (unread: number) => ({
  nextCursor: null,
  conversations: [{
    id: '33333333-3333-4333-8333-333333333333', kind: 'dm', title: null,
    lastSeq: 5, unread, muted: false,
  }],
});

type RequestOptions = { signal: AbortSignal; getToken(rejected?: string): Promise<string | null>; schema: { parse(value: unknown): unknown } };
let mockUnread = 0;
let mockFeedback = 0;
let mockMe: Record<string, unknown> = me;
let tree: ReactTestRenderer | undefined;

function buttons(testID: string) {
  return tree!.root.findAll(node => node.type === 'Pressable' as never && node.props.testID === testID);
}
function nodes(testID: string) {
  return tree!.root.findAll(node => typeof node.type === 'string' && node.props.testID === testID);
}
function friends() {
  return <FriendsScreen messagingEnabled flags={{}} onOpenMessages={jest.fn()} />;
}
function ownerChanged(next: AuthUser | null) {
  mockOwner = next;
  mockUserListeners.forEach(fn => fn());
}
function appState(state: string) { mockAppListeners.forEach(fn => fn(state)); }
function push(type: string) { mockPushListeners.forEach(fn => fn({ type })); }
async function respond(path: string, options: RequestOptions) {
  const token = await options.getToken();
  if (!token || options.signal.aborted) throw new Error('no active owner');
  return options.schema.parse(
    path === '/v1/chat/settings' ? mockMe :
    path === '/v1/chat/conversations' ? page(mockUnread) :
    path === '/v1/feedback/mine/unread-count' ? { count: mockFeedback } : null,
  );
}
beforeEach(() => {
  mockOwner = A;
  mockBlocked = null;
  mockUnread = mockFeedback = 0;
  mockMe = me;
  mockLanguage = 'vi';
  jest.clearAllMocks();
  mockRequest.mockImplementation(respond);
  jest.useFakeTimers();
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
  jest.useRealTimers();
  expect(mockUserListeners.size).toBe(0);
  expect(mockEndListeners.size).toBe(0);
  expect(mockAppListeners.size).toBe(0);
  expect(mockPushListeners.size).toBe(0);
});

test('Friends shows only genuine eligible owner unread from typed API; foreground and push refresh', async () => {
  mockUnread = 3;
  await act(async () => { tree = create(friends()); });
  expect(mockRequest.mock.calls.map(([path]) => path)).toEqual(['/v1/chat/settings', '/v1/chat/conversations']);
  expect(mockGetToken).toHaveBeenCalledWith(A);
  expect(nodes('friends-unread-dot')).toHaveLength(1);
  expect(buttons('friends-messages-btn')[0].props.accessibilityLabel).toContain('rowMessagesDot');

  // A burst merely triggers one fresh actual read; no count supplied by push.
  mockUnread = 0;
  await act(async () => { push('msg'); push('msg'); push('msg'); jest.advanceTimersByTime(2999); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(mockRequest).toHaveBeenCalledTimes(4);
  expect(nodes('friends-unread-dot')).toHaveLength(0);

  mockUnread = 4;
  await act(async () => { appState('background'); push('msg'); jest.advanceTimersByTime(5000); });
  expect(mockRequest).toHaveBeenCalledTimes(4);
  expect(nodes('friends-unread-dot')).toHaveLength(0);
  await act(async () => { appState('active'); });
  expect(mockRequest).toHaveBeenCalledTimes(6);
  expect(nodes('friends-unread-dot')).toHaveLength(1);
});

test.each(['minor', 'no_handle', 'restricted'])('no conversation read or positive dot for ineligible %s', async reason => {
  mockMe = { ...me, ineligible: reason };
  mockUnread = 8;
  await act(async () => { tree = create(friends()); });
  expect(mockRequest.mock.calls.map(([path]) => path)).toEqual(['/v1/chat/settings']);
  expect(nodes('friends-unread-dot')).toHaveLength(0);
});
test('disabled chat, guest, or blocked session never fabricates a social badge', async () => {
  mockMe = { ...me, chatAvailable: false };
  mockUnread = 8;
  await act(async () => { tree = create(friends()); });
  expect(mockRequest.mock.calls.map(([path]) => path)).toEqual(['/v1/chat/settings']);
  await act(async () => { ownerChanged({ ...B, kind: 'guest' }); });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  mockBlocked = 'pending-deletion';
  await act(async () => { ownerChanged(B); });
  expect(mockRequest).toHaveBeenCalledTimes(1);
  expect(nodes('friends-unread-dot')).toHaveLength(0);
});

test('late A unread response is ignored after switching to B, old token provider refuses, and before-end clears', async () => {
  let finish!: (value: unknown) => void;
  let aOptions!: RequestOptions;
  mockRequest.mockImplementation(async (path: string, options: RequestOptions) => {
    const token = await options.getToken();
    if (path === '/v1/chat/conversations' && token === A.userId) {
      aOptions = options;
      return new Promise(resolve => { finish = resolve; });
    }
    return respond(path, options);
  });
  await act(async () => { tree = create(friends()); });
  expect(aOptions.signal.aborted).toBe(false);
  mockUnread = 0;
  await act(async () => { ownerChanged(B); });
  expect(aOptions.signal.aborted).toBe(true);
  await expect(aOptions.getToken()).rejects.toThrow('Unread badge owner changed');
  await act(async () => { finish(page(9)); });
  expect(nodes('friends-unread-dot')).toHaveLength(0);

  mockUnread = 1;
  await act(async () => { appState('active'); });
  expect(nodes('friends-unread-dot')).toHaveLength(1);
  await act(async () => { await Promise.all([...mockEndListeners].map(fn => fn())); });
  expect(nodes('friends-unread-dot')).toHaveLength(0);
});

function FeedbackRowProbe() {
  return <>{useUnreadBadge('feedback') ? 'feedback-present' : 'no-feedback'}</>;
}
test('feedback tab and row share one real owner-bound GET, refetch on push once, and clear on session change', async () => {
  mockLanguage = 'en';
  mockFeedback = 2;
  await act(async () => {
    tree = create(<><FeedbackRowProbe /><TabBar active="hoc" onSelect={jest.fn()} /></>);
  });
  expect(mockRequest.mock.calls.map(([path]) => path)).toEqual(['/v1/feedback/mine/unread-count']);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(1);
  expect(buttons('tab-profile')[0].props.accessibilityLabel).toContain('New message');
  expect(tree!.root.findByType(FeedbackRowProbe).children).toContain('feedback-present');

  mockFeedback = 0;
  await act(async () => { push('feedback'); push('feedback'); jest.advanceTimersByTime(3000); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
  expect(tree!.root.findByType(FeedbackRowProbe).children).toContain('no-feedback');

  mockFeedback = 4;
  await act(async () => { push('feedback'); ownerChanged(null); jest.advanceTimersByTime(5000); });
  expect(mockRequest).toHaveBeenCalledTimes(2);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
});

test('malformed unread contract and network error fail closed, never supply positive dot', async () => {
  mockRequest.mockImplementation(async (_path: string, options: RequestOptions) =>
    options.schema.parse({ count: -2 }));
  await act(async () => { tree = create(<TabBar active="hoc" onSelect={jest.fn()} />); });
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
  mockRequest.mockRejectedValue(new Error('offline'));
  await act(async () => { appState('active'); });
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
});
