import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import type { GatewayRequestError as GatewayRequestErrorType } from '@vietlearning/api-client';
import * as topLevelNet from '../src/shell/networkStatus';

type NetListener = (state: {
  type?: string | null;
  isConnected?: boolean | null;
  isInternetReachable?: boolean | null;
}) => void;

type AppStateListener = (state: string) => void;

let netListener: NetListener | undefined;
let appStateListener: AppStateListener | undefined;
const mockUnsubscribe = jest.fn();
const mockAppStateRemove = jest.fn();
const mockConfigure = jest.fn();
const mockRefresh = jest.fn(async () => ({
  type: 'wifi',
  isConnected: true,
  isInternetReachable: false,
  details: null,
}));
const mockAddEventListener = jest.fn((cb: NetListener) => {
  netListener = cb;
  return mockUnsubscribe;
});
const mockAppStateAdd = jest.fn((_event: string, cb: AppStateListener) => {
  appStateListener = cb;
  return { remove: mockAppStateRemove };
});

jest.mock('@react-native-community/netinfo', () => ({
  configure: (...args: unknown[]) => mockConfigure(...args),
  addEventListener: (cb: NetListener) => mockAddEventListener(cb),
  refresh: () => mockRefresh(),
}));

jest.mock('react-native', () => ({
  AppState: {
    currentState: 'active',
    addEventListener: (event: string, cb: AppStateListener) =>
      mockAppStateAdd(event, cb),
  },
}));

function loadIsolated(): {
  net: typeof topLevelNet;
  GatewayRequestError: typeof GatewayRequestErrorType;
} {
  let net!: typeof topLevelNet;
  let GatewayRequestError!: typeof GatewayRequestErrorType;
  jest.isolateModules(() => {
    net = require('../src/shell/networkStatus');
    GatewayRequestError = require('@vietlearning/api-client').GatewayRequestError;
  });
  return { net, GatewayRequestError };
}

beforeEach(() => {
  netListener = undefined;
  appStateListener = undefined;
  jest.clearAllMocks();
});

test('cấu hình NetInfo một lần, tắt dò reachability bên thứ ba và bỏ shouldFetchWiFiSSID trên iOS', () => {
  const { net } = loadIsolated();
  const stopA = net.startNetworkStatus();
  const stopB = net.startNetworkStatus();

  expect(mockConfigure).toHaveBeenCalledTimes(1);
  const config = mockConfigure.mock.calls[0][0] as Record<string, unknown>;
  expect(typeof config.reachabilityShouldRun).toBe('function');
  expect((config.reachabilityShouldRun as () => boolean)()).toBe(false);
  expect(config.useNativeReachability).toBe(true);
  expect(Object.prototype.hasOwnProperty.call(config, 'shouldFetchWiFiSSID')).toBe(false);
  expect(mockAddEventListener).toHaveBeenCalledTimes(1);

  stopA();
  expect(mockUnsubscribe).not.toHaveBeenCalled();
  expect(mockAppStateRemove).not.toHaveBeenCalled();

  stopB();
  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  expect(mockAppStateRemove).toHaveBeenCalledTimes(1);

  const stopC = net.startNetworkStatus();
  expect(mockConfigure).toHaveBeenCalledTimes(1);
  expect(mockAddEventListener).toHaveBeenCalledTimes(2);
  stopC();
});

test('onlineFromNetInfo coi unknown/null là chưa biết (null) và bỏ qua isInternetReachable=false', () => {
  const { net } = loadIsolated();
  const { onlineFromNetInfo } = net;

  expect(onlineFromNetInfo(null)).toBeNull();
  expect(onlineFromNetInfo(undefined)).toBeNull();
  expect(onlineFromNetInfo({})).toBeNull();
  expect(onlineFromNetInfo({ type: 'unknown', isConnected: null })).toBeNull();
  expect(onlineFromNetInfo({ type: 'unknown', isConnected: false })).toBeNull();
  expect(onlineFromNetInfo({ type: 'wifi', isConnected: null })).toBeNull();
  expect(onlineFromNetInfo({ type: 'none', isConnected: false })).toBe(false);
  expect(onlineFromNetInfo({ type: 'cellular', isConnected: false })).toBe(false);
  expect(onlineFromNetInfo({ type: 'wifi', isConnected: true })).toBe(true);
  expect(onlineFromNetInfo({ type: 'cellular', isConnected: true })).toBe(true);
});

