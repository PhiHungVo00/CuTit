import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { LoginScreen } from '../src/screens/LoginScreen';

const mockAccount = {
  userId: 'account-a-1234567890',
  kind: 'account' as const,
  recoveryCode: null,
  providers: ['password' as const],
};
let mockUser: typeof mockAccount | null = mockAccount;
let mockBlocked: 'signed_out' | 'merged_elsewhere' | null = null;
const mockUserListeners = new Set<() => void>();
const mockGetToken = jest.fn<Promise<string | null>, []>(async () => 'token-ok');
const mockLogin = jest.fn(async (_username: string, _password: string) => {
  mockBlocked = null;
  mockUser = mockAccount;
  mockUserListeners.forEach(cb => cb());
  return { userId: mockAccount.userId, refreshToken: 'rt', accessToken: 'at', expiresIn: 900, providers: ['password' as const] };
});
const mockRequestSignOut = jest.fn(async () => false);
const mockNeedsLocalChoice = jest.fn(async () => false);

jest.mock('react-native', () => ({
  ActivityIndicator: 'ActivityIndicator',
  Keyboard: { dismiss: jest.fn() },
  Linking: { openURL: jest.fn() },
  Platform: { OS: 'android' },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
  StyleSheet: { create: (styles: object) => styles },
}));
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Path: 'Path' }));
jest.mock('../src/more/deviceSettings', () => ({
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/auth-ui/AuthHero', () => ({ AuthHero: 'AuthHero' }));
jest.mock('../src/auth-ui/AuthParts', () => ({
  AuthButton: 'AuthButton',
  AuthCard: 'AuthCard',
  AuthField: 'AuthField',
  AuthMessage: 'AuthMessage',
  AuthPasswordField: 'AuthPasswordField',
  authStyles: {},
  fonts: {},
}));
jest.mock('../src/auth-ui/ForgotPasswordForm', () => ({
  BackupCode: 'BackupCode',
  ForgotPasswordForm: 'ForgotPasswordForm',
}));
jest.mock('../src/auth/session', () => ({
  AuthError: Error,
  authErrorMessage: () => 'Error',
  currentUser: async () => mockUser,
  isGoogleSignInAvailable: () => false,
  register: jest.fn(),
  login: (username: string, password: string) => mockLogin(username, password),
  checkAuth: jest.fn(),
  logout: jest.fn(),
  mergeAccount: jest.fn(),
  signInWithGoogle: jest.fn(),
  session: {
    info: async () => mockUser,
    blockedReason: () => mockBlocked,
    getToken: () => mockGetToken(),
    onUserChange: (cb: () => void) => {
      mockUserListeners.add(cb);
      return () => { mockUserListeners.delete(cb); };
    },
  },
}));
jest.mock('../src/sync/syncEngine', () => ({
  flush: jest.fn(),
  getSyncStatus: () => ({ pending: 0, failed: 0, lastSyncAt: null, syncing: false, error: null, ready: true, signOutPending: false }),
  pullAndReplace: jest.fn(),
  requestSignOut: () => mockRequestSignOut(),
  needsLocalChoice: () => mockNeedsLocalChoice(),
  signInKeepingLocal: (work: () => Promise<unknown>) => work(),
  finishRestoredSignIn: async () => undefined,
}));

const SIGNED_OUT_TEXT = 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại để đồng bộ.';
const MERGED_TEXT = 'Tiến độ máy này đã gộp vào tài khoản ở máy khác. Hãy đăng nhập để tiếp tục.';

let renderer: ReactTestRenderer | undefined;

async function flushMicrotasks() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

async function mount(props: React.ComponentProps<typeof LoginScreen> = {}) {
  await act(async () => {
    renderer = create(<LoginScreen {...props} />);
    await flushMicrotasks();
  });
}

function messages() {
  return renderer!.root
    .findAll(n => String(n.type) === 'AuthMessage')
    .map(n => n.props.children);
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUser = mockAccount;
  mockBlocked = null;
  mockUserListeners.clear();
  mockGetToken.mockResolvedValue('token-ok');
  mockNeedsLocalChoice.mockResolvedValue(false);
});

afterEach(async () => {
  await act(async () => {
    renderer?.unmount();
    renderer = undefined;
  });
});

test('shows login form with noticeSignedOut when session is already signed_out', async () => {
  mockBlocked = 'signed_out';
  await mount();
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ testID: 'login-logout' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ testID: 'login-submit' })).toHaveLength(1);
  expect(messages()).toContain(SIGNED_OUT_TEXT);
  expect(mockGetToken).not.toHaveBeenCalled();
});

test('shows login form with noticeMergedElsewhere when session is merged_elsewhere', async () => {
  mockBlocked = 'merged_elsewhere';
  await mount();
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ testID: 'login-submit' })).toHaveLength(1);
  expect(messages()).toContain(MERGED_TEXT);
  expect(mockGetToken).not.toHaveBeenCalled();
});

test('probes session.getToken on fresh open and switches to login form when refresh expires', async () => {
  mockGetToken.mockImplementationOnce(async () => {
    mockBlocked = 'signed_out';
    throw new Error('signed_out');
  });
  await mount();
  expect(mockGetToken).toHaveBeenCalledTimes(1);
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ testID: 'login-submit' })).toHaveLength(1);
  expect(messages()).toContain(SIGNED_OUT_TEXT);
});

test('switches to login form when session becomes blocked while screen is open', async () => {
  await mount();
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(1);
  await act(async () => {
    mockBlocked = 'signed_out';
    mockUserListeners.forEach(cb => cb());
    await flushMicrotasks();
  });
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(0);
  expect(renderer!.root.findAllByProps({ testID: 'login-submit' })).toHaveLength(1);
  expect(messages()).toContain(SIGNED_OUT_TEXT);
});

test('returns to signed-in state after successful re-login without onDone', async () => {
  mockBlocked = 'signed_out';
  await mount();
  await act(async () => {
    renderer!.root.findAllByProps({ testID: 'login-username' })[0].props.onChangeText('ban_hoc');
    renderer!.root.findAllByProps({ testID: 'login-password' })[0].props.onChangeText('mat-khau-dai-1');
  });
  await act(async () => {
    renderer!.root.findAllByProps({ testID: 'login-submit' })[0].props.onPress();
    await flushMicrotasks();
  });
  expect(mockLogin).toHaveBeenCalledWith('ban_hoc', 'mat-khau-dai-1');
  expect(renderer!.root.findAllByProps({ testID: 'login-status' })).toHaveLength(1);
  expect(renderer!.root.findAllByProps({ testID: 'login-submit' })).toHaveLength(0);
});

test('calls onDone after successful re-login from blocked state', async () => {
  mockBlocked = 'signed_out';
  const onDone = jest.fn();
  await mount({ onDone });
  await act(async () => {
    renderer!.root.findAllByProps({ testID: 'login-username' })[0].props.onChangeText('ban_hoc');
    renderer!.root.findAllByProps({ testID: 'login-password' })[0].props.onChangeText('mat-khau-dai-1');
  });
  await act(async () => {
    renderer!.root.findAllByProps({ testID: 'login-submit' })[0].props.onPress();
    await flushMicrotasks();
  });
  expect(mockLogin).toHaveBeenCalledWith('ban_hoc', 'mat-khau-dai-1');
  expect(onDone).toHaveBeenCalledTimes(1);
});
