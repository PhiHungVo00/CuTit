import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

const mockSocial = {
  getSocialMe: jest.fn(),
  listFriendRequests: jest.fn(),
  listFriendSuggestions: jest.fn(),
  acceptFriendRequest: jest.fn(),
  declineFriendRequest: jest.fn(),
  cancelFriendRequest: jest.fn(),
  inviteSuggestion: jest.fn(),
  dismissSuggestion: jest.fn(),
  updateSettings: jest.fn(),
};
const mockUserListeners = new Set<() => void>();

jest.mock('react-native', () => ({
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('@vietlearning/api-client', () => ({
  GatewayRequestError: class GatewayRequestError extends Error {
    constructor(kind: string, message: string, status?: number, code?: string) {
      super(message);
      Object.assign(this, { kind, status, code });
    }
  },
}));
jest.mock('../src/auth/session', () => ({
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
jest.mock('../src/more/WebControls', () => ({
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
  SettingSwitchRow: 'SettingSwitchRow',
}));
jest.mock('../src/friends/FriendAvatar', () => ({ FriendAvatar: 'FriendAvatar' }));
jest.mock('../src/friends/SocialRoutes', () => ({ get social() { return mockSocial; } }));

import { GatewayRequestError } from '@vietlearning/api-client';
import { ChatSetup, FriendDiscovery, SuggestMeSwitch } from '../src/friends/FriendDiscovery';

const person = (n: number, over = {}) => ({ id: String(n).padStart(32, '0'), displayName: `Người ${n}`, mutualFriends: 2, sharedGroup: null, ...over });
const request = (id: string, displayName: string) => ({ id, from: { displayName }, createdAt: '2026-12-29T09:00:00.000Z' });
const gatewayError = (status: number, code: string) => new GatewayRequestError('server', code, status, code);

let tree: ReactTestRenderer | undefined;
const show = async (element: React.ReactElement) => {
  await act(async () => { tree = create(element); });
};
const text = () =>
  tree!.root.findAllByType('Text' as never).map(node => [node.props.children].flat().join('')).join('\n');
const button = (label: string) =>
  tree!.root.findAll(node => typeof node.type === 'string' && (node.props.accessibilityLabel === label || node.props.label === label))[0];
const press = async (label: string) => {
  const target = button(label);
  if (!target) throw new Error(`Không thấy nút ${label}`);
  await act(async () => { target.props.onPress(); });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUserListeners.clear();
  mockSocial.getSocialMe.mockResolvedValue({ chatAvailable: true, ineligible: null });
  mockSocial.listFriendRequests.mockResolvedValue({ requests: [] });
  mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [] });
  mockSocial.acceptFriendRequest.mockResolvedValue({ id: 'quan-he' });
  mockSocial.cancelFriendRequest.mockResolvedValue(undefined);
  mockSocial.declineFriendRequest.mockResolvedValue(undefined);
  mockSocial.inviteSuggestion.mockResolvedValue({ status: 'pending' });
  mockSocial.dismissSuggestion.mockResolvedValue(undefined);
  mockSocial.updateSettings.mockResolvedValue({});
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
});

describe('Gợi ý kết bạn (app)', () => {
  it('nêu lý do như web, mời bằng một lần bấm, chạm hai lần chỉ gửi một', async () => {
    mockSocial.listFriendSuggestions.mockResolvedValue({
      suggestions: [person(1, { sharedGroup: 'Nhóm sáu thanh' }), person(2, { mutualFriends: 1 }), person(3, { mutualFriends: 3, mutualNames: ['Mai', 'Tú'] }), person(4), person(5), person(6)],
    });
    await show(<FriendDiscovery />);
    expect(text()).toContain('2 bạn chung · Cùng nhóm Nhóm sáu thanh');
    expect(text()).toContain('1 bạn chung');
    expect(text()).toContain('Mai và 2 bạn chung khác');
    expect(text()).not.toContain('Người 6');
    expect(tree!.root.findAllByType('FriendAvatar' as never).every(a => a.props.px === 44)).toBe(true);
    const dismissBtn = button('Bỏ gợi ý Người 1');
    expect(dismissBtn?.findByType('Text' as never).props.children).toBe('✕');
    expect(dismissBtn?.props.style({ pressed: false })).toEqual(expect.arrayContaining([expect.objectContaining({ width: 44, height: 44 })]));
    const target = button('Thêm bạn Người 1');
    await act(async () => { target!.props.onPress(); target!.props.onPress(); });
    expect(mockSocial.inviteSuggestion).toHaveBeenCalledTimes(1);
    expect(mockSocial.inviteSuggestion).toHaveBeenCalledWith(person(1).id, expect.anything());
    expect(text()).toContain('Đã gửi lời mời');
    await press('Xem thêm (1)');
    expect(text()).toContain('Người 6');
  });

  it('bấm nhầm thì hủy lời mời ngay; ảnh đọc theo mã gợi ý; tab Bạn bè là dải thẻ lướt ngang', async () => {
    mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [person(1)] });
    mockSocial.inviteSuggestion.mockResolvedValue({ status: 'pending', requestId: 'loi-moi' });
    await show(<FriendDiscovery only="suggestions" />);
    expect(tree!.root.findAllByType('ScrollView' as never)).toHaveLength(1);
    expect(tree!.root.findByType('FriendAvatar' as never).props).toMatchObject({ kind: 'suggestion', id: person(1).id, px: 76 });
    expect(button('Bỏ gợi ý Người 1')?.findByType('Text' as never).props.children).toBe('Gỡ');
    await press('Thêm bạn Người 1');
    expect(button('Hủy lời mời Người 1')?.findByType('Text' as never).props.children).toBe('Hủy lời mời');
    await press('Hủy lời mời Người 1');
    expect(mockSocial.cancelFriendRequest).toHaveBeenCalledWith('loi-moi', expect.anything());
    expect(button('Thêm bạn Người 1')).toBeTruthy();
  });

  it('màn Thêm bạn dùng một FriendDiscovery có children: không gọi getSocialMe, không ScrollView, ảnh 44px, nút ✕ giữ nhãn truy cập, đúng thứ tự render như web', async () => {
    mockSocial.listFriendRequests.mockResolvedValue({ requests: [request('r1', 'Minh')] });
    mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [person(1), person(2)] });
    mockSocial.inviteSuggestion
      .mockResolvedValueOnce({ status: 'pending', requestId: 'loi-moi-2' })
      .mockRejectedValueOnce(gatewayError(404, 'suggestion_gone'));
    await show(
      <FriendDiscovery>
        <Text testID="search-slot">Thẻ tìm bạn</Text>
      </FriendDiscovery>,
    );
    expect(mockSocial.getSocialMe).not.toHaveBeenCalled();
    expect(tree!.root.findAllByType('ScrollView' as never)).toHaveLength(0);
    expect(tree!.root.findAllByType('FriendAvatar' as never).every(a => a.props.px === 44)).toBe(true);
    expect(button('Bỏ gợi ý Người 1')?.findByType('Text' as never).props.children).toBe('✕');
    await press('Thêm bạn Người 1');
    expect(button('Hủy lời mời Người 1')?.findByType('Text' as never).props.children).toBe('Hủy lời mời');
    await press('Hủy lời mời Người 1');
    expect(mockSocial.cancelFriendRequest).toHaveBeenCalledWith('loi-moi-2', expect.anything());
    await press('Thêm bạn Người 2');
    const nodes = tree!.root.findAll(n => typeof n.type === 'string' && (
      n.props.testID === 'friend-requests-title' ||
      n.props.testID === 'search-slot' ||
      n.props.testID === 'friend-suggestions-title' ||
      ((n.type as unknown) === 'Text' && n.props.accessibilityRole === 'alert')
    ));
    expect(nodes.map(n => n.props.testID ?? n.props.children)).toEqual([
      'friend-requests-title',
      'search-slot',
      'friend-suggestions-title',
      'Mục này không còn nữa.',
    ]);

    await act(async () => { tree!.unmount(); });
    mockSocial.listFriendRequests.mockRejectedValueOnce(new Error('mạng'));
    mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [person(1)] });
    await show(
      <FriendDiscovery>
        <Text testID="search-slot">Thẻ tìm bạn</Text>
      </FriendDiscovery>,
    );
    expect(mockSocial.getSocialMe).not.toHaveBeenCalled();
    expect(text()).toContain('Chưa tải được lời mời');
    const failNodes = tree!.root.findAll(n => typeof n.type === 'string' && (
      n.props.testID === 'search-slot' ||
      n.props.testID === 'friend-suggestions-title' ||
      ((n.type as unknown) === 'Text' && n.props.accessibilityRole === 'alert')
    ));
    expect(failNodes.map(n => n.props.testID ?? n.props.children)).toEqual([
      'search-slot',
      'Chưa tải được lời mời. Kiểm tra mạng rồi thử lại.',
      'friend-suggestions-title',
    ]);
    mockSocial.listFriendRequests.mockResolvedValueOnce({ requests: [request('r1', 'Minh')] });
    await press('Thử lại');
    expect(text()).toContain('Minh');
    expect(button('Xóa Minh')?.findByType('Text' as never).props.children).toBe('✕');
  });

  it('bỏ gợi ý thì hàng biến mất; gợi ý hết hạn thì bỏ hàng và nói ngắn', async () => {
    mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [person(1), person(2)] });
    mockSocial.inviteSuggestion.mockRejectedValue(gatewayError(404, 'suggestion_gone'));
    await show(<FriendDiscovery />);
    await press('Bỏ gợi ý Người 1');
    expect(text()).not.toContain('Người 1');
    await press('Thêm bạn Người 2');
    expect(text()).not.toContain('Người 2');
    expect(text()).toContain('Mục này không còn nữa.');
  });

  it('chấp nhận lời mời ngay tại hàng, báo danh sách bạn tải lại và nhắn tin được; xóa thì hàng biến mất', async () => {
    const changed = jest.fn();
    const message = jest.fn();
    mockSocial.listFriendRequests.mockResolvedValue({ requests: [request('r1', 'Minh'), request('r2', 'Lan')] });
    await show(<FriendDiscovery only="requests" onFriendsChanged={changed} onMessage={message} />);
    expect(button('Chấp nhận Minh')?.findByType('Text' as never).props.children).toBe('Chấp nhận');
    expect(button('Xóa Lan')?.findByType('Text' as never).props.children).toBe('Xóa');
    await press('Chấp nhận Minh');
    expect(mockSocial.acceptFriendRequest).toHaveBeenCalledWith('r1', expect.anything());
    expect(changed).toHaveBeenCalledTimes(1);
    expect(text()).toContain('Đã là bạn');
    await press('Nhắn tin Minh');
    expect(message).toHaveBeenCalledWith('quan-he');
    await press('Xóa Lan');
    expect(mockSocial.declineFriendRequest).toHaveBeenCalledWith('r2', expect.anything());
    expect(text()).not.toContain('Lan');
  });

  it.each(['guest', 'no_handle', 'restricted', 'pending_deletion'])('tab Bạn bè, %s: không gọi lời mời hay gợi ý', async ineligible => {
    mockSocial.getSocialMe.mockResolvedValue({ chatAvailable: true, ineligible });
    await show(<><FriendDiscovery only="requests" /><FriendDiscovery only="suggestions" /></>);
    expect(mockSocial.getSocialMe).toHaveBeenCalledTimes(2);
    expect(mockSocial.listFriendRequests).not.toHaveBeenCalled();
    expect(mockSocial.listFriendSuggestions).not.toHaveBeenCalled();
  });

  it('lỗi tải: màn Thêm bạn có Thử lại, tab Bạn bè thì ẩn', async () => {
    mockSocial.listFriendRequests.mockRejectedValue(new Error('mạng'));
    await show(<FriendDiscovery only="requests" />);
    expect(text()).toBe('');
    await act(async () => { tree!.unmount(); });
    await show(<FriendDiscovery />);
    expect(text()).toContain('Chưa tải được lời mời');
    mockSocial.listFriendRequests.mockResolvedValue({ requests: [request('r1', 'Minh')] });
    await press('Thử lại');
    expect(text()).toContain('Minh');
  });

  it('không có lời mời lẫn gợi ý thì chỉ cách khác ở màn Thêm bạn; vừa có bạn ở chỗ khác thì tải lại', async () => {
    mockSocial.listFriendRequests.mockResolvedValueOnce({ requests: [request('r1', 'Minh')] });
    await show(<FriendDiscovery revision={0}><Text testID="search-slot">Thẻ tìm bạn</Text></FriendDiscovery>);
    expect(text()).toContain('Minh');
    await act(async () => { tree!.update(<FriendDiscovery revision={1}><Text testID="search-slot">Thẻ tìm bạn</Text></FriendDiscovery>); });
    expect(text()).not.toContain('Minh');
    expect(text()).toContain('Chưa có ai để gợi ý');
    expect(text().indexOf('Thẻ tìm bạn')).toBeLessThan(text().indexOf('Chưa có ai để gợi ý'));
  });

  it('tải lại khi revision đổi giữ nguyên danh sách lời mời cũ; đổi tài khoản mới xóa ngay', async () => {
    let finishReload!: (v: { requests: ReturnType<typeof request>[] }) => void;
    let finishSwitch!: (v: { requests: ReturnType<typeof request>[] }) => void;
    mockSocial.listFriendRequests
      .mockResolvedValueOnce({ requests: [request('r1', 'Minh')] })
      .mockImplementationOnce(() => new Promise(resolve => { finishReload = resolve; }))
      .mockImplementationOnce(() => new Promise(resolve => { finishSwitch = resolve; }));
    await show(<FriendDiscovery revision={0}><Text testID="search-slot">Thẻ tìm bạn</Text></FriendDiscovery>);
    expect(text()).toContain('Minh');

    await act(async () => { tree!.update(<FriendDiscovery revision={1}><Text testID="search-slot">Thẻ tìm bạn</Text></FriendDiscovery>); });
    expect(text()).toContain('Minh');
    expect(mockSocial.listFriendRequests).toHaveBeenCalledTimes(2);

    await act(async () => { finishReload({ requests: [request('r2', 'Lan')] }); });
    expect(text()).not.toContain('Minh');
    expect(text()).toContain('Lan');

    await act(async () => { [...mockUserListeners].forEach(fn => fn()); });
    expect(text()).not.toContain('Lan');
    expect(mockSocial.listFriendRequests).toHaveBeenCalledTimes(3);
    await act(async () => { finishSwitch({ requests: [] }); });
  });

  it('lỗi từ chấp nhận/xóa lời mời hiện ở mục lời mời; lỗi từ bỏ gợi ý/hủy lời mời hiện ở mục gợi ý', async () => {
    mockSocial.listFriendRequests.mockResolvedValue({ requests: [request('r1', 'Minh')] });
    mockSocial.listFriendSuggestions.mockResolvedValue({ suggestions: [person(1)] });
    mockSocial.acceptFriendRequest.mockRejectedValueOnce(new Error('mạng'));
    mockSocial.dismissSuggestion.mockRejectedValueOnce(new Error('mạng'));
    await show(<FriendDiscovery><Text testID="search-slot">Thẻ tìm bạn</Text></FriendDiscovery>);

    const order = () => tree!.root.findAll(n => typeof n.type === 'string' && (
      n.props.testID === 'friend-requests-title' ||
      n.props.testID === 'search-slot' ||
      n.props.testID === 'friend-suggestions-title' ||
      ((n.type as unknown) === 'Text' && n.props.accessibilityRole === 'alert')
    )).map(n => n.props.testID ?? n.props.children);

    await press('Chấp nhận Minh');
    expect(order()).toEqual([
      'friend-requests-title',
      'Chưa làm được, hãy thử lại.',
      'search-slot',
      'friend-suggestions-title',
    ]);

    await press('Bỏ gợi ý Người 1');
    expect(order()).toEqual([
      'friend-requests-title',
      'Chưa làm được, hãy thử lại.',
      'search-slot',
      'friend-suggestions-title',
      'Chưa làm được, hãy thử lại.',
    ]);

    mockSocial.declineFriendRequest.mockRejectedValueOnce(gatewayError(404, 'request_not_found'));
    await press('Xóa Minh');
    expect(order()).toEqual([
      'Mục này không còn nữa.',
      'search-slot',
      'friend-suggestions-title',
      'Chưa làm được, hãy thử lại.',
    ]);
  });

  it('đổi tài khoản thì bỏ người cũ và tải lại', async () => {
    mockSocial.listFriendSuggestions.mockResolvedValueOnce({ suggestions: [person(1)] });
    await show(<FriendDiscovery />);
    expect(text()).toContain('Người 1');
    await act(async () => { [...mockUserListeners].forEach(fn => fn()); });
    expect(text()).not.toContain('Người 1');
    expect(mockSocial.listFriendSuggestions).toHaveBeenCalledTimes(2);
  });
});

