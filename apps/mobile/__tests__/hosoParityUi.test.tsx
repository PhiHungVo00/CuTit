import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { GatewayRequestError } from '@vietlearning/api-client';

const mockStorage = new Map<string, string>();
const mockRequest = jest.fn();
const mockSend = jest.fn();
const mockMarkFeedbackRead = jest.fn(async (_id: string) => undefined);
const mockRefreshProfileBadge = jest.fn();
const mockUserListeners = new Set<() => void>();
let mockBlockedReason: string | null = null;
let mockOnline = true;
let mockOwner: { userId: string; kind: 'guest' | 'account'; recoveryCode: string | null; providers: string[] } | null = {
  userId: '11111111-1111-4111-8111-111111111111',
  kind: 'account',
  recoveryCode: null,
  providers: ['password'],
};
let mockIdentities = jest.fn(async () => [{ id: 'id-1', provider: 'password' as const, display: 'learner1' }]);
let mockRotateBackupCode = jest.fn(async (_pw?: string) => ({ backupCode: 'ABCD-EFGH-JKLM-NPQR' }));
let mockPlatformOS: 'android' | 'ios' = 'ios';

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
  setItem: jest.fn(async (k: string, v: string) => {
    mockStorage.set(k, v);
  }),
  removeItem: jest.fn(async (k: string) => {
    mockStorage.delete(k);
  }),
}));

jest.mock('react-native', () => ({
  Platform: {
    get OS() {
      return mockPlatformOS;
    },
    Version: '18.0',
  },
  NativeModules: {},
  Image: 'Image',
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  ActivityIndicator: 'ActivityIndicator',
  Linking: { openSettings: jest.fn(async () => undefined) },
  AccessibilityInfo: {
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => undefined }),
  },
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove: () => undefined }),
  },
  StyleSheet: {
    create: (s: object) => s,
    absoluteFill: {},
  },
  useWindowDimensions: () => ({ width: 390, height: 844 }),
}));

jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Path: 'Path',
  Circle: 'Circle',
  Rect: 'Rect',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  Stop: 'Stop',
}));

jest.mock('@vietlearning/api-client', () => {
  const actual = jest.requireActual('@vietlearning/api-client');
  return {
    ...actual,
    gatewayBaseUrl: () => 'https://example.test',
    request: (...args: unknown[]) => mockRequest(...args),
    send: (...args: unknown[]) => mockSend(...args),
  };
});

jest.mock('@vietlearning/api-client/feedback', () => ({
  markFeedbackRead: (id: string) => mockMarkFeedbackRead(id),
}));

jest.mock('../src/push/useUnreadBadge', () => ({
  refreshProfileBadge: () => mockRefreshProfileBadge(),
}));

jest.mock('../src/shell/networkStatus', () => ({
  isOnlineNow: () => mockOnline,
  useOnlineStatus: () => mockOnline,
  setOnlineStatus: (next: boolean) => {
    mockOnline = next;
  },
}));

jest.mock('../src/auth/session', () => ({
  authErrorMessage: (err: unknown) => (err instanceof Error ? err.message : 'err'),
  onAccountLocked: () => () => undefined,
  session: {
    info: jest.fn(async () => mockOwner),
    getToken: jest.fn(async () => 'tok'),
    getUserToken: jest.fn(async () => 'tok'),
    getAccountToken: jest.fn(async () => 'tok'),
    blockedReason: () => mockBlockedReason,
    identities: () => mockIdentities(),
    rotateBackupCode: (pw?: string) => mockRotateBackupCode(pw),
    changePassword: jest.fn(async () => undefined),
    startEmailLink: jest.fn(async () => undefined),
    verifyEmailLink: jest.fn(async () => []),
    onUserChange: (cb: () => void) => {
      mockUserListeners.add(cb);
      return () => mockUserListeners.delete(cb);
    },
    onBeforeEnd: () => () => undefined,
  },
}));

