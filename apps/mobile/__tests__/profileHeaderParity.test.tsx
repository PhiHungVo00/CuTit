import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import type { AuthUser } from '../src/auth/session';
import type { LearningState } from '../src/lesson/learningStore';

let mockLang: 'vi' | 'en' = 'vi';
let mockWidth = 390;
let mockDebug = false;
let mockOwner: AuthUser | null = null;
const mockUserListeners = new Set<() => void>();
const mockAppListeners = new Set<(state: string) => void>();
const mockPushListeners = new Set<(event: { type: string }) => void>();
const mockToken = jest.fn(async () => 'test-owner-token');
const mockRequest = jest.fn();
const mockSend = jest.fn();
const mockAvatar = jest.fn<Promise<string | undefined>, []>(async () => undefined);
const mockLearning = {
  xpByDay: {}, frozenDays: [], studySecondsByDay: {}, srs: {}, badges: [],
} as unknown as LearningState;

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(async () => null), setItem: jest.fn(async () => undefined), removeItem: jest.fn(async () => undefined) },
}));
jest.mock('../src/more/MoreParts', () => ({ MoreIcon: 'MoreIcon' }));

jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    AppState: { currentState: 'active', addEventListener: (_: string, fn: (state: string) => void) => {
      mockAppListeners.add(fn); return { remove: () => mockAppListeners.delete(fn) };
    } },
    Image: 'Image',
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', { ...props }, typeof children === 'function' ? children({ pressed: false }) : children),
    ScrollView: 'ScrollView',
    StyleSheet: { create: <T,>(styles: T): T => styles },
    Text: 'Text',
    View: 'View',
    Platform: { OS: 'android' },
    useWindowDimensions: () => ({ width: mockWidth, height: 840, scale: 1, fontScale: 1 }),
  };
});

jest.mock('react-native-svg', () => ({
  __esModule: true, default: 'Svg', Defs: 'Defs', LinearGradient: 'LinearGradient',
  Rect: 'Rect', Stop: 'Stop',
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLang }),
  getDeviceSettings: () => ({ uiLanguage: mockLang }),
}));
jest.mock('../src/networkUrls', () => ({
  get debugNetwork() { return mockDebug; },
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: async () => mockOwner,
    getUserToken: (...args: unknown[]) => mockToken(...args as []),
    blockedReason: () => null,
    onBeforeEnd: () => () => undefined,
    onUserChange: (listener: () => void) => {
      mockUserListeners.add(listener);
      return () => mockUserListeners.delete(listener);
    },
  },
}));
jest.mock('../src/push/nativePush', () => ({ nativePush: { onPushReceived: (fn: (event: { type: string }) => void) => {
  mockPushListeners.add(fn); return () => mockPushListeners.delete(fn);
} } }));
jest.mock('../src/profile/AvatarPage', () => ({ ownAvatar: () => mockAvatar() }));
jest.mock('@vietlearning/api-client', () => ({
  request: (...args: unknown[]) => mockRequest(...args),
  send: (...args: unknown[]) => mockSend(...args),
}));
jest.mock('../src/lesson/learningStore', () => ({
  getCurrentStreak: () => 0,
  useLearningState: () => mockLearning,
}));

import { ProfileScreen } from '../src/profile/ProfileScreen';
import { rememberProfileSave } from '../src/profile/profileChanges';
import { TabStudyBar } from '../src/shell/TabStudyBar';
import { TabBar } from '../src/shell/TabBar';

const qa = ['nav-login', 'nav-remote', 'nav-record', 'nav-call'];
let tree: ReactTestRenderer;

function button(testID: string) {
  return tree.root.findAllByType('Pressable' as never).find(el => el.props.testID === testID)!;
}
function nodes(testID: string) {
  return tree.root.findAll(n => typeof n.type === 'string' && n.props.testID === testID);
}
function text() {
  return tree.root.findAllByType('Text' as never)
    .flatMap(n => n.children.filter(child => typeof child === 'string' || typeof child === 'number'))
    .join(' ');
}
function action(label: string) {
  return tree.root.findAllByType('Pressable' as never).find(n => n.props.accessibilityLabel === label)!;
}
beforeEach(() => {
  jest.clearAllMocks();
  mockLang = 'vi';
  mockWidth = 390;
  mockDebug = false;
  mockOwner = null;
  mockRequest.mockImplementation(async path => {
    if (path === '/v1/feedback/mine/unread-count') return { count: 0 };
    if (path === '/v1/chat/settings') return { handle: 'qa_handle' };
    return { displayName: 'QA' };
  });
});
afterEach(async () => {
  if (tree) await act(async () => { tree.unmount(); });
});

