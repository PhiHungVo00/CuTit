import React from 'react';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

let mockLanguage: 'vi' | 'en' = 'vi';
jest.mock('../src/more/deviceSettings', () => ({
  useDeviceSettings: () => ({ uiLanguage: mockLanguage }),
  getDeviceSettings: () => ({ uiLanguage: mockLanguage }),
}));
jest.mock('react-native', () => {
  const { createElement } = require('react');
  return {
    Platform: { OS: 'android' },
    Image: 'Image',
    Pressable: ({ children, ...props }: { children?: React.ReactNode | ((state: { pressed: boolean }) => React.ReactNode) }) =>
      createElement('Pressable', props, typeof children === 'function' ? children({ pressed: false }) : children),
    ScrollView: 'ScrollView',
    StyleSheet: { create: <T,>(styles: T): T => styles, absoluteFill: {} },
    Text: 'Text',
    TextInput: 'TextInput',
    View: 'View',
  };
});
jest.mock('react-native-svg', () => ({ __esModule: true, default: 'Svg', Circle: 'Circle', Path: 'Path' }));
jest.mock('../src/ui/CuIcon', () => ({ CuIcon: 'CuIcon' }));
jest.mock('../src/auth/session', () => ({ session: { info: jest.fn() } }));
jest.mock('../src/friends/SocialRoutes', () => ({ useSocialChatAvailable: () => undefined }));
jest.mock('../src/lesson/DailyQuestReview', () => ({ DAILY_QUEST_PREVIEW: false }));
jest.mock('@vietlearning/api-client', () => ({ gatewayBaseUrl: () => '' }));

import { PrivacyPage, TermsPage } from '../src/more/HelpPages';

function textOf(renderer: ReactTestRenderer): string[] {
  return renderer.root.findAllByType('Text' as never).map(el =>
    el.children.map(c => typeof c === 'string' ? c : '').join(''));
}

it.each(['vi', 'en'] as const)('giữ quyền tải dữ liệu và liên kết pháp lý trên RN (%s)', language => {
  mockLanguage = language;
  const open = jest.fn();
  let terms!: ReactTestRenderer;
  let privacy!: ReactTestRenderer;
  try {
    act(() => {
      terms = create(<TermsPage onBack={jest.fn()} open={open} />);
      privacy = create(<PrivacyPage onBack={jest.fn()} open={open} />);
    });
    const termsTexts = textOf(terms);
    const privacyTexts = textOf(privacy);
    expect(termsTexts).toContain(language === 'vi'
      ? 'Tải dữ liệu: Cài đặt › Quyền riêng tư.'
      : 'Download your data: Settings › Privacy.');
    expect(termsTexts).toContain(language === 'vi'
      ? 'Xóa tài khoản: Cài đặt › Tài khoản. Tài khoản đã đăng ký chọn được xóa ngay hoặc chờ 30 ngày.'
      : 'Delete your account: Settings › Account. Registered accounts can delete now or after 30 days.');
    expect(privacyTexts).toContain(language === 'vi'
      ? 'Xem và sửa: tiến độ, thẻ ôn ở màn Tiến độ; tùy chỉnh, tên hiển thị ở Tùy chỉnh và Bạn học. Tải bản sao dữ liệu ở Cài đặt → Quyền riêng tư → “Tải dữ liệu của tôi”; không tải được thì liên hệ theo mục dưới.'
      : 'Access and correct: progress and review cards on the Progress screen; settings and display name in Settings and Study buddies. To download a copy of your data, go to Settings → Privacy → “Download my data”; if you cannot, use the contact below.');
    expect(termsTexts).not.toContain(language === 'vi'
      ? 'Tải dữ liệu: Cài đặt › Quyền riêng tư, trên bản web.'
      : 'Download your data: Settings › Privacy, on the web version.');
    const privacyLinkText = language === 'vi' ? 'Chính sách quyền riêng tư' : 'Privacy policy';
    const link = terms.root.findAllByType('Pressable' as never).find(element =>
      element.findAllByType('Text' as never).some(child => child.children.includes(privacyLinkText)));
    expect(link).toBeDefined();
    act(() => link!.props.onPress());
    expect(open).toHaveBeenCalledWith('/quyen-rieng-tu');
  } finally {
    act(() => { terms?.unmount(); privacy?.unmount(); });
  }
});
