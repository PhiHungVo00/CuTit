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
const visibleText = () =>
  tree!.root
    .findAllByType('Text' as never)
    .filter(n => n.props.accessibilityRole !== 'header')
    .map(n => [n.props.children].flat().join(''))
    .join('\n');
const byId = (id: string) =>
  tree!.root.findAll(n => typeof n.type === 'string' && n.props.testID === id);
const expectHiddenHeading = (title: string) => {
  const heading = tree!.root.findByProps({ accessibilityRole: 'header' });
  expect(heading.props.children).toBe(title);
  expect(heading.props.style).toMatchObject({
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
  });
};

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
    expect(visibleText()).not.toContain('Rủ bạn học cùng');
    expect(visibleText()).not.toContain('Link dùng được một lần');
    expectHiddenHeading('Rủ bạn học cùng');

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
    expect(visibleText()).not.toContain('Rủ bạn học cùng');
    expect(visibleText()).not.toContain('Link dùng được một lần');
    expectHiddenHeading('Rủ bạn học cùng');

    expect(byId('friend-share-invite')[0]!.type).toBe('QuietButton');
    expect(byId('friend-enter-code')[0]!.type).toBe('QuietButton');
    expect(byId('friend-invite-code')[0]!.props.children).toBe('ABCD-2345');
    expect(visibleText()).toContain('Mã');
    expect(visibleText()).toContain('Hết hạn:');
    expect(visibleText()).toContain('Dùng một lần');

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

    expectHiddenHeading('Invite a study buddy');
    expect(visibleText()).not.toContain('Invite a study buddy');
    expect(visibleText()).not.toContain('The link works once');
    expect(visibleText()).toContain('Code');
    expect(visibleText()).toContain('Create a new code');
    expect(visibleText()).toContain('Expires:');
    expect(visibleText()).toContain('Single use');
    expect(visibleText()).toContain('Have an invite code?');
  });
});