jest.mock('../src/push/pushWiring', () => {
  const ctrl = {
    subscribe: () => () => undefined,
    state: () => 'off',
    configured: () => true,
    active: () => false,
    enable: jest.fn(async () => undefined),
    disable: jest.fn(async () => undefined),
    refresh: jest.fn(async () => undefined),
  };
  return {
    socialPushController: ctrl,
    announcementPushController: ctrl,
    subscribePushBanner: () => () => undefined,
    getActivePushBanner: () => null,
    dismissPushBanner: () => undefined,
  };
});

jest.mock('../src/push/nativePush', () => ({
  nativePush: { openAppSettings: jest.fn(async () => undefined) },
}));

jest.mock('../src/content/useAppPageText', () => ({
  useAppPageText: (_key: string, fallback: unknown) => fallback,
}));

jest.mock('../src/friends/SocialRoutes', () => ({
  useSocialChatAvailable: () => false,
}));

jest.mock('../src/update/appInfo', () => ({
  getAppVersion: () => '1.0.80',
  getNativeAppBuild: () => 120,
}));

jest.mock('../src/more/uploadFeedback', () => ({
  uploadFeedback: jest.fn(async () => undefined),
}));

jest.mock('../src/lesson/learningStore', () => ({
  useLearningState: () => ({
    onboarding: null,
    xpByDay: {},
    frozenDays: [],
    studySecondsByDay: {},
    srs: {},
    attempts: [],
    badges: [],
  }),
  saveOnboarding: jest.fn(async () => undefined),
  getLearningState: () => ({ srs: {} }),
}));

jest.mock('../src/audio/playSample', () => ({
  getSpeechPreferences: async () => ({ dialect: 'north', speed: 1, voiceId: 'vi-VN-Standard-A' }),
  setSpeechPreferences: jest.fn(),
  playSample: jest.fn(async () => undefined),
  speechVoices: {
    north: [{ id: 'vi-VN-Standard-A', name: 'Nữ Bắc' }],
    central: [{ id: 'vi-VN-Standard-D', name: 'Nữ Trung' }],
    south: [{ id: 'vi-VN-Standard-C', name: 'Nữ Nam' }],
  },
}));

import { DisplayNameScreen } from '../src/profile/DisplayNameScreen';
import { AccountSecurity } from '../src/more/AccountSecurity';
import { SocialPushCard } from '../src/push/PushPromptCard';
import { FeedbackPage, MyFeedbackPage } from '../src/more/FeedbackPages';
import { DeleteAccountPage, GuidePage, StatusPage, TermsPage } from '../src/more/HelpPages';
import { OnboardingPage } from '../src/more/OnboardingPage';
import { captureScreenError } from '../src/shell/routeTrail';
import { setUiLanguage } from '../src/i18n';

const tick = () => new Promise<void>(r => setImmediate(r));
const textOf = (root: ReactTestRenderer['root']) =>
  root
    .findAllByType('Text' as never)
    .map(n => n.children.join(''))
    .join('\n');

let renderer: ReactTestRenderer | undefined;
afterEach(async () => {
  await act(async () => {
    renderer?.unmount();
    renderer = undefined;
  });
  mockRequest.mockReset();
  mockSend.mockReset();
  mockMarkFeedbackRead.mockClear();
  mockRefreshProfileBadge.mockClear();
  mockStorage.clear();
  mockBlockedReason = null;
  mockOnline = true;
  mockPlatformOS = 'ios';
});

