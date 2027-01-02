import ReactTestRenderer, { act } from 'react-test-renderer';
import { GatewayRequestError } from '@vietlearning/api-client';
import { setOnlineStatus } from '../src/shell/networkStatus';
import { ServiceNotice } from '../src/shell/ServiceNotice';

type NetListener = (state: {
  type?: string | null;
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}) => void;

let netListener: NetListener | undefined;
const mockUnsubscribe = jest.fn();
const mockConfigure = jest.fn();
const mockAddEventListener = jest.fn((cb: NetListener) => {
  netListener = cb;
  return mockUnsubscribe;
});
const mockRefresh = jest.fn(async () => ({
  type: 'wifi',
  isConnected: true,
  isInternetReachable: false,
  details: null,
}));
const mockReadServiceStatus = jest.fn();

jest.mock('@react-native-community/netinfo', () => ({
  configure: (...args: unknown[]) => mockConfigure(...args),
  addEventListener: (cb: NetListener) => mockAddEventListener(cb),
  refresh: () => mockRefresh(),
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

jest.mock('@vietlearning/api-client/config', () => ({
  gatewayConfig: () => ({ baseUrl: 'http://gateway.test' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const Ctx = React.createContext({ top: 0, right: 0, bottom: 0, left: 0 });
  return {
    SafeAreaInsetsContext: Ctx,
    useSafeAreaInsets: () => React.useContext(Ctx),
  };
});

jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
}));

jest.mock('../src/i18n/shell', () => ({
  shellFullMessages: {
    useT: () => (key: string) => key,
  },
}));

jest.mock('../src/sync/syncEngine', () => ({
  useSyncStatus: () => ({ error: null }),
}));

jest.mock('../src/theme', () => ({
  theme: { fonts: { body: 'System' } },
}));

jest.mock('../src/shell/serviceStatus', () => ({
  readServiceStatus: (...args: unknown[]) => mockReadServiceStatus(...args),
  serviceMessages: { useT: () => (key: string) => key },
  serviceNoticeAt: () => ({ maintenance: null, aiPaused: false, nextChange: null }),
  serviceStatusSchema: { safeParse: () => ({ success: false }) },
}));

const flushMicrotasks = () => act(async () => {
  await Promise.resolve();
  await Promise.resolve();
});

const offlineBanners = (tree: ReactTestRenderer.ReactTestRenderer) =>
  tree.root.findAll(
    node => typeof node.type === 'string' && node.props.testID === 'offline-banner',
  );

beforeEach(() => {
  jest.useFakeTimers();
  netListener = undefined;
  jest.clearAllMocks();
  mockReadServiceStatus.mockResolvedValue({
    maintenance: null,
    aiPaused: false,
    checkAfterSec: 300,
  });
});

afterEach(() => {
  act(() => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
    setOnlineStatus(true);
  });
  jest.useRealTimers();
});

test('băng ngoại tuyến hiện và ẩn tức thời khi bật/tắt máy bay và hỏi lại Gateway khi có mạng', async () => {
  let tree!: ReactTestRenderer.ReactTestRenderer;

  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  await flushMicrotasks();

  expect(offlineBanners(tree)).toHaveLength(0);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);

  // Unknown không bật băng ngoại tuyến
  act(() => {
    netListener?.({ type: 'unknown', isConnected: null });
  });
  expect(offlineBanners(tree)).toHaveLength(0);

  // Bật máy bay -> hiện ngay không cần chờ polling
  act(() => {
    netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  });
  expect(offlineBanners(tree)).toHaveLength(1);

  // Tắt máy bay -> ẩn ngay và hỏi lại Gateway
  await act(async () => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  });
  await flushMicrotasks();

  expect(offlineBanners(tree)).toHaveLength(0);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);

  act(() => {
    tree.unmount();
  });
});

