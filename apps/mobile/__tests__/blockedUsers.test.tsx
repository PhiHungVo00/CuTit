import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { request } from '@vietlearning/api-client';
import { BlockedUsersPage } from '../src/more/BlockedUsersPage';

const mockInfo = jest.fn();

jest.mock('react-native', () => ({
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('@vietlearning/api-client', () => ({
  ...jest.requireActual('@vietlearning/api-client'),
  request: jest.fn(),
}));
jest.mock('../src/auth/session', () => ({
  session: {
    info: () => mockInfo(),
    getUserToken: jest.fn(),
    onUserChange: () => () => undefined,
  },
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/more/DetailParts', () => ({
  DetailPage: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/more/WebControls', () => ({
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
}));

const api = request as unknown as jest.Mock;
const LAN = {
  userId: '11111111-1111-4111-8111-111111111111',
  displayName: 'Lan',
  blockedAt: '2026-12-30T01:00:00.000Z',
};
let screen: ReactTestRenderer;

const texts = () => screen.root.findAllByType(Text).map(node => node.props.children);
const open = async () => {
  await act(async () => {
    screen = create(<BlockedUsersPage onBack={jest.fn()} open={jest.fn()} />);
  });
};
const press = async (testID: string) => {
  await act(async () => {
    screen.root.findByProps({ testID }).props.onPress();
  });
};

beforeEach(() => {
  jest.resetAllMocks();
  mockInfo.mockResolvedValue({ userId: 'me', kind: 'account' });
});
afterEach(() => act(() => screen.unmount()));

test('hiện người đã chặn; bỏ chặn gọi DELETE rồi mới gỡ dòng', async () => {
  api.mockResolvedValueOnce({ blocked: [LAN] }).mockResolvedValueOnce({ blocked: false });
  await open();
  expect(texts()).toContain('Lan');
  await press(`unblock-${LAN.userId}`);
  expect(api.mock.calls[1][0]).toBe(`/v1/chat/blocks/${LAN.userId}`);
  expect(api.mock.calls[1][1]).toMatchObject({ method: 'DELETE' });
  expect(texts()).not.toContain('Lan');
  expect(texts()).toContain('Đã bỏ chặn Lan.');
  expect(texts()).toContain('Bạn chưa chặn ai.');
});

test('bỏ chặn lỗi thì dòng còn nguyên', async () => {
  api.mockResolvedValueOnce({ blocked: [LAN] }).mockRejectedValueOnce(new Error('x'));
  await open();
  await press(`unblock-${LAN.userId}`);
  expect(texts()).toContain('Lan');
  expect(texts()).toContain('Chưa bỏ chặn được. Thử lại nhé.');
});

test('không có tài khoản thì không gọi máy chủ', async () => {
  mockInfo.mockResolvedValue({ userId: 'g', kind: 'guest' });
  await open();
  expect(texts()).toContain('Cần tài khoản đang kết nối để xem danh sách này.');
  expect(api).not.toHaveBeenCalled();
});