test.each([
  ['vi', 320, 'Tiến độ học', 'Trợ giúp & góp ý', 'Làm quen & xếp lớp'],
  ['vi', 390, 'Tiến độ học', 'Trợ giúp & góp ý', 'Làm quen & xếp lớp'],
  ['en', 320, 'Learning progress', 'Help & feedback', 'Get started & placement test'],
  ['en', 390, 'Learning progress', 'Help & feedback', 'Get started & placement test'],
] as const)('learner Profile %s %ipx: web rows and responsive badge width', async (language, width, progress, help, placement) => {
  mockLang = language;
  mockWidth = width;
  const onOpen = jest.fn();
  const onOpenRoute = jest.fn();
  await act(async () => { tree = create(<ProfileScreen onOpen={onOpen} onOpenRoute={onOpenRoute} />); });
  expect(text()).toContain(progress);
  expect(text()).toContain(help);
  expect(text()).not.toContain(placement);
  expect(nodes('debug-qa-open')).toHaveLength(0);
  qa.forEach(id => expect(nodes(id)).toHaveLength(0));
  await act(async () => { action(progress).props.onPress(); });
  await act(async () => { action(help).props.onPress(); });
  expect(onOpenRoute.mock.calls).toEqual([['/tien-do'], ['/tro-giup']]);
  const badgeStrip = tree.root.findAllByType('ScrollView' as never).find(n => n.props.horizontal)!;
  const spacing = badgeStrip.props.snapToInterval;
  if (width === 320) expect(spacing * 3 - 8).toBeCloseTo(320 - 26 - 28);
  else expect(spacing).toBe(104);
  expect(mockRequest).not.toHaveBeenCalled();
});

test('Debug QA starts closed, preserves all four real navigation targets and can close again', async () => {
  mockDebug = true;
  const onOpen = jest.fn();
  await act(async () => { tree = create(<ProfileScreen onOpen={onOpen} />); });
  expect(button('debug-qa-open').props.accessibilityState.expanded).toBe(false);
  qa.forEach(id => expect(nodes(id)).toHaveLength(0));
  await act(async () => { button('debug-qa-open').props.onPress(); });
  expect(button('debug-qa-open').props.accessibilityState.expanded).toBe(true);
  for (const id of qa) await act(async () => { button(id).props.onPress(); });
  expect(onOpen.mock.calls).toEqual([['login'], ['remote'], ['record'], ['call']]);
  await act(async () => { button('debug-qa-open').props.onPress(); });
  qa.forEach(id => expect(nodes(id)).toHaveLength(0));
});

test('feedback unread dot comes only from the current real owner-scoped request; clears on account change', async () => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  mockRequest.mockImplementation(async path =>
    path === '/v1/feedback/mine/unread-count' ? { count: 2 } : { displayName: 'QA' });
  await act(async () => { tree = create(<ProfileScreen onOpen={jest.fn()} />); });
  expect(nodes('profile-feedback-unread')).toHaveLength(1);
  expect(button('profile-help').props.accessibilityLabel).toContain('Có tin mới');
  const [_, options] = mockRequest.mock.calls.find(call => call[0] === '/v1/feedback/mine/unread-count')!;
  expect(await options.getToken()).toBe('test-owner-token');
  expect(mockToken).toHaveBeenCalledWith(mockOwner, undefined);
  expect(options.signal.aborted).toBe(false);
  await act(async () => {
    mockOwner = null;
    mockUserListeners.forEach(fn => fn());
  });
  expect(options.signal.aborted).toBe(true);
  expect(nodes('profile-feedback-unread')).toHaveLength(0);
  expect(button('profile-help').props.accessibilityLabel).toBe('Trợ giúp & góp ý');
});