test('lỗi mạng từ request cũ đang bay không ghi đè thành offline sau khi đã có mạng lại', async () => {
  let rejectPending!: (err: unknown) => void;
  mockReadServiceStatus
    .mockImplementationOnce(() => new Promise((_resolve, reject) => {
      rejectPending = reject;
    }))
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 300,
    });

  let tree!: ReactTestRenderer.ReactTestRenderer;

  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);

  // Mất mạng rồi có mạng lại trong khi request đầu vẫn đang chờ
  act(() => {
    netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  });
  expect(offlineBanners(tree)).toHaveLength(1);

  act(() => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  });
  expect(offlineBanners(tree)).toHaveLength(0);

  // Request cũ báo offline -> không bật lại băng và tự kiểm tra lại ngay
  await act(async () => {
    rejectPending(new GatewayRequestError('offline', 'offline', 0));
  });
  await flushMicrotasks();

  expect(offlineBanners(tree)).toHaveLength(0);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);

  act(() => {
    tree.unmount();
  });
});

test('khi nguồn khác đặt ngoại tuyến trong lúc Wi-Fi còn bật thì hỏi lại Gateway ngay và thử lại 5s, 15s, 30s rồi gỡ dải', async () => {
  mockReadServiceStatus
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 21_600,
    })
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline', 0))
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline', 0))
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline', 0))
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 300,
    });

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  await flushMicrotasks();

  act(() => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  });
  expect(offlineBanners(tree)).toHaveLength(0);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);

  // Nguồn khác (vd API / hộp thư) đặt offline -> hỏi lại Gateway ngay lập tức
  await act(async () => {
    setOnlineStatus(false);
  });
  await flushMicrotasks();
  expect(offlineBanners(tree)).toHaveLength(1);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);

  // Lần thử lại 1 sau 5s
  await act(async () => {
    jest.advanceTimersByTime(4_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(3);
  expect(offlineBanners(tree)).toHaveLength(1);

  // Lần thử lại 2 sau 15s
  await act(async () => {
    jest.advanceTimersByTime(14_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(3);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(4);
  expect(offlineBanners(tree)).toHaveLength(1);

  // Lần thử lại 3 sau 30s -> thành công và gỡ dải
  await act(async () => {
    jest.advanceTimersByTime(29_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(4);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(5);
  expect(offlineBanners(tree)).toHaveLength(0);

  act(() => {
    tree.unmount();
  });
});

test('lỗi offline do chính ServiceNotice phát hiện không lặp ngay mà thử lại theo nhịp 5s -> 15s -> 30s', async () => {
  mockReadServiceStatus
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline', 0))
    .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline', 0))
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 300,
    });

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  await flushMicrotasks();

  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);
  expect(offlineBanners(tree)).toHaveLength(1);

  await act(async () => {
    jest.advanceTimersByTime(4_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);
  expect(offlineBanners(tree)).toHaveLength(1);

  await act(async () => {
    jest.advanceTimersByTime(14_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(3);
  expect(offlineBanners(tree)).toHaveLength(0);

  act(() => {
    tree.unmount();
  });
});

test('khi OS báo mất mạng thì không dò lại Gateway theo nhịp ngắn', async () => {
  mockReadServiceStatus.mockResolvedValueOnce({
    maintenance: null,
    aiPaused: false,
    checkAfterSec: 21_600,
  });

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  await flushMicrotasks();

  act(() => {
    netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  });
  expect(offlineBanners(tree)).toHaveLength(1);
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);

  await act(async () => {
    jest.advanceTimersByTime(35_000);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(1);

  act(() => {
    tree.unmount();
  });
});

test('khi đang ngoại tuyến và Gateway trả timeout thì vẫn thử lại theo nhịp ngắn tới khi gỡ dải', async () => {
  mockReadServiceStatus
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 21_600,
    })
    .mockRejectedValueOnce(new GatewayRequestError('timeout', 'timeout', 0))
    .mockResolvedValueOnce({
      maintenance: null,
      aiPaused: false,
      checkAfterSec: 300,
    });

  let tree!: ReactTestRenderer.ReactTestRenderer;
  await act(async () => {
    tree = ReactTestRenderer.create(<ServiceNotice>{null}</ServiceNotice>);
  });
  await flushMicrotasks();

  act(() => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  });
  await act(async () => {
    setOnlineStatus(false);
  });
  await flushMicrotasks();

  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);
  expect(offlineBanners(tree)).toHaveLength(1);

  await act(async () => {
    jest.advanceTimersByTime(4_999);
  });
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(2);
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  await flushMicrotasks();
  expect(mockReadServiceStatus).toHaveBeenCalledTimes(3);
  expect(offlineBanners(tree)).toHaveLength(0);

  act(() => {
    tree.unmount();
  });
});
