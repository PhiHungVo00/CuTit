import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

type UserEvent = { reason: string; userId: string | null };
const mockStore = new Map<string, string>();
const mockUser = new Set<(event: UserEvent) => void>();
const mockLocked = new Set<() => void>();
const mockSystemAlert = jest.fn();
let mockBlocked: string | null = null;

jest.mock('react-native', () => ({
  Alert: { alert: (...args: unknown[]) => mockSystemAlert(...args) },
  Image: 'Image', Modal: 'Modal', Platform: { OS: 'android' }, Pressable: 'Pressable', ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles, absoluteFill: {} }, Text: 'Text', View: 'View',
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getItem: async (key: string) => mockStore.get(key) ?? null,
    setItem: async (key: string, value: string) => { mockStore.set(key, value); },
    removeItem: async (key: string) => { mockStore.delete(key); },
  },
}));
jest.mock('../src/i18n', () => ({
  useUiLanguage: () => 'vi',
  defineMessages: (vi: Record<string, string>) => ({ useT: () => (key: string) => vi[key], t: (key: string) => vi[key] }),
}));
jest.mock('../src/more/deviceSettings', () => ({ useReduceMotion: () => true }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/update/UpdateDialog', () => {
  const { createElement } = require('react');
  return {
    UpdateDialog: ({ description, actions, ...props }: any) => createElement('UpdateDialog', props, description, actions),
    UpdateAction: ({ label, run }: any) => createElement('UpdateAction', { accessibilityLabel: label, onPress: run }),
  };
});
jest.mock('../src/auth/session', () => ({
  onAccountLocked: (listener: () => void) => { mockLocked.add(listener); return () => mockLocked.delete(listener); },
  session: {
    onUserChange: (listener: (event: UserEvent) => void) => { mockUser.add(listener); return () => mockUser.delete(listener); },
    blockedReason: () => mockBlocked,
  },
}));

import { AccountNotice, useAccountNotice } from '../src/shell/AccountNotice';
import { AppAlertHost } from '../src/ui/AppAlertHost';
import { appAlert } from '../src/ui/appAlert';

const open = jest.fn();
let tree: ReactTestRenderer | undefined;
const text = () => JSON.stringify(tree!.toJSON());
const button = (label: string) => tree!.root.findAll(node => node.props.accessibilityLabel === label && node.props.onPress)[0];

function Shell({ path = '/' }: { path?: string }) {
  const { notice, clear } = useAccountNotice();
  return <AccountNotice notice={notice} clear={clear} path={path} open={open} />;
}

beforeEach(() => { mockStore.clear(); mockBlocked = null; open.mockClear(); mockSystemAlert.mockClear(); });
afterEach(async () => { await act(async () => tree?.unmount()); tree = undefined; });

test('chỉ mời đăng nhập lại khi phiên bị chặn, đăng nhập xong thì gỡ', async () => {
  await act(async () => { tree = create(<Shell />); });
  await act(async () => mockUser.forEach(listener => listener({ reason: 'signed-out', userId: null })));
  expect(tree!.toJSON()).toBeNull();

  mockBlocked = 'signed_out';
  await act(async () => mockUser.forEach(listener => listener({ reason: 'signed-out', userId: null })));
  expect(text()).toContain('Phiên đăng nhập đã hết hạn');
  expect(mockStore.get('cutit_rn_notice')).toBe('signedOut');

  await act(async () => mockUser.forEach(listener => listener({ reason: 'signed-in', userId: 'u1' })));
  expect(tree!.toJSON()).toBeNull();
  expect(mockStore.has('cutit_rn_notice')).toBe(false);
});

test('thông báo tài khoản bị xóa còn hiện khi mở lại app và chỉ có nút Đã hiểu', async () => {
  mockStore.set('cutit_rn_notice', 'accountDeleted');
  await act(async () => { tree = create(<Shell />); });
  expect(text()).toContain('Tài khoản đã bị xóa trên thiết bị khác');
  expect(button('Đăng nhập')).toBeUndefined();
  await act(async () => button('Đã hiểu').props.onPress());
  expect(tree!.toJSON()).toBeNull();
});

test('tài khoản bị khóa chỉ báo một lần và không chồng lên màn khóa', async () => {
  await act(async () => { tree = create(<Shell />); });
  await act(async () => mockLocked.forEach(listener => listener()));
  const dialog = tree!.root.findAll(node => String(node.type) === 'UpdateDialog')[0];
  await act(async () => dialog.props.dismiss());
  await act(async () => mockLocked.forEach(listener => listener()));
  expect(tree!.toJSON()).toBeNull();

  await act(async () => tree!.unmount());
  mockStore.set('cutit_rn_notice', 'accountLocked');
  await act(async () => { tree = create(<Shell path="/tai-khoan-bi-khoa" />); });
  expect(tree!.toJSON()).toBeNull();
});

test('hộp thoại chung chạy đúng nút, đóng ngoài là hủy, chưa có khung app thì dùng hộp của máy', async () => {
  appAlert('Tiêu đề', 'Nội dung');
  expect(mockSystemAlert).toHaveBeenCalledWith('Tiêu đề', 'Nội dung');
  await act(async () => { tree = create(<AppAlertHost open={open} />); });
  const agree = jest.fn();
  const cancel = jest.fn();
  const ask = () => appAlert('Gửi giọng nói?', 'Tóm tắt', [
    { text: 'Để sau', style: 'cancel', onPress: cancel }, { text: 'Đồng ý', onPress: agree },
  ], { cancelable: true, details: { label: 'Chi tiết', text: 'Phần đầy đủ' } });

  await act(async () => ask());
  expect(text()).not.toContain('Phần đầy đủ');
  await act(async () => button('Đồng ý').props.onPress());
  expect(agree).toHaveBeenCalledTimes(1);
  expect(tree!.toJSON()).toBeNull();

  await act(async () => ask());
  await act(async () => tree!.root.findAll(node => String(node.type) === 'Modal')[0].props.onRequestClose());
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(agree).toHaveBeenCalledTimes(1);
  expect(mockSystemAlert).toHaveBeenCalledTimes(1);
});