test('badge strip shows earned badges first including chapters beyond the original three', async () => {
  const { ProfileInsights } = require('../src/profile/ProfileInsights');
  await act(async () => { tree = create(<ProfileInsights badges={['unit:u4', 'roleplay']} />); });
  const allBadgeLabels = text();
  expect(allBadgeLabels).toContain('Hoàn thành chương 4');
  expect(allBadgeLabels.indexOf('Hoàn thành chương 4')).toBeLessThan(allBadgeLabels.indexOf('Sáu thanh'));
});

test.each([
  ['vi', 320, 1, 'Xem tiến độ: 1 ngày, 137 XP'],
  ['en', 390, 2, 'See progress: 2 days, 137 XP'],
] as const)('shared header %s %ipx opens Progress using real counters', async (language, width, streak, label) => {
  mockLang = language;
  mockWidth = width;
  const onOpenProgress = jest.fn();
  await act(async () => { tree = create(<TabStudyBar streak={streak} xp={137} onOpenProgress={onOpenProgress} />); });
  expect(button('tab-study-progress').props.accessibilityLabel).toBe(label);
  expect(nodes('xp')[0].props.children).toBe(137);
  expect(nodes('streak')[0].props.children).toBe(streak);
  await act(async () => { button('tab-study-progress').props.onPress(); });
  expect(onOpenProgress).toHaveBeenCalledTimes(1);
});

test('profile row and tab share one current-owner unread request and foreground refresh', async () => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  let count = 2;
  mockRequest.mockImplementation(async path =>
    path === '/v1/feedback/mine/unread-count' ? { count } : { displayName: 'QA' });
  await act(async () => {
    tree = create(<><ProfileScreen onOpen={jest.fn()} /><TabBar active="ho-so" onSelect={jest.fn()} /></>);
  });
  const reads = () => mockRequest.mock.calls.filter(([path]) => path === '/v1/feedback/mine/unread-count');
  expect(reads()).toHaveLength(1);
  expect(nodes('profile-feedback-unread')).toHaveLength(1);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(1);
  expect(button('tab-profile').props.accessibilityLabel).toContain('Có tin mới');

  count = 0;
  await act(async () => { mockAppListeners.forEach(fn => fn('background')); });
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
  expect(nodes('profile-feedback-unread')).toHaveLength(0);
  await act(async () => { mockPushListeners.forEach(fn => fn({ type: 'feedback' })); });
  expect(reads()).toHaveLength(1);
  await act(async () => { mockAppListeners.forEach(fn => fn('active')); });
  expect(reads()).toHaveLength(2);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
  expect(nodes('profile-feedback-unread')).toHaveLength(0);
});

test('removes the current picture from Edit profile and confirms the save', async () => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  mockAvatar.mockResolvedValueOnce('data:image/jpeg;base64,AA==');
  mockSend.mockResolvedValueOnce({ status: 204 });
  await act(async () => { tree = create(<ProfileScreen onOpen={jest.fn()} />); });
  expect(action('Xóa ảnh')).toBeUndefined();
  const edit = tree.root.findAllByType('Pressable' as never).find(node => node.props.accessibilityState?.expanded === false)!;
  await act(async () => { edit.props.onPress(); });
  await act(async () => { action('Xóa ảnh').props.onPress(); });
  expect(mockSend).toHaveBeenCalledWith('/v1/me/avatar', 'DELETE', undefined, expect.any(AbortSignal), undefined, false, expect.any(Object));
  expect(action('Xóa ảnh')).toBeUndefined();
  expect(text()).toContain('Đã lưu thay đổi ảnh đại diện.');
});

test.each([
  ['avatarSaved', 'Đã lưu thay đổi ảnh đại diện.'],
  ['displayNameSaved', 'Đã lưu tên hiển thị.'],
] as const)('shows a successful %s once when returning to Profile', async (change, message) => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  rememberProfileSave(mockOwner.userId, change);
  await act(async () => { tree = create(<ProfileScreen onOpen={jest.fn()} />); });
  expect(text()).toContain(message);
  await act(async () => { tree.unmount(); });
  await act(async () => { tree = create(<ProfileScreen onOpen={jest.fn()} />); });
  expect(text()).not.toContain(message);
});