describe('Quyền riêng tư và lời nhắc bật nhắn tin', () => {
  it('công tắc lưu ngay, lỗi thì trả về chỗ cũ; Gateway cũ thì không hiện', async () => {
    await show(<SuggestMeSwitch initial />);
    const row = () => tree!.root.findByType('SettingSwitchRow' as never);
    await act(async () => { row().props.onChange(false); });
    expect(mockSocial.updateSettings).toHaveBeenCalledWith({ suggestible: false });
    expect(row().props.checked).toBe(false);
    mockSocial.updateSettings.mockRejectedValueOnce(new Error('mạng'));
    await act(async () => { row().props.onChange(true); });
    expect(row().props.checked).toBe(false);
    expect(text()).toContain('Chưa lưu được');
    await act(async () => { tree!.unmount(); });
    await show(<SuggestMeSwitch initial={undefined} />);
    expect(tree!.toJSON()).toBeNull();
  });

  it('chưa đặt tên bạn bè thì nhắc và mở Tin nhắn; đủ điều kiện thì không hiện', async () => {
    const open = jest.fn();
    mockSocial.getSocialMe.mockResolvedValue({ chatAvailable: true, ineligible: 'no_handle' });
    await show(<ChatSetup onOpen={open} />);
    expect(text()).toContain('Còn một bước nữa');
    await press('Bật nhắn tin');
    expect(open).toHaveBeenCalledTimes(1);
    await act(async () => { tree!.unmount(); });
    mockSocial.getSocialMe.mockResolvedValue({ chatAvailable: true, ineligible: null });
    await show(<ChatSetup onOpen={open} />);
    expect(tree!.toJSON()).toBeNull();
  });
});
