import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockSocial = {
  getSocialMe: jest.fn(),
  listFriends: jest.fn(),
  setDisplayName: jest.fn(),
  setHandle: jest.fn(),
  listFriendRequests: jest.fn(),
  listFriendSuggestions: jest.fn(),
  searchPeople: jest.fn(),
  inviteFound: jest.fn(),
  cancelFriendRequest: jest.fn(),
  acceptFriendRequest: jest.fn(),
  sendFriendRequest: jest.fn(),
  getSearchSetting: jest.fn(),
  setFindableByName: jest.fn(),
};
const mockFriendsApi = {
  list: jest.fn(),
  invite: jest.fn(),
  accept: jest.fn(),
  setGoal: jest.fn(),
  remove: jest.fn(),
};
let mockUiLanguage: 'vi' | 'en' = 'vi';
const mockUserListeners = new Set<() => void>();

jest.mock('react-native', () => ({
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => undefined }) },
  Image: 'Image',
  NativeModules: {},
  Platform: { OS: 'android', select: (map: Record<string, string>) => map.android ?? map.default },
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  Share: { share: jest.fn(async () => ({ action: 'sharedAction' })) },
  StyleSheet: { create: (styles: object) => styles, hairlineWidth: 1 },
  Text: 'Text',
  TextInput: 'TextInput',
  View: 'View',
}));
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Circle: 'Circle',
  Path: 'Path',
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
    searchPeople: (...args: unknown[]) => mockSocial.searchPeople(...args),
    inviteFound: (...args: unknown[]) => mockSocial.inviteFound(...args),
    cancelFriendRequest: (...args: unknown[]) => mockSocial.cancelFriendRequest(...args),
    acceptFriendRequest: (...args: unknown[]) => mockSocial.acceptFriendRequest(...args),
    sendFriendRequest: (...args: unknown[]) => mockSocial.sendFriendRequest(...args),
    getSearchSetting: (...args: unknown[]) => mockSocial.getSearchSetting(...args),
    setFindableByName: (...args: unknown[]) => mockSocial.setFindableByName(...args),
  }),
}));
jest.mock('../src/friends/friendsApi', () => ({
  dayKey: () => '2026-12-30',
  friendsApi: {
    list: (...args: unknown[]) => mockFriendsApi.list(...args),
    invite: (...args: unknown[]) => mockFriendsApi.invite(...args),
    accept: (...args: unknown[]) => mockFriendsApi.accept(...args),
    setGoal: (...args: unknown[]) => mockFriendsApi.setGoal(...args),
    remove: (...args: unknown[]) => mockFriendsApi.remove(...args),
  },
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
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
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
  SettingSwitchRow: 'SettingSwitchRow',
  WebField: 'WebField',
}));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/friends/FriendDiscovery', () => ({
  FriendDiscovery: 'FriendDiscovery',
  SuggestMeSwitch: 'SuggestMeSwitch',
}));
jest.mock('../src/friends/SocialChat', () => ({
  ConversationPage: 'ConversationPage',
  InboxPage: 'InboxPage',
  CreateGroupPage: 'CreateGroupPage',
  OpenDirectPage: 'OpenDirectPage',
}));

import { GatewayRequestError, type GatewayErrorKind } from '@vietlearning/api-client';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import { FindableByNameSwitch, SearchResults } from '../src/friends/FriendSearch';
import { SocialRoutes } from '../src/friends/SocialRoutes';

const gwErr = (status: number, code: string, kind: GatewayErrorKind = 'server') =>
  new GatewayRequestError(kind, code, status, code);
const found = (n: number, over: Partial<FriendSearchResult> = {}): FriendSearchResult => ({
  id: String(n).padStart(32, '0'),
  displayName: `Người ${n}`,
  relation: 'none',
  refId: null,
  mutualFriends: 0,
  mutualNames: [],
  sharedGroup: null,
  ...over,
});
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