test('profile notices: same words as web, own badge, open the change screens, dismiss clears the tab dot', async () => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  const at = '2026-12-29T01:00:00.000Z';
  let items = [
    { id: 'n1', target: 'avatar', kind: 'change', reason: 'offensive', createdAt: at },
    { id: 'n2', target: 'name', kind: 'removed', reason: 'impersonation', createdAt: at },
  ];
  mockRequest.mockImplementation(async (path: string) => {
    if (path === '/v1/feedback/mine/unread-count') return { count: 0, profile: items.length };
    if (path === '/v1/me/profile-notices') return { items: [...items] };
    return { displayName: 'QA' };
  });
  mockSend.mockImplementation(async (path: string) => { items = items.filter(item => !path.includes(item.id)); });
  const onOpenRoute = jest.fn();
  await act(async () => {
    tree = create(<><ProfileScreen onOpen={jest.fn()} onOpenRoute={onOpenRoute} /><TabBar active="ho-so" onSelect={jest.fn()} /></>);
  });
  expect(text()).toContain('Bạn đổi ảnh đại diện khác nhé?');
  expect(text()).toContain('Tên hiển thị của bạn đã được đặt lại');
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(1);
  expect(nodes('profile-feedback-unread')).toHaveLength(0);
  await act(async () => { button('profile-notice-go-avatar').props.onPress(); });
  await act(async () => { button('profile-notice-go-name').props.onPress(); });
  expect(onOpenRoute.mock.calls).toEqual([['/ho-so/nhan-vat'], ['/ho-so/ten-hien-thi']]);
  await act(async () => { button('profile-notice-close-avatar').props.onPress(); });
  expect(text()).not.toContain('Bạn đổi ảnh đại diện khác nhé?');
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(1);
  await act(async () => { button('profile-notice-close-name').props.onPress(); });
  expect(nodes('profile-notices')).toHaveLength(0);
  expect(nodes('tab-profile-feedback-unread')).toHaveLength(0);
  expect(mockSend.mock.calls.map(([path, method]) => `${method} ${path}`)).toEqual([
    'POST /v1/me/profile-notices/n1/dismiss', 'POST /v1/me/profile-notices/n2/dismiss',
  ]);
});

test('account identity shows @handle under display name instead of Tài khoản, hides when missing and clears on user change', async () => {
  mockOwner = { userId: 'user-a', kind: 'account', recoveryCode: null, providers: [] };
  mockRequest.mockImplementation(async (path: string) => {
    if (path === '/v1/feedback/mine/unread-count') return { count: 0 };
    if (path === '/v1/chat/settings') return { handle: 'wbbowna32de280' };
    return { displayName: 'Người học thử' };
  });
  await act(async () => { tree = create(<ProfileScreen onOpen={jest.fn()} />); });
  expect(text()).toContain('Người học thử');
  expect(text()).toContain('@wbbowna32de280');
  expect(text()).not.toContain('Tài khoản');
  expect(nodes('profile-handle')).toHaveLength(1);
  const [, settingsOpts] = mockRequest.mock.calls.find(call => call[0] === '/v1/chat/settings')!;
  expect(await settingsOpts.getToken()).toBe('test-owner-token');
  expect(mockToken).toHaveBeenCalledWith(mockOwner, undefined);

  await act(async () => {
    mockOwner = { userId: 'user-b', kind: 'account', recoveryCode: null, providers: [] };
    mockRequest.mockImplementation(async (path: string) => {
      if (path === '/v1/feedback/mine/unread-count') return { count: 0 };
      if (path === '/v1/chat/settings') return { handle: null };
      return { displayName: 'Bạn mới' };
    });
    mockUserListeners.forEach(fn => fn());
  });
  expect(settingsOpts.signal.aborted).toBe(true);
  expect(text()).not.toContain('@wbbowna32de280');
  expect(text()).not.toContain('Tài khoản');
  expect(nodes('profile-handle')).toHaveLength(0);

  await act(async () => {
    mockOwner = { userId: 'guest-1', kind: 'guest', recoveryCode: null, providers: [] };
    mockRequest.mockClear();
    mockUserListeners.forEach(fn => fn());
  });
  expect(mockRequest.mock.calls.some(([path]) => path === '/v1/chat/settings')).toBe(false);
  expect(text()).toContain('Đang dùng thử, chưa có tài khoản');
});
