/* eslint-env jest */
import React from 'react';
import { Text } from 'react-native';
import renderer, { act, type ReactTestInstance } from 'react-test-renderer';
import { GatewayRequestError } from '@vietlearning/api-client';
import { AuthErrorCode } from '@vietlearning/contracts/api';

const mockFetchPasswordRegistrationOpen = jest.fn<Promise<boolean>, [AbortSignal?]>();

jest.mock('@react-native-async-storage/async-storage', () => {
  const data = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: jest.fn(async (key: string) => data.get(key) ?? null),
      setItem: jest.fn(async (key: string, value: string) => {
        data.set(key, value);
      }),
      removeItem: jest.fn(async (key: string) => {
        data.delete(key);
      }),
    },
  };
});

jest.mock('react-native-svg', () => {
  const { View } = require('react-native');
  return { __esModule: true, default: View, Path: View, Circle: View };
});

jest.mock('@vietlearning/api-client/session', () => ({
  fetchPasswordRegistrationOpen: (signal?: AbortSignal) => mockFetchPasswordRegistrationOpen(signal),
  fetchEmailResetAvailable: jest.fn(async () => false),
}));

jest.mock('@vietlearning/api-client/session-native', () => {
  const session = {
    onConfirmedOwnerDeletion: jest.fn(),
    onUserChange: jest.fn(() => () => undefined),
    blockedReason: jest.fn(() => null),
    info: jest.fn(async () => ({
      userId: 'u1',
      kind: 'guest',
      recoveryCode: 'ABCD-EFGH-JKMN-PQRS',
      providers: [],
    })),
    register: jest.fn(),
    login: jest.fn(),
    logout: jest.fn(),
    signInWithGoogle: jest.fn(),
    merge: jest.fn(),
    identities: jest.fn(),
    restore: jest.fn(),
  };
  return {
    getNativeAuthSession: () => session,
    setGoogleIdTokenProvider: jest.fn(),
  };
});

jest.mock('../src/networkUrls', () => ({
  gatewayUrl: (u?: string) => u ?? 'http://localhost:4000',
}));

jest.mock('../src/update/appInfo', () => ({
  APP_CHANNEL: 'test',
  getAppBuild: () => 0,
}));

jest.mock('../src/update/bridge', () => ({
  notifyUpdateRequired: jest.fn(),
}));

jest.mock('../src/update/networkHeaders', () => ({
  installAppNetworkHeaders: jest.fn(),
}));

jest.mock('../src/auth/googleSignIn', () => ({
  isGoogleSignInAvailable: () => true,
  requestGoogleIdToken: jest.fn(),
}));

jest.mock('../src/auth/storage', () => ({
  authStorage: {
    get: async () => null,
    set: async () => undefined,
    remove: async () => undefined,
  },
}));

jest.mock('../src/auth-ui/AuthHero', () => ({
  AuthHero: () => null,
}));

jest.mock('../src/auth-ui/ForgotPasswordForm', () => ({
  BackupCode: () => null,
  ForgotPasswordForm: () => null,
}));

jest.mock('../src/sync/syncEngine', () => ({
  finishRestoredSignIn: jest.fn(async () => undefined),
  flush: jest.fn(async () => true),
  getSyncStatus: jest.fn(() => ({ ready: true, pending: 0, failed: 0, signOutPending: false, error: null })),
  needsLocalChoice: jest.fn(async () => false),
  pullAndReplace: jest.fn(async (fn?: () => Promise<unknown>) => {
    await fn?.();
  }),
  requestSignOut: jest.fn(async () => true),
  signInKeepingLocal: jest.fn(async <T,>(fn: () => Promise<T>) => fn()),
}));

import { getNativeAuthSession } from '@vietlearning/api-client/session-native';
import { authErrorMessage } from '../src/auth/session';
import { setUiLanguage } from '../src/i18n';
import { LoginScreen } from '../src/screens/LoginScreen';

const mockNativeSession = getNativeAuthSession() as unknown as {
  onConfirmedOwnerDeletion: jest.Mock;
  onUserChange: jest.Mock;
  blockedReason: jest.Mock;
  info: jest.Mock;
  register: jest.Mock;
  login: jest.Mock;
  logout: jest.Mock;
  signInWithGoogle: jest.Mock;
  merge: jest.Mock;
  identities: jest.Mock;
  restore: jest.Mock;
};

const flushMicrotasks = async () => {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
};

const allTexts = (root: ReactTestInstance) =>
  root.findAllByType(Text).map(node => {
    const c = node.props.children;
    return Array.isArray(c) ? c.join('') : String(c ?? '');
  });

const buttonByTestID = (root: ReactTestInstance, testID: string) =>
  root.findAllByProps({ testID }).find(node => typeof node.props.onPress === 'function')!;

const fieldByTestID = (root: ReactTestInstance, testID: string) =>
  root.findAllByProps({ testID }).find(node => typeof node.props.onChangeText === 'function')!;

const buttonByLabel = (root: ReactTestInstance, label: string) =>
  root.findAll(node => node.props.accessibilityLabel === label && typeof node.props.onPress === 'function')[0];

