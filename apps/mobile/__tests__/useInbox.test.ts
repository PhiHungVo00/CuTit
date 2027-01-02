import { createElement } from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { GatewayRequestError } from '@vietlearning/api-client';
import { loadInbox } from '../src/notifications/inbox';
import {
  clearInboxCache,
  useInbox,
  type InboxState,
} from '../src/notifications/useInbox';

const mockRequest = jest.fn();
const mockListMyFeedback = jest.fn();
const mockSetOnlineStatus = jest.fn();
const mockIsOnlineNow = jest.fn(() => true);
const mockSessionInfo = jest.fn(async () => ({ userId: 'u-1', kind: 'account' }));
const mockBlockedReason = jest.fn(() => null);
const mockOnUserChange = jest.fn((_cb: unknown) => () => undefined);

jest.mock('@vietlearning/api-client', () => {
  const actual = jest.requireActual('@vietlearning/api-client');
  return {
    ...actual,
    request: (...args: unknown[]) => mockRequest(...args),
  };
});

jest.mock('@vietlearning/api-client/feedback', () => ({
  listMyFeedback: (...args: unknown[]) => mockListMyFeedback(...args),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: () => ({ remove: jest.fn() }),
  },
}));

jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockSessionInfo(),
    blockedReason: () => mockBlockedReason(),
    onUserChange: (cb: unknown) => mockOnUserChange(cb),
  },
}));

jest.mock('../src/shell/networkStatus', () => ({
  isOnlineNow: () => mockIsOnlineNow(),
  setOnlineStatus: (next: boolean) => mockSetOnlineStatus(next),
}));

const actEnvironment = globalThis as typeof globalThis & {
  IS_REACT_ACT_ENVIRONMENT?: boolean;
};

let consoleError: jest.SpyInstance;

const flushMicrotasks = () =>
  act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });

function renderInbox(): { getLatest: () => InboxState; unmount: () => void } {
  let latest: InboxState = { items: [], status: 'loading' };
  function Probe() {
    latest = useInbox();
    return null;
  }
  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(createElement(Probe));
  });
  return {
    getLatest: () => latest,
    unmount: () => {
      act(() => {
        tree.unmount();
      });
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  clearInboxCache();
  mockIsOnlineNow.mockReturnValue(true);
  mockSessionInfo.mockResolvedValue({ userId: 'u-1', kind: 'account' });
  mockBlockedReason.mockReturnValue(null);
  actEnvironment.IS_REACT_ACT_ENVIRONMENT = true;
  const log = console.error;
  consoleError = jest.spyOn(console, 'error').mockImplementation((message, ...args) => {
    if (!String(message).includes('react-test-renderer is deprecated')) log(message, ...args);
  });
});

afterEach(() => {
  consoleError.mockRestore();
  delete actEnvironment.IS_REACT_ACT_ENVIRONMENT;
});

test('loadInbox phân biệt timeout và offline khi cả 4 nguồn đều thất bại', async () => {
  const timeoutErr = new GatewayRequestError('timeout', 'timeout', 0);
  mockRequest.mockRejectedValue(timeoutErr);
  mockListMyFeedback.mockRejectedValue(timeoutErr);

  await expect(loadInbox(new AbortController().signal)).rejects.toMatchObject({
    kind: 'timeout',
  });

  const offlineErr = new GatewayRequestError('offline', 'offline', 0);
  mockRequest.mockRejectedValue(offlineErr);
  mockListMyFeedback.mockRejectedValue(offlineErr);

  await expect(loadInbox(new AbortController().signal)).rejects.toMatchObject({
    kind: 'offline',
  });
});

test('loadInbox ưu tiên báo offline khi có lẫn lỗi offline và timeout', async () => {
  const timeoutErr = new GatewayRequestError('timeout', 'timeout', 0);
  const offlineErr = new GatewayRequestError('offline', 'offline', 0);
  mockRequest
    .mockRejectedValueOnce(timeoutErr)
    .mockRejectedValueOnce(offlineErr)
    .mockRejectedValueOnce(timeoutErr);
  mockListMyFeedback.mockRejectedValueOnce(timeoutErr);

  await expect(loadInbox(new AbortController().signal)).rejects.toMatchObject({
    kind: 'offline',
  });
});

test('useInbox gặp timeout không bật dải ngoại tuyến toàn app nhưng vẫn báo offline ở hộp thư', async () => {
  const timeoutErr = new GatewayRequestError('timeout', 'timeout', 0);
  mockRequest.mockRejectedValue(timeoutErr);
  mockListMyFeedback.mockRejectedValue(timeoutErr);

  const probe = renderInbox();
  await flushMicrotasks();

  expect(mockSetOnlineStatus).not.toHaveBeenCalledWith(false);
  expect(probe.getLatest().status).toBe('offline');
  probe.unmount();
});

test('useInbox gặp lỗi offline thật vẫn gọi setOnlineStatus(false) và báo offline ở hộp thư', async () => {
  const offlineErr = new GatewayRequestError('offline', 'offline', 0);
  mockRequest.mockRejectedValue(offlineErr);
  mockListMyFeedback.mockRejectedValue(offlineErr);

  const probe = renderInbox();
  await flushMicrotasks();

  expect(mockSetOnlineStatus).toHaveBeenCalledWith(false);
  expect(probe.getLatest().status).toBe('offline');
  probe.unmount();
});

test('useInbox gặp lỗi server không bật dải ngoại tuyến và báo error ở hộp thư', async () => {
  mockRequest.mockRejectedValue(new GatewayRequestError('server', 'boom', 500));
  mockListMyFeedback.mockRejectedValue(new GatewayRequestError('server', 'boom', 500));

  const probe = renderInbox();
  await flushMicrotasks();

  expect(mockSetOnlineStatus).not.toHaveBeenCalledWith(false);
  expect(probe.getLatest().status).toBe('error');
  probe.unmount();
});