let tree: ReactTestRenderer | undefined;
const flush = async () => {
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
};
const mount = async (el: React.ReactElement) => {
  await act(async () => { tree = create(el); });
  await act(flush);
};
const allText = () =>
  tree!.root.findAllByType('Text' as never).map(n => [n.props.children].flat().join('')).join('\n');
const hasDisplayNone = (style: unknown) =>
  [style].flat().some(s => Boolean(s && typeof s === 'object' && 'display' in s && (s as { display?: string }).display === 'none'));
const privacyBodyOf = () => {
  const sw = byId('findable-by-name-switch')[0]!;
  let node = sw.parent;
  while (node && !(typeof node.type === 'string' && (node.type as unknown) === 'View' && Array.isArray(node.props.style) && (node.parent?.type as unknown) === 'SettingPaper')) {
    node = node.parent;
  }
  return node!;
};
const byId = (id: string) =>
  tree!.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);
const button = (label: string) =>
  tree!.root.findAll(n => typeof n.type === 'string' && (n.props.accessibilityLabel === label || n.props.label === label))[0];
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`Không thấy nút: ${label}`);
  await act(async () => { target.props.onPress(); await flush(); });
};
const typeSearch = async (value: string) => {
  const input = byId('find-friend-input')[0];
  if (!input) throw new Error('Không thấy ô tìm bạn');
  await act(async () => { input.props.onChangeText(value); });
};
const advanceSearch = async (ms = 300) => {
  await act(async () => {
    jest.advanceTimersByTime(ms);
    await flush();
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.resetAllMocks();
  mockUiLanguage = 'vi';
  mockUserListeners.clear();
  mockSocial.getSocialMe.mockResolvedValue({
    ineligible: null,
    handle: 'toi.la',
    suggestedHandle: null,
    chatAvailable: true,
    settings: { suggestible: true },
  });
  mockSocial.listFriends.mockResolvedValue({ displayName: 'Tôi', friends: [], invite: null, maxFriends: 5 });
  mockSocial.searchPeople.mockResolvedValue({ results: [] });
  mockSocial.getSearchSetting.mockResolvedValue({ findableByName: true });
  mockSocial.setFindableByName.mockResolvedValue(undefined);
  mockSocial.sendFriendRequest.mockResolvedValue({ status: 'pending' });
  mockSocial.inviteFound.mockResolvedValue({ status: 'pending', requestId: 'req-1' });
  mockSocial.cancelFriendRequest.mockResolvedValue(undefined);
  mockSocial.acceptFriendRequest.mockResolvedValue({ id: 'friend-1' });
  mockFriendsApi.accept.mockResolvedValue({ id: 'friend-1', displayName: 'Minh' });
  mockFriendsApi.list.mockResolvedValue({ displayName: 'Tôi', friends: [], invite: { code: 'WXYZ-2345' }, maxFriends: 5 });
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
  jest.useRealTimers();
});

describe('Một ô tìm bạn (PR 615)', () => {
  it('debounce 300ms, ô tìm nằm trên FriendDiscovery, ẩn nút gửi ban đầu và chặn Enter khi chưa hiện nút', async () => {
    const open = jest.fn();
    mockSocial.searchPeople.mockResolvedValue({
      results: [found(1, { displayName: 'An', mutualFriends: 1, mutualNames: ['Mai'], sharedGroup: 'Lớp tối' })],
    });
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={open} />);

    // Kiểm tra thứ tự đã duyệt: (1) ô tìm & kết quả -> (2) thẻ Gửi link mời -> (3) nhập mã/dán link + tên & chép -> (4) Ai tìm được mình (mặc định đóng) -> (5) FriendDiscovery
    expect(tree!.root.findAllByType('SettingPaper' as never).length).toBeGreaterThanOrEqual(1);
    expect(byId('find-friend-input')[0]!.props.accessibilityLabel).toBe('Tìm bạn');
    expect(byId('find-friend-input')[0]!.props.placeholder).toBe('Gõ tên, @tên, mã mời hoặc dán link');
    expect(allText()).not.toContain('Tìm bạn');
    expect(allText()).toContain('Link dùng một lần, trong 48 giờ.');
    expect(byId('find-send-link')).toHaveLength(1);
    expect(byId('find-enter-code-row')).toHaveLength(1);
    expect(byId('find-copy-handle')[0]!.type).toBe('Pressable');
    expect(byId('find-copy-handle')[0]!.props.accessibilityLabel).toBe('Chép');
    expect(byId('find-friend-hint')).toHaveLength(0);
    expect(byId('find-friend-submit')).toHaveLength(0);

    const children = tree!.root.findByType('DetailPage' as never).props.children;
    const flat = React.Children.toArray(children) as React.ReactElement[];
    expect(tree!.root.findAllByType('FriendDiscovery' as never)).toHaveLength(1);
    const privacyIdx = flat.findIndex(c => c.type === 'SettingPaper');
    const discoveryIdx = flat.findIndex(c => c.type === 'FriendDiscovery');
    expect(privacyIdx).toBeGreaterThan(0);
    expect(discoveryIdx).toBeGreaterThan(privacyIdx);
    const discoveryProps = flat[discoveryIdx]!.props as { only?: string; layout?: string; quiet?: boolean };
    expect(discoveryProps.only).toBeUndefined();
    expect(discoveryProps.layout).toBeUndefined();
    expect(discoveryProps.quiet).toBeUndefined();

    await act(async () => {
      byId('find-enter-code-row')[0]!.props.onPress();
      await flush();
    });
    expect(allText()).toContain('Dán mã mời hoặc đường link vào ô tìm ở trên rồi bấm Kết bạn.');

    expect(byId('find-privacy-toggle')[0]!.props.accessibilityState).toEqual({ expanded: false });
    expect(byId('findable-by-name-switch')).toHaveLength(1);
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(true);
    await act(async () => {
      byId('find-privacy-toggle')[0]!.props.onPress();
      await flush();
    });
    expect(byId('find-privacy-toggle')[0]!.props.accessibilityState).toEqual({ expanded: true });
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(false);
    expect(tree!.root.findByType('SuggestMeSwitch' as never).props).toMatchObject({ bare: true, last: false, initial: true });
    expect(byId('findable-by-name-switch')).toHaveLength(1);

    await typeSearch('  an  ');
    await act(async () => { byId('find-friend-input')[0]!.props.onSubmitEditing(); });
    expect(mockSocial.sendFriendRequest).not.toHaveBeenCalled();
    expect(mockFriendsApi.accept).not.toHaveBeenCalled();

    await advanceSearch(299);
    expect(mockSocial.searchPeople).not.toHaveBeenCalled();
    await advanceSearch(1);
    expect(mockSocial.searchPeople).toHaveBeenCalledTimes(1);
    expect(mockSocial.searchPeople).toHaveBeenCalledWith('an', expect.any(AbortSignal));
    expect(allText()).toContain('An');
    expect(allText()).toContain('Mai là bạn chung · Cùng nhóm Lớp tối');
    expect(byId('find-friend-submit')).toHaveLength(0);
  });

  it('hủy yêu cầu cũ bằng AbortController và phản hồi cũ không đè phản hồi mới', async () => {
    const p1 = deferred<{ results: FriendSearchResult[] }>();
    const p2 = deferred<{ results: FriendSearchResult[] }>();
    mockSocial.searchPeople.mockReturnValueOnce(p1.promise).mockReturnValueOnce(p2.promise);
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    await typeSearch('an');
    await advanceSearch(300);
    expect(mockSocial.searchPeople).toHaveBeenCalledTimes(1);
    const signal1 = mockSocial.searchPeople.mock.calls[0][1] as AbortSignal;
    expect(signal1.aborted).toBe(false);

    await typeSearch('binh');
    expect(signal1.aborted).toBe(true);
    await advanceSearch(300);
    expect(mockSocial.searchPeople).toHaveBeenCalledTimes(2);
    expect(mockSocial.searchPeople).toHaveBeenLastCalledWith('binh', expect.any(AbortSignal));

    await act(async () => {
      p2.resolve({ results: [found(2, { displayName: 'Bình' })] });
      await flush();
    });
    expect(allText()).toContain('Bình');

    await act(async () => {
      p1.resolve({ results: [found(1, { displayName: 'An cũ' })] });
      await flush();
    });
    expect(allText()).toContain('Bình');
    expect(allText()).not.toContain('An cũ');
  });

  it.each([
    ['search_disabled', 404],
    ['chat_disabled', 404],
  ])('rơi về cách cũ khi máy chủ trả %s (%s): hiện gợi ý, mở nút gửi @tên', async (code, status) => {
    mockSocial.searchPeople.mockRejectedValue(gwErr(status, code));
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    await typeSearch('@lan_anh');
    // @tên hợp lệ thì hiện nút gửi ngay
    expect(byId('find-friend-submit')).toHaveLength(1);
    await advanceSearch(300);
    expect(byId('find-friend-hint')).toHaveLength(1);
    expect(allText()).toContain('Hỏi bạn ấy tên bạn bè (như thu.ha) hoặc mã mời (như ABCD-2345).');
    expect(byId('friend-search-empty')).toHaveLength(0);

    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(mockSocial.sendFriendRequest).toHaveBeenCalledWith('lan_anh', expect.anything());
    expect(allText()).toContain('Đã gửi lời mời');

    // Sau khi searchOff=true, gõ thêm không gọi searchPeople nữa và nút gửi vẫn hiện
    mockSocial.searchPeople.mockClear();
    await typeSearch('ab');
    await advanceSearch(300);
    expect(mockSocial.searchPeople).not.toHaveBeenCalled();
    expect(byId('find-friend-submit')).toHaveLength(1);
    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(allText()).toContain('Chưa đúng dạng');
  });

  it('lỗi mạng tạm thời không tắt tìm vĩnh viễn nhưng vẫn hiện nút gửi khi chữ gõ gửi được', async () => {
    mockSocial.searchPeople
      .mockRejectedValueOnce(new GatewayRequestError('offline', 'offline'))
      .mockResolvedValueOnce({ results: [found(1, { displayName: 'Lan' })] });
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    await typeSearch('lan_anh');
    expect(byId('find-friend-submit')).toHaveLength(0);
    await advanceSearch(300);
    expect(byId('find-friend-hint')).toHaveLength(0);
    expect(byId('friend-search-empty')).toHaveLength(0);
    expect(byId('find-friend-submit')).toHaveLength(1);

    await typeSearch('lan');
    await advanceSearch(300);
    expect(mockSocial.searchPeople).toHaveBeenCalledTimes(2);
    expect(allText()).toContain('Lan');
  });

  it.each([
    ['ABCD-2345'],
    ['https://app.becutit.me/moi/ABCD2345'],
  ])('phân biệt mã có gạch/link (%s): không tìm tên, hiện nút ngay, bấm mới kết bạn', async typed => {
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    await typeSearch(typed);
    await advanceSearch(300);
    expect(mockSocial.searchPeople).not.toHaveBeenCalled();
    expect(mockFriendsApi.accept).not.toHaveBeenCalled();
    expect(byId('find-friend-submit')).toHaveLength(1);
    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(mockFriendsApi.accept).toHaveBeenCalledWith('ABCD2345', '2026-12-30', expect.anything());
    expect(allText()).toContain('Đã kết bạn với Minh!');
  });

  it('phân biệt mã có khoảng trắng ("abcd 2345"): tìm tên trước, không thấy ai mới hiện nút kết bạn', async () => {
    mockSocial.searchPeople.mockResolvedValueOnce({ results: [] });
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    await typeSearch('abcd 2345');
    expect(byId('find-friend-submit')).toHaveLength(0);
    await advanceSearch(300);
    expect(mockSocial.searchPeople).toHaveBeenCalledWith('abcd 2345', expect.anything());
    expect(byId('friend-search-empty')).toHaveLength(1);
    expect(byId('find-friend-submit')).toHaveLength(1);

    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(mockFriendsApi.accept).toHaveBeenCalledWith('ABCD2345', '2026-12-30', expect.anything());
    expect(allText()).toContain('Đã kết bạn với Minh!');
  });

  it('mã 8 ký tự gõ liền: thử handle trước, handle_not_found mới thử mã mời; cả hai sai vẫn một câu trung tính', async () => {
    mockSocial.searchPeople.mockResolvedValue({ results: [] });
    mockSocial.sendFriendRequest.mockRejectedValue(gwErr(404, 'handle_not_found'));
    mockFriendsApi.accept
      .mockResolvedValueOnce({ id: 'f1', displayName: 'Minh' })
      .mockRejectedValueOnce(gwErr(404, 'invite_invalid'));
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    await typeSearch('abcd2345');
    await advanceSearch(300);
    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(mockSocial.sendFriendRequest).toHaveBeenCalledWith('abcd2345', expect.anything());
    expect(mockFriendsApi.accept).toHaveBeenCalledWith('ABCD2345', '2026-12-30', expect.anything());
    expect(allText()).toContain('Đã kết bạn với Minh!');

    await typeSearch('nguoila1');
    await advanceSearch(300);
    await act(async () => {
      byId('find-friend-submit')[0]!.props.onPress();
      await flush();
    });
    expect(allText()).toContain('Không tìm thấy. Kiểm tra lại tên hoặc xin bạn một mã mới.');
  });

  it('giữ mọi nút theo quan hệ: none/friend/sent/received/accepted, chặn bấm kép và xử lý lỗi', async () => {
    const onChanged = jest.fn();
    const onMessage = jest.fn();
    mockSocial.inviteFound
      .mockResolvedValueOnce({ status: 'pending', requestId: 'req-10' })
      .mockResolvedValueOnce({ status: 'accepted' });
    const list = [
      found(1, { displayName: 'Minh Một', relation: 'none' }),
      found(2, { displayName: 'Minh Hai', relation: 'none' }),
      found(3, { displayName: 'Minh Bạn', relation: 'friend', refId: 'f-3' }),
      found(4, { displayName: 'Minh Đã Gửi', relation: 'sent', refId: 'r-4' }),
      found(5, { displayName: 'Minh Mời', relation: 'received', refId: 'r-5' }),
    ];
    await mount(
      <SearchResults query="minh" results={list} chat onFriendsChanged={onChanged} onMessage={onMessage} />,
    );

    const addOne = button('Kết bạn Minh Một');
    await act(async () => {
      addOne!.props.onPress();
      addOne!.props.onPress();
      await flush();
    });
    expect(mockSocial.inviteFound).toHaveBeenCalledTimes(1);
    expect(mockSocial.inviteFound).toHaveBeenCalledWith(found(1).id, 'minh', expect.any(AbortSignal));
    expect(button('Hủy lời mời Minh Một')?.findByType('Text' as never).props.children).toBe('Hủy lời mời');
    expect(button('Hủy lời mời Minh Một')?.props.style({ pressed: false })).toEqual(
      expect.arrayContaining([expect.objectContaining({ minHeight: 44 })]),
    );

    await press('Kết bạn Minh Hai');
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(allText()).toContain('Đã là bạn');

    expect(allText()).toContain('Bạn bè');
    await press('Nhắn tin Minh Bạn');
    expect(onMessage).toHaveBeenCalledWith('f-3');

    await press('Hủy lời mời Minh Đã Gửi');
    expect(mockSocial.cancelFriendRequest).toHaveBeenCalledWith('r-4', expect.any(AbortSignal));
    expect(button('Kết bạn Minh Đã Gửi')).toBeTruthy();

    await press('Chấp nhận Minh Mời');
    expect(mockSocial.acceptFriendRequest).toHaveBeenCalledWith('r-5', expect.any(AbortSignal));
    expect(onChanged).toHaveBeenCalledTimes(2);
    await press('Nhắn tin Minh Mời');
    expect(onMessage).toHaveBeenCalledWith('friend-1');

    // Lỗi search_result_gone hoàn lại nút Kết bạn và báo lỗi
    mockSocial.inviteFound.mockRejectedValueOnce(gwErr(404, 'search_result_gone'));
    await press('Kết bạn Minh Đã Gửi');
    expect(allText()).toContain('Mục này không còn nữa.');
    expect(button('Kết bạn Minh Đã Gửi')).toBeTruthy();

    // Lỗi request_limit
    mockSocial.inviteFound.mockRejectedValueOnce(gwErr(429, 'request_limit'));
    await press('Kết bạn Minh Đã Gửi');
    expect(allText()).toContain('Hôm nay bạn đã gửi khá nhiều lời mời.');

    // Lỗi offline
    mockSocial.inviteFound.mockRejectedValueOnce(gwErr(0, 'offline', 'offline'));
    await press('Kết bạn Minh Đã Gửi');
    expect(allText()).toContain('Bạn đang ngoại tuyến.');
  });

  it('công tắc Cho người khác tìm mình theo tên: đọc khi mở, hoàn lại khi lưu lỗi, ẩn khi đọc lỗi', async () => {
    await mount(<FindableByNameSwitch />);
    const sw = () => tree!.root.findByType('SettingSwitchRow' as never);
    expect(sw().props.checked).toBe(true);

    await act(async () => { sw().props.onChange(false); await flush(); });
    expect(mockSocial.setFindableByName).toHaveBeenCalledWith(false);
    expect(sw().props.checked).toBe(false);

    mockSocial.setFindableByName.mockRejectedValueOnce(new Error('mạng'));
    await act(async () => { sw().props.onChange(true); await flush(); });
    expect(sw().props.checked).toBe(false);
    expect(allText()).toContain('Chưa lưu được, hãy thử lại.');

    await act(async () => { tree!.unmount(); });
    mockSocial.getSearchSetting.mockRejectedValueOnce(gwErr(404, 'not_found'));
    await mount(<FindableByNameSwitch />);
    expect(tree!.toJSON()).toBeNull();
  });

  it('hàng gập quyền riêng tư giữ hai công tắc luôn gắn để không mất giá trị/lỗi; ẩn cả thẻ khi cả hai không có gì để hiện', async () => {
    mockSocial.setFindableByName.mockRejectedValueOnce(new Error('mạng'));
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    const privacyCard = () =>
      (React.Children.toArray(tree!.root.findByType('DetailPage' as never).props.children) as React.ReactElement[])
        .find(c => c.type === 'SettingPaper')!;
    expect(hasDisplayNone((privacyCard().props as { style?: unknown }).style)).toBe(false);
    const suggestNode = tree!.root.findByType('SuggestMeSwitch' as never);
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(true);

    await act(async () => { byId('find-privacy-toggle')[0]!.props.onPress(); await flush(); });
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(false);
    await act(async () => { byId('findable-by-name-switch')[0]!.props.onChange(false); await flush(); });
    expect(byId('findable-by-name-switch')[0]!.props.checked).toBe(true);
    expect(allText()).toContain('Chưa lưu được, hãy thử lại.');

    await act(async () => { byId('find-privacy-toggle')[0]!.props.onPress(); await flush(); });
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(true);
    expect(tree!.root.findByType('SuggestMeSwitch' as never)).toBe(suggestNode);
    expect(byId('findable-by-name-switch')[0]!.props.checked).toBe(true);
    expect(allText()).toContain('Chưa lưu được, hãy thử lại.');

    await act(async () => { byId('find-privacy-toggle')[0]!.props.onPress(); await flush(); });
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(false);
    expect(allText()).toContain('Chưa lưu được, hãy thử lại.');

    await act(async () => { tree!.unmount(); });
    mockSocial.getSocialMe.mockResolvedValue({
      ineligible: null,
      handle: 'toi.la',
      suggestedHandle: null,
      chatAvailable: true,
      settings: {},
    });
    mockSocial.getSearchSetting.mockRejectedValue(gwErr(404, 'not_found'));
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(hasDisplayNone((privacyCard().props as { style?: unknown }).style)).toBe(true);

    await act(async () => { tree!.unmount(); });
    mockSocial.getSearchSetting.mockResolvedValue({ findableByName: true });
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(hasDisplayNone((privacyCard().props as { style?: unknown }).style)).toBe(false);
    expect(tree!.root.findByType('SuggestMeSwitch' as never).props.last).toBe(false);

    await act(async () => { tree!.unmount(); });
    mockSocial.getSocialMe.mockResolvedValue({
      ineligible: null,
      handle: 'toi.la',
      suggestedHandle: null,
      chatAvailable: true,
      settings: { suggestible: true },
    });
    mockSocial.getSearchSetting.mockRejectedValue(gwErr(404, 'not_found'));
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);
    expect(hasDisplayNone((privacyCard().props as { style?: unknown }).style)).toBe(false);
    expect(tree!.root.findByType('SuggestMeSwitch' as never).props.last).toBe(true);
  });

  it('chữ tiếng Anh (en) khớp web cho ô tìm, kết quả rỗng, nút quan hệ và công tắc riêng tư', async () => {
    mockUiLanguage = 'en';
    mockSocial.searchPeople.mockResolvedValue({ results: [] });
    await mount(<SocialRoutes route="/ban-be/tim" onBack={jest.fn()} open={jest.fn()} />);

    expect(tree!.root.findByType('DetailPage' as never).props.title).toBe('Add a friend');
    expect(byId('find-friend-input')[0]!.props.accessibilityLabel).toBe('Find a friend');
    expect(byId('find-friend-input')[0]!.props.placeholder).toBe('Type a name, @username, invite code or paste a link');
    expect(allText()).not.toContain('Find a friend');
    expect(allText()).toContain('Works once, for 48 hours.');
    expect(byId('find-privacy-toggle')[0]!.props.accessibilityLabel).toBe('Who can find me?');
    expect(byId('find-privacy-toggle')[0]!.props.accessibilityState).toEqual({ expanded: false });
    expect(byId('findable-by-name-switch')).toHaveLength(1);
    expect(hasDisplayNone(privacyBodyOf().props.style)).toBe(true);
    await act(async () => {
      byId('find-privacy-toggle')[0]!.props.onPress();
      await flush();
    });
    expect(byId('findable-by-name-switch')[0]!.props.label).toBe('Let others find me by name');
    expect(byId('findable-by-name-switch')[0]!.props.hint).toBe('Anyone can find you by your display name. Under 18? It is best to keep this off.');
    expect(allText()).not.toContain('Cho người khác');

    await typeSearch('nobody');
    await advanceSearch(300);
    expect(allText()).toContain('No one found with this name. People you don’t know only appear when they turn on search by name. You can send an invite link.');

    await act(async () => { tree!.unmount(); });
    await mount(
      <SearchResults
        query="a"
        chat={false}
        results={[
          found(1, { displayName: 'Alice', relation: 'none', mutualFriends: 2, mutualNames: ['Ben', 'Cat'] }),
          found(2, { displayName: 'Bob', relation: 'friend', refId: 'f-2' }),
        ]}
      />,
    );
    expect(allText()).toContain('Ben and Cat are mutual friends');
    expect(button('Add friend Alice')).toBeTruthy();
    expect(allText()).toContain('Friends');
    expect(button('Message Bob')).toBeUndefined();
  });
});