describe('LoginScreen — tạm đóng đăng ký', () => {
  let tree: renderer.ReactTestRenderer | undefined;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockFetchPasswordRegistrationOpen.mockResolvedValue(true);
    mockNativeSession.info.mockResolvedValue({
      userId: 'u1',
      kind: 'guest',
      recoveryCode: 'ABCD-EFGH-JKMN-PQRS',
      providers: [],
    });
    await act(async () => {
      await setUiLanguage('vi');
    });
  });

  afterEach(async () => {
    if (tree) {
      const current = tree;
      tree = undefined;
      await act(async () => {
        current.unmount();
      });
    }
  });

  it('tạm đóng đăng ký (vi): báo rõ, khóa nút đăng ký; đăng nhập, Google, quên mật khẩu và mã khôi phục vẫn dùng được', async () => {
    mockFetchPasswordRegistrationOpen.mockResolvedValue(false);
    await act(async () => {
      tree = renderer.create(<LoginScreen initialTab="register" open={jest.fn()} />);
    });
    await flushMicrotasks();

    const texts = allTexts(tree!.root);
    expect(texts.some(t => t.includes('Tạm đóng đăng ký tài khoản mới'))).toBe(true);
    expect(buttonByTestID(tree!.root, 'login-register').props.disabled).toBe(true);
    expect(buttonByTestID(tree!.root, 'login-google').props.disabled).toBe(false);

    await act(async () => {
      fieldByTestID(tree!.root, 'login-username').props.onChangeText('mai.le');
      fieldByTestID(tree!.root, 'login-password').props.onChangeText('mat-khau-du-dai');
    });
    await act(async () => {
      buttonByTestID(tree!.root, 'login-register').props.onPress();
    });
    expect(mockNativeSession.register).not.toHaveBeenCalled();

    await act(async () => {
      buttonByLabel(tree!.root, 'Đăng nhập').props.onPress();
    });
    expect(allTexts(tree!.root).some(t => t.includes('Tạm đóng đăng ký tài khoản mới'))).toBe(false);
    expect(buttonByTestID(tree!.root, 'login-submit').props.disabled).toBe(false);
    expect(buttonByLabel(tree!.root, 'Quên mật khẩu?').props.disabled).toBe(false);
    expect(buttonByLabel(tree!.root, 'Mã khôi phục').props.disabled).toBe(false);

    mockNativeSession.login.mockResolvedValueOnce({
      status: 'signed_in',
      isGuest: false,
      providers: ['password'],
      accessToken: 'a'.repeat(12),
      refreshToken: 'r'.repeat(24),
      expiresIn: 900,
      userId: '00000000-0000-4000-8000-000000000001',
    });
    await act(async () => {
      buttonByTestID(tree!.root, 'login-submit').props.onPress();
    });
    await flushMicrotasks();
    expect(mockNativeSession.login).toHaveBeenCalledWith('mai.le', 'mat-khau-du-dai');
  });

  it('tạm đóng đăng ký (en): hiển thị câu tiếng Anh và khóa nút tạo tài khoản', async () => {
    await act(async () => {
      await setUiLanguage('en');
    });
    mockFetchPasswordRegistrationOpen.mockResolvedValue(false);
    await act(async () => {
      tree = renderer.create(<LoginScreen initialTab="register" open={jest.fn()} />);
    });
    await flushMicrotasks();

    expect(allTexts(tree!.root).some(t => t.includes('New account registration is temporarily closed'))).toBe(true);
    expect(buttonByTestID(tree!.root, 'login-register').props.disabled).toBe(true);
    expect(buttonByTestID(tree!.root, 'login-google').props.disabled).toBe(false);
  });

  it('khi gửi đăng ký mà máy chủ trả registration_closed: báo một lần bằng alert và khóa nút', async () => {
    mockNativeSession.register.mockRejectedValueOnce(
      new GatewayRequestError('unavailable', 'POST /v1/auth/register trả 503', 503, AuthErrorCode.registrationClosed),
    );
    await act(async () => {
      tree = renderer.create(<LoginScreen initialTab="register" open={jest.fn()} />);
    });
    await flushMicrotasks();

    await act(async () => {
      fieldByTestID(tree!.root, 'login-username').props.onChangeText('mai.le');
      fieldByTestID(tree!.root, 'login-password').props.onChangeText('mat-khau-du-dai');
    });
    await act(async () => {
      buttonByTestID(tree!.root, 'login-register').props.onPress();
    });
    await flushMicrotasks();

    const closedTexts = allTexts(tree!.root).filter(t => t.includes('Tạm đóng đăng ký tài khoản mới'));
    expect(closedTexts).toHaveLength(1);
    const alert = tree!.root.find(node => node.props.accessibilityRole === 'alert');
    expect(alert.props.children).toContain('Tạm đóng đăng ký tài khoản mới');
    expect(buttonByTestID(tree!.root, 'login-register').props.disabled).toBe(true);

    await act(async () => {
      buttonByTestID(tree!.root, 'login-register').props.onPress();
    });
    expect(mockNativeSession.register).toHaveBeenCalledTimes(1);
  });

  it('authErrorMessage dịch mã registration_closed theo vi và en', async () => {
    const err = new GatewayRequestError('unavailable', 'POST /v1/auth/register trả 503', 503, AuthErrorCode.registrationClosed);
    expect(authErrorMessage(err)).toContain('Tạm đóng đăng ký tài khoản mới');
    await act(async () => {
      await setUiLanguage('en');
    });
    expect(authErrorMessage(err)).toContain('New account registration is temporarily closed');
  });
});
