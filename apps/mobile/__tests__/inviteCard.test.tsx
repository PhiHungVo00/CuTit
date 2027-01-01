import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockUiLanguage: 'vi' | 'en' = 'vi';

jest.mock('react-native', () => ({
  Platform: { OS: 'android', select: (map: Record<string, string>) => map.android ?? map.default },
  Pressable: 'Pressable',
  Share: { share: jest.fn(async () => ({ action: 'sharedAction' })), sharedAction: 'sharedAction' },
  StyleSheet: { create: (styles: object) => styles },
  Text: 'Text',
  View: 'View',
}));
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockUiLanguage }),
  updateDeviceSettings: jest.fn(),
}));
jest.mock('../src/more/WebControls', () => ({
  PrimaryButton: 'PrimaryButton',
  QuietButton: 'QuietButton',
  SettingPaper: 'SettingPaper',
  WebField: 'WebField',
}));

import { InviteCard } from '../src/friends/InviteCard';

const sampleInvite = {
  code: 'ABCD-2345',
  expiresAt: '2026-12-31T10:00:00.000Z',
};

let tree: ReactTestRenderer | undefined;
const mount = async (el: React.ReactElement) => {
  await act(async () => { tree = create(el); });
};
const allText = () =>
  tree!.root.findAllByType('Text' as never).map(n => [n.props.children].flat().join('')).join('\n');
const byId = (id: string) =>
  tree!.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);

beforeEach(() => {
  mockUiLanguage = 'vi';
});
afterEach(async () => {
  await act(async () => { tree?.unmount(); });
  tree = undefined;
});

describe('InviteCard gọn nhẹ', () => {
  it('chưa có bạn (lead=true): không viền thẻ, ẩn tiêu đề/câu gợi ý nhưng giữ accessibilityLabel, một nút đậm và nút chữ "Có mã mời?"', async () => {
    const onAccept = jest.fn(async () => true);
    await mount(
      <InviteCard
        invite={null}
        lead
        busy={null}
        onShare={jest.fn()}
        onRenew={jest.fn()}
        onAccept={onAccept}
      />,
    );

    expect(tree!.root.findAllByType('SettingPaper' as never)).toHaveLength(0);
    expect(allText()).not.toContain('Rủ bạn học cùng');
    expect(allText()).not.toContain('Link dùng được một lần');
    expect(tree!.root.findByProps({ accessibilityLabel: 'Rủ bạn học cùng' })).toBeTruthy();

    expect(byId('friend-share-invite')[0]!.type).toBe('PrimaryButton');
    const enterBtn = byId('friend-enter-code')[0]!;
    expect(enterBtn.type).toBe('Pressable');
    expect(enterBtn.props.accessibilityState).toEqual({ expanded: false });
    expect(enterBtn.findByType('Text' as never).props.children).toBe('Có mã mời?');

    await act(async () => { enterBtn.props.onPress(); });
    expect(byId('friend-enter-code')[0]!.props.accessibilityState).toEqual({ expanded: true });
    expect(byId('friend-code-input')).toHaveLength(1);
    await act(async () => { byId('friend-code-input')[0]!.props.onChangeText('WXYZ-2345'); });
    await act(async () => { await byId('friend-accept-btn')[0]!.props.onPress(); });
    expect(onAccept).toHaveBeenCalledWith('WXYZ-2345');
    expect(byId('friend-code-input')).toHaveLength(0);
  });

  it('đã có bạn (lead=false): thẻ có hai nút viền cạnh nhau và hàng mã gọn giữ testID friend-invite-code', async () => {
    const onRenew = jest.fn();
    await mount(
      <InviteCard
        invite={sampleInvite}
        lead={false}
        busy={null}
        onShare={jest.fn()}
        onRenew={onRenew}
        onAccept={jest.fn(async () => false)}
      />,
    );

    expect(tree!.root.findAllByType('SettingPaper' as never)).toHaveLength(1);
    expect(allText()).not.toContain('Rủ bạn học cùng');
    expect(allText()).not.toContain('Link dùng được một lần');
    expect(tree!.root.findByProps({ accessibilityLabel: 'Rủ bạn học cùng' })).toBeTruthy();

    expect(byId('friend-share-invite')[0]!.type).toBe('QuietButton');
    expect(byId('friend-enter-code')[0]!.type).toBe('QuietButton');
    expect(byId('friend-invite-code')[0]!.props.children).toBe('ABCD-2345');
    expect(allText()).toContain('Mã');
    expect(allText()).toContain('Hết hạn:');

    const renewBtn = tree!.root.findAll(
      n => (n.type as unknown) === 'Pressable' && n.findAllByType('Text' as never).some(t => t.props.children === 'Tạo mã mới'),
    )[0]!;
    await act(async () => { renewBtn.props.onPress(); });
    expect(onRenew).toHaveBeenCalledTimes(1);
  });

  it('chuỗi tiếng Anh (en) khớp đầy đủ', async () => {
    mockUiLanguage = 'en';
    await mount(
      <InviteCard
        invite={sampleInvite}
        lead
        busy={null}
        onShare={jest.fn()}
        onRenew={jest.fn()}
        onAccept={jest.fn(async () => false)}
      />,
    );

    expect(tree!.root.findByProps({ accessibilityLabel: 'Invite a study buddy' })).toBeTruthy();
    expect(allText()).not.toContain('Invite a study buddy');
    expect(allText()).not.toContain('The link works once');
    expect(allText()).toContain('Code');
    expect(allText()).toContain('Create a new code');
    expect(allText()).toContain('Expires:');
    expect(allText()).toContain('Have an invite code?');
  });
});
