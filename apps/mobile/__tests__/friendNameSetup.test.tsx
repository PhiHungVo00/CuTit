import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockSocial = {
  getSocialMe: jest.fn(),
  listFriends: jest.fn(),
  setDisplayName: jest.fn(),
  setHandle: jest.fn(),
  listFriendRequests: jest.fn(),
  listFriendSuggestions: jest.fn(),
};
const mockUserListeners = new Set<() => void>();

jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  NativeModules: {},
  Platform: { OS: 'android', select: (map: Record<string, string>) => map.android ?? map.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Share: { share: jest.fn(async () => ({ action: 'sharedAction' })) },
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  G: 'G',
  Path: 'Path',
  Rect: 'Rect',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    constructor(kind: string, message: string, status?: number, code?: string) {
      super(message);
      Object.assign(this, { kind, status, code });
    }
  },
}));
jest.mock('@vietlearning/api-client/social', () => ({
  createSocialRest: () => ({
    getSocialMe: (...args: unknown[]) => mockSocial.getSocialMe(...args),
    listFriends: (...args: unknown[]) => mockSocial.listFriends(...args),
    setDisplayName: (...args: unknown[]) => mockSocial.setDisplayName(...args),
    setHandle: (...args: unknown[]) => mockSocial.setHandle(...args),
    listFriendRequests: (...args: unknown[]) => mockSocial.listFriendRequests(...args),
    listFriendSuggestions: (...args: unknown[]) => mockSocial.listFriendSuggestions(...args),
  }),
}));
jest.mock('../src/auth/session', () => ({
  authErrorMessage: (err: unknown) => String(err),
  session: {
    onUserChange: (fn: () => void) => {
      mockUserListeners.add(fn);
      return () => mockUserListeners.delete(fn);
    },
  },
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: 'vi' }),
  getDeviceSettings: () => ({ uiLanguage: 'vi' }),
  updateDeviceSettings: jest.fn(),
}));
jest.mock('../src/more/DetailParts', () => ({
  DetailPage: ({ title, children }: { title: string; children: React.ReactNode }) =>
    require('react').createElement('DetailPage', { title }, children),
}));
jest.mock('../src/more/WebControls', () => ({
  MockHeroArt: 'MockHeroArt',
  PrimaryButton: 'PrimaryButton',
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
  WebField: 'WebField',
}));
jest.mock('../src/friends/FriendDiscovery', () => ({
  FriendDiscovery: 'FriendDiscovery',
  SuggestMeSwitch: 'SuggestMeSwitch',
}));
jest.mock('../src/friends/FriendSearch', () => ({
  SearchResults: 'SearchResults',
  FindableByNameSwitch: 'FindableByNameSwitch',
}));
jest.mock('../src/friends/SocialChat', () => ({
  ConversationPage: 'ConversationPage',
  InboxPage: 'InboxPage',
  CreateGroupPage: 'CreateGroupPage',
  OpenDirectPage: 'OpenDirectPage',
}));

import { SocialRoutes } from '../src/friends/SocialRoutes';

let tree: ReactTestRenderer | undefined;
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};
const mount = async (el: React.ReactElement) => {
  await act(async () => { tree = create(el); });
  await act(flush);
};
const text = () =>
  tree!.root.findAllByType('Text' as never).map(n => [n.props.children].flat().join('')).join('\n');
const byId = (id: string) => tree!.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);

beforeEach(() => {
  jest.resetAllMocks();
  mockUserListeners.clear();
  mockSocial.setDisplayName.mockResolvedValue({});
  mockSocial.setHandle.mockResolvedValue({});
  mockSocial.listFriendRequests.mockResolvedValue({ requests: [] });
  mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [] });
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
});

