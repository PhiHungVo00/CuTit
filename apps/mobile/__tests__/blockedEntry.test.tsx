import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { PrivacySettingsPage } from '../src/more/SettingsPages';

const mockInfo = jest.fn();

jest.mock('react-native', () => ({
  AccessibilityInfo: {},
  Linking: {},
  NativeModules: {},
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('../src/auth/session', () => ({
  session: { info: () => mockInfo() },
  authErrorMessage: () => '',
}));
jest.mock('../src/auth/accountExport', () => ({ shareAccountExport: jest.fn() }));
jest.mock('../src/auth/sensitiveClipboard', () => ({ copySensitive: jest.fn() }));
jest.mock('../src/sync/syncEngine', () => ({}));
jest.mock('../src/ui/CuIcon', () => ({}));
jest.mock('../src/more/DetailParts', () => ({
  DetailPage: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('../src/more/WebControls', () => ({
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
  SettingSwitchRow: 'SettingSwitchRow',
}));
jest.mock('../src/more/deviceSettings', () => ({
  updateDeviceSettings: jest.fn(),
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
}));
jest.mock('../src/more/AccountSecurity', () => ({ AccountSecurity: 'AccountSecurity' }));
jest.mock('../src/more/EventPrivacyPage', () => ({ EventPrivacyPage: 'EventPrivacyPage' }));
jest.mock('../src/more/BlockedUsersPage', () => ({ BlockedUsersPage: 'BlockedUsersPage' }));
jest.mock('../src/more/SyncLine', () => ({ SyncLine: 'SyncLine' }));
jest.mock('../src/lesson/learningStore', () => ({ getLearningState: () => ({ srs: {} }) }));
jest.mock('../src/friends/featureFlags', () => ({
  isEventSharingEnabled: () => false,
  resolveFriendActivityFlags: () => ({ diligenceEnabled: false }),
}));
jest.mock('../src/friends/friendsApi', () => ({
  loadFriendActivityFlags: () => Promise.resolve(undefined),
}));
jest.mock('../src/friends/SocialRoutes', () => ({
  useSocialChatAvailable: () => false,
}));
jest.mock('../src/push/PushPromptCard', () => ({
  AnnouncementPushCard: 'AnnouncementPushCard',
  SocialPushCard: 'SocialPushCard',
}));

let screen: ReactTestRenderer;
const open = jest.fn();
const show = async (route?: string) => {
  await act(async () => {
    screen = create(<PrivacySettingsPage onBack={jest.fn()} open={open} route={route} />);
  });
};
const entry = () => screen.root.findAll(node => node.props.testID === 'privacy-blocked');

beforeEach(() => {
  open.mockReset();
  mockInfo.mockResolvedValue({ userId: 'me', kind: 'account' });
});
afterEach(() => act(() => screen.unmount()));

test('tài khoản thấy nút "Người đã chặn" và mở đúng đường dẫn', async () => {
  await show();
  act(() => entry()[0]!.props.onPress());
  expect(open).toHaveBeenCalledWith('/cai-dat/quyen-rieng-tu?muc=da-chan');
});

test('khách không thấy nút', async () => {
  mockInfo.mockResolvedValue({ userId: 'g', kind: 'guest' });
  await show();
  expect(entry()).toHaveLength(0);
});

test('đường dẫn muc=da-chan mở trang Người đã chặn', async () => {
  await show('/cai-dat/quyen-rieng-tu?muc=da-chan');
  expect(screen.root.findAll(node => String(node.type) === 'BlockedUsersPage')).toHaveLength(1);
});