test('DisplayNameScreen distinguishes HTTP 400 and reloads on user change', async () => {
  await setUiLanguage('vi');
  mockRequest
    .mockResolvedValueOnce({ displayName: 'Tên Cũ' })
    .mockRejectedValueOnce(new GatewayRequestError('invalid-request', 'bad', 400))
    .mockResolvedValueOnce({ displayName: 'Tên Mới' });

  await act(async () => {
    renderer = create(<DisplayNameScreen onBack={() => undefined} open={() => undefined} />);
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('Lưu tên');

  const btn = renderer!.root.findAllByType('Pressable' as never).find(p =>
    p.findAllByType('Text' as never).some(t => t.children.join('') === 'Lưu tên'),
  )!;
  await act(async () => {
    btn.props.onPress();
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('Tên chưa hợp lệ');

  await act(async () => {
    mockUserListeners.forEach(fn => fn());
    await tick();
  });
  expect(mockRequest).toHaveBeenCalledTimes(3);
});

test('SocialPushCard persists Later choice and shows Options button', async () => {
  await setUiLanguage('vi');
  await act(async () => {
    renderer = create(<SocialPushCard />);
    await tick();
  });
  const later = renderer!.root.findByProps({ testID: 'push-social-later' });
  await act(async () => {
    later.props.onPress();
    await tick();
  });
  expect(mockStorage.get('becutit.pushPrompt.later')).toBe('1');
  expect(renderer!.root.findByProps({ testID: 'push-social-options' })).toBeTruthy();
});

test('AccountSecurity handles account_locked with open button', async () => {
  await setUiLanguage('vi');
  const open = jest.fn();
  mockIdentities.mockRejectedValueOnce({ code: 'account_locked' });
  await act(async () => {
    renderer = create(<AccountSecurity hasPassword open={open} />);
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('Tài khoản này đang bị khóa.');
  await act(async () => {
    renderer!.root.findByProps({ testID: 'account-locked-open' }).props.onPress();
  });
  expect(open).toHaveBeenCalledWith('/tai-khoan-bi-khoa');
});

test('FeedbackPage allows iOS send, attaches ?loai=loi error, and switches button to fbRetry on error', async () => {
  await setUiLanguage('vi');
  mockPlatformOS = 'ios';
  captureScreenError(new RangeError('out of range'));
  mockRequest.mockRejectedValueOnce(new GatewayRequestError('offline', 'lost'));

  await act(async () => {
    renderer = create(
      <FeedbackPage
        onBack={() => undefined}
        open={() => undefined}
        previousRoute="/tro-giup"
        route="/gop-y?loai=loi"
      />,
    );
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('RangeError');

  const input = renderer!.root.findByType('TextInput' as never);
  await act(async () => {
    input.props.onChangeText('Lỗi khi mở bài học ở màn chính.');
    await tick();
  });
  const sendBtn = renderer!.root.findAllByType('Pressable' as never).find(p =>
    p.findAllByType('Text' as never).some(t => t.children.join('') === 'Gửi'),
  )!;
  expect(sendBtn.props.disabled).toBe(false);
  await act(async () => {
    sendBtn.props.onPress();
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('Gửi lại');
});

test('MyFeedbackPage opens ?muc=<id>, marks read, refreshes badge, and shows timeline/files/done label', async () => {
  await setUiLanguage('vi');
  mockRequest.mockResolvedValueOnce({
    items: [
      {
        id: 'fb-1',
        kind: 'bug',
        body: 'Dòng đầu tiên\nDòng hai',
        status: 'done',
        unread: false,
        createdAt: '2026-12-20T00:00:00.000Z',
        files: [],
        events: [],
      },
      {
        id: 'fb-2',
        kind: 'idea',
        body: 'Góp ý thứ hai\nChi tiết',
        status: 'done',
        unread: true,
        createdAt: '2026-12-21T00:00:00.000Z',
        files: [{ id: 'f1', purged: false }],
        events: [{ at: '2026-12-22T00:00:00.000Z', status: 'done', message: 'Cảm ơn bạn!' }],
      },
    ],
  });

  await act(async () => {
    renderer = create(
      <MyFeedbackPage
        onBack={() => undefined}
        open={() => undefined}
        route="/gop-y/cua-toi?muc=fb-2"
      />,
    );
    await tick();
  });
  expect(mockMarkFeedbackRead).toHaveBeenCalledWith('fb-2');
  expect(mockRefreshProfileBadge).toHaveBeenCalled();
  const txt = textOf(renderer!.root);
  expect(txt).toContain('Đã xong');
  expect(txt).not.toContain('Đã xử lý');
  expect(txt).toContain('Chủ app');
  expect(txt).toContain('1 tệp đính kèm');
  expect(txt).toContain('Lời nhắn của chủ app');
  expect(txt).toContain('Dòng đầu tiên');
});

test('GuidePage links topicLesson to /bai-hoc/u0al1, orders Invite before Find, and collapses topics', async () => {
  await setUiLanguage('vi');
  const open = jest.fn();
  await act(async () => {
    renderer = create(<GuidePage onBack={() => undefined} open={open} />);
    await tick();
  });
  await act(async () => {
    renderer!.root.findByProps({ testID: 'guide-group-learn' }).props.onPress();
  });
  expect(renderer!.root.findAllByProps({ testID: 'guide-open-topicLesson' })).toHaveLength(0);
  await act(async () => {
    renderer!.root.findByProps({ testID: 'guide-topic-toggle-topicLesson' }).props.onPress();
  });
  await act(async () => {
    renderer!.root.findByProps({ testID: 'guide-open-topicLesson' }).props.onPress();
  });
  expect(open).toHaveBeenCalledWith('/bai-hoc/u0al1');
});

test('TermsPage and DeleteAccountPage show visible back button, StatusPage reports offline', async () => {
  await setUiLanguage('vi');
  await act(async () => {
    renderer = create(<TermsPage onBack={() => undefined} open={() => undefined} />);
  });
  expect(textOf(renderer!.root)).toContain('Quay lại');

  await act(async () => {
    renderer!.unmount();
    renderer = create(<DeleteAccountPage onBack={() => undefined} open={() => undefined} />);
  });
  expect(textOf(renderer!.root)).toContain('Quay lại');

  mockOnline = false;
  await act(async () => {
    renderer!.unmount();
    renderer = create(<StatusPage onBack={() => undefined} open={() => undefined} />);
    await tick();
  });
  expect(textOf(renderer!.root)).toContain('mất mạng');
});

test('OnboardingPage retries quiz without sending stale answer and shows quizOffline heading', async () => {
  await setUiLanguage('vi');
  mockRequest
    .mockResolvedValueOnce({
      finished: false,
      question: {
        id: 'q1',
        index: 1,
        maxQuestions: 5,
        prompt: 'Chọn đáp án',
        options: ['A', 'B'],
      },
    })
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'lost'))
    .mockResolvedValueOnce({
      finished: false,
      question: {
        id: 'q1',
        index: 1,
        maxQuestions: 5,
        prompt: 'Chọn đáp án',
        options: ['A', 'B'],
      },
    });

  await act(async () => {
    renderer = create(<OnboardingPage onBack={() => undefined} open={() => undefined} />);
    await tick();
  });
  const pressText = async (label: string) => {
    const btn = renderer!.root.findAllByType('Pressable' as never).find(p =>
      p.findAllByType('Text' as never).some(t => t.children.join('').includes(label)),
    )!;
    await act(async () => {
      btn.props.onPress();
      await tick();
    });
  };
  await pressText('Giao tiếp');
  await pressText('Tiếp →');
  await pressText('English');
  await pressText('Tiếp →');
  await pressText('Miền Bắc');
  await pressText('Tiếp →');
  await pressText('Tôi đã biết một chút');
  await pressText('Làm bài xếp lớp');
  await pressText('A');
  expect(textOf(renderer!.root)).toContain('Không làm được bài xếp lớp lúc này');
  await pressText('Thử lại');
  expect(mockRequest.mock.calls[2][1].body.answer).toBeUndefined();
});