test('đổi ngay khi bật/tắt máy bay và gọi onNetworkReconnect khi có mạng lại', () => {
  const { net, GatewayRequestError } = loadIsolated();
  const reconnect = jest.fn();
  const offReconnect = net.onNetworkReconnect(reconnect);
  const stop = net.startNetworkStatus();

  expect(net.isOnlineNow()).toBe(true);
  expect(net.isOsOffline()).toBe(false);

  // Trạng thái chưa biết không được coi là mất mạng
  netListener?.({ type: 'unknown', isConnected: null });
  expect(net.isOnlineNow()).toBe(true);
  expect(net.isOsOffline()).toBe(false);
  netListener?.({ type: 'unknown', isConnected: false });
  expect(net.isOnlineNow()).toBe(true);
  expect(net.isOsOffline()).toBe(false);

  // Bật chế độ máy bay
  netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  expect(net.isOnlineNow()).toBe(false);
  expect(net.isOsOffline()).toBe(true);
  expect(reconnect).not.toHaveBeenCalled();

  // Unknown thoáng qua không làm nháy lại thành có mạng
  netListener?.({ type: 'unknown', isConnected: null });
  expect(net.isOnlineNow()).toBe(false);
  expect(net.isOsOffline()).toBe(true);

  // Tắt chế độ máy bay (trên iOS isInternetReachable=false khi tắt reachability chủ động)
  netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  expect(net.isOnlineNow()).toBe(true);
  expect(net.isOsOffline()).toBe(false);
  expect(reconnect).toHaveBeenCalledTimes(1);

  // Lỗi offline từ API không làm isOsOffline() thành true khi OS vẫn báo Wi-Fi
  net.reportNetworkOutcome(new GatewayRequestError('offline', 'offline', 0));
  expect(net.isOnlineNow()).toBe(false);
  expect(net.isOsOffline()).toBe(false);

  offReconnect();
  stop();
});

test('giữ trạng thái offline từ lỗi API khi Wi-Fi lặp lại sự kiện connected, chỉ gỡ khi OS ngắt rồi nối lại hoặc API thành công', () => {
  const { net, GatewayRequestError } = loadIsolated();
  const reconnect = jest.fn();
  net.onNetworkReconnect(reconnect);
  const stop = net.startNetworkStatus();

  netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: true });
  expect(net.isOnlineNow()).toBe(true);
  expect(reconnect).not.toHaveBeenCalled();

  net.reportNetworkOutcome(new GatewayRequestError('offline', 'offline', 0));
  expect(net.isOnlineNow()).toBe(false);

  // Sự kiện cập nhật tín hiệu Wi-Fi không được gỡ trạng thái offline do Gateway hỏng
  netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: true });
  expect(net.isOnlineNow()).toBe(false);
  expect(reconnect).not.toHaveBeenCalled();

  // Lỗi không phải offline không ghi đè trạng thái
  net.reportNetworkOutcome(new GatewayRequestError('server', 'boom', 500));
  expect(net.isOnlineNow()).toBe(false);

  // Tắt mạng rồi bật lại (ví dụ chuyển sang 4G) -> gỡ offline và báo recheck
  netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  netListener?.({ type: 'cellular', isConnected: true, isInternetReachable: false });
  expect(net.isOnlineNow()).toBe(true);
  expect(reconnect).toHaveBeenCalledTimes(1);

  // Báo lỗi lại rồi báo thành công -> về online
  net.reportNetworkOutcome(new GatewayRequestError('offline', 'offline', 0));
  expect(net.isOnlineNow()).toBe(false);
  net.reportNetworkOutcome();
  expect(net.isOnlineNow()).toBe(true);

  stop();
});

test('trạng thái OS đầu tiên là connected khi trước đó bị đánh dấu offline thì gỡ và yêu cầu kiểm tra lại', () => {
  const { net } = loadIsolated();
  const reconnect = jest.fn();
  net.onNetworkReconnect(reconnect);
  net.setOnlineStatus(false);

  const stop = net.startNetworkStatus();
  netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });

  expect(net.isOnlineNow()).toBe(true);
  expect(reconnect).toHaveBeenCalledTimes(1);
  stop();
});

test('làm mới trạng thái NetInfo khi ứng dụng quay lại foreground', () => {
  const { net } = loadIsolated();
  const stop = net.startNetworkStatus();

  appStateListener?.('background');
  expect(mockRefresh).not.toHaveBeenCalled();

  appStateListener?.('active');
  expect(mockRefresh).toHaveBeenCalledTimes(1);

  stop();
});

test('useOnlineStatus cập nhật ngay khi nhận sự kiện mạng của hệ điều hành', () => {
  // Dùng module nạp ở đầu tệp để giữ chung một bản React với ReactTestRenderer.
  topLevelNet.setOnlineStatus(true);
  const seen: boolean[] = [];

  function Probe() {
    seen.push(topLevelNet.useOnlineStatus());
    return null;
  }

  let tree!: ReactTestRenderer.ReactTestRenderer;
  act(() => {
    tree = ReactTestRenderer.create(React.createElement(Probe));
  });
  expect(seen.at(-1)).toBe(true);

  act(() => {
    netListener?.({ type: 'none', isConnected: false, isInternetReachable: false });
  });
  expect(seen.at(-1)).toBe(false);

  act(() => {
    netListener?.({ type: 'wifi', isConnected: true, isInternetReachable: false });
  });
  expect(seen.at(-1)).toBe(true);

  act(() => {
    tree.unmount();
  });
  expect(mockAddEventListener).toHaveBeenCalledTimes(1);
  expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
});