describe('Đặt tên kết bạn một màn (PR 601)', () => {
  it('người mới thiếu cả tên hiển thị lẫn @handle: hiện chung một màn, báo lỗi tại chỗ rồi lưu tuần tự', async () => {
    mockSocial.getSocialMe
      .mockResolvedValueOnce({ ineligible: 'no_handle', handle: null, suggestedHandle: 'an.1', chatAvailable: true, settings: {} })
      .mockResolvedValue({ ineligible: null, handle: 'an.1', suggestedHandle: null, chatAvailable: true, settings: {} });
    mockSocial.listFriends
      .mockResolvedValueOnce({ displayName: null, friends: [], invite: null, maxFriends: 5 })
      .mockResolvedValueOnce({ displayName: 'An', friends: [], invite: null, maxFriends: 5 });

    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(tree!.root.findByType('DetailPage' as never).props.title).toBe('Chọn tên bạn bè');
    expect(byId('friend-display-name')).toHaveLength(1);
    expect(byId('friend-handle-input')).toHaveLength(1);
    expect(byId('friend-handle-save')[0]!.props.disabled).toBe(false);

    await act(async () => {
      byId('friend-handle-save')[0]!.props.onPress();
      await flush();
    });
    expect(byId('friend-display-name-error')).toHaveLength(1);
    expect(mockSocial.setDisplayName).not.toHaveBeenCalled();

    await act(async () => {
      byId('friend-display-name')[0]!.props.onChangeText('An');
      byId('friend-handle-input')[0]!.props.onChangeText('@an.1');
    });
    await act(async () => {
      byId('friend-handle-save')[0]!.props.onPress();
      await flush();
    });
    await act(flush);
    expect(mockSocial.setDisplayName).toHaveBeenCalledWith('An');
    expect(mockSocial.setHandle).toHaveBeenCalledWith('an.1');
    expect(byId('find-friend-input')).toHaveLength(1);
  });

  it('có handle nhưng thiếu tên hiển thị ở màn Thêm bạn: chỉ hỏi tên hiển thị', async () => {
    mockSocial.getSocialMe.mockResolvedValue({ ineligible: null, handle: 'an.1', suggestedHandle: null, chatAvailable: true, settings: {} });
    mockSocial.listFriends.mockResolvedValue({ displayName: null, friends: [], invite: null, maxFriends: 5 });

    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(byId('friend-display-name')).toHaveLength(1);
    expect(byId('friend-handle-input')).toHaveLength(0);
    expect(text()).not.toContain('Mở Hồ sơ để đặt tên');
  });

  it('máy chủ báo display_name_required khi lưu handle: hiện thêm ô tên hiển thị tại chỗ', async () => {
    const { GatewayRequestError } = require('@vietlearning/api-client');
    mockSocial.getSocialMe.mockResolvedValue({ ineligible: 'no_handle', handle: null, suggestedHandle: 'an.2', chatAvailable: true, settings: {} });
    mockSocial.listFriends.mockResolvedValue({ displayName: 'An', friends: [], invite: null, maxFriends: 5 });
    mockSocial.setHandle.mockRejectedValueOnce(new GatewayRequestError('server', 'display_name_required', 400, 'display_name_required'));

    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(byId('friend-display-name')).toHaveLength(0);
    await act(async () => {
      byId('friend-handle-save')[0]!.props.onPress();
      await flush();
    });
    expect(byId('friend-display-name')).toHaveLength(1);
    expect(byId('friend-display-name-error')).toHaveLength(1);
  });

  it('FriendsPanel khi chưa có tên: chỉ hiện nút Đặt tên để kết bạn và dẫn tới Thêm bạn', async () => {
    const { FriendsPanel } = require('../src/friends/FriendsPanel') as typeof import('../src/friends/FriendsPanel');
    const onOpenFind = jest.fn();
    const api = {
      list: async () => ({ displayName: null, invite: null, maxFriends: 5, friends: [] }),
      invite: jest.fn(), accept: jest.fn(), setGoal: jest.fn(), remove: jest.fn(),
    };
    await mount(<FriendsPanel api={api} messagingEnabled={false} onOpenFind={onOpenFind} />);
    expect(text()).toContain('Đặt tên để kết bạn');
    expect(text()).not.toContain('Mở Hồ sơ để đặt tên');
    await act(async () => { byId('friends-open-profile')[0]!.props.onPress(); });
    expect(onOpenFind).toHaveBeenCalledTimes(1);
  });
});
