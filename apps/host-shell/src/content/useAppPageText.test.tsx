// @vitest-environment jsdom
import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { BUNDLED } from '@vietlearning/content';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '@vietlearning/content/pages';
import { learnerStore } from '@vietlearning/state';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import PrivacyRoute from '../screens/ho-so/PrivacyRoute';
import TermsPage from '../screens/pages/TermsPage';
import { applyNow } from './apply';
import { useAppPageText } from './useAppPageText';

const builds = { lessons: {}, testOut: {} };

afterEach(() => {
  cleanup();
  applyNow(BUNDLED, builds);
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});

it('trang pháp lý chỉ áp bản phát hành khi dấu vết khớp chữ đóng gói', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const { result } = renderHook(() => useAppPageText('page-privacy'));
  const original = APP_PAGE_MESSAGES['page-privacy'];
  expect(result.current('title')).toBe(original.vi.title);

  // Thiếu baseHash hoặc lệch baseHash -> dùng chữ đóng gói
  act(() => applyNow({
    ...BUNDLED,
    appPages: [{ id: 'page-privacy', vi: { title: 'Tiêu đề cũ' }, en: { title: 'Old title' }, reviewed: true }],
  }, builds));
  expect(result.current('title')).toBe(original.vi.title);

  act(() => applyNow({
    ...BUNDLED,
    appPages: [{ id: 'page-privacy', vi: { title: 'Tiêu đề cũ' }, en: { title: 'Old title' }, baseHash: '0'.repeat(16), reviewed: true }],
  }, builds));
  expect(result.current('title')).toBe(original.vi.title);

  // Đúng baseHash -> áp bản phát hành và giữ chữ đóng gói cho mục còn thiếu
  act(() => applyNow({
    ...BUNDLED,
    appPages: [{
      id: 'page-privacy', vi: { title: 'Tiêu đề mới' }, en: { title: 'New title' },
      baseHash: appPageBaseHash(original), reviewed: true,
    }],
  }, builds));
  expect(result.current('title')).toBe('Tiêu đề mới');
  expect(result.current('delete1')).toBe(original.vi.delete1);
  act(() => learnerStore.getState().setPreferences({ uiLanguage: 'en' }));
  expect(result.current('title')).toBe('New title');
  expect(result.current('delete1')).toBe(original.en.delete1);

  act(() => applyNow(BUNDLED, builds));
  expect(result.current('title')).toBe(original.en.title);
});

it('hướng dẫn dùng chữ đã phát hành và dự phòng các mục còn thiếu trong gói cũ', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const { result } = renderHook(() => useAppPageText('page-guide'));
  act(() => applyNow({
    ...BUNDLED,
    appPages: [{ id: 'page-guide',
      vi: { title: 'Hướng dẫn mới', topicPath: 'Lộ trình của bạn\nMở bài đầu tiên.' },
      en: { title: 'New guide' }, reviewed: true }],
  }, builds));
  expect(result.current('title')).toBe('Hướng dẫn mới');
  expect(result.current('topicPath')).toBe('Lộ trình của bạn\nMở bài đầu tiên.');
  expect(result.current('topicVideo')).toBe(APP_PAGE_MESSAGES['page-guide'].vi.topicVideo);
  act(() => learnerStore.getState().setPreferences({ uiLanguage: 'en' }));
  expect(result.current('title')).toBe('New guide');
  expect(result.current('topicPath')).toBe(APP_PAGE_MESSAGES['page-guide'].en.topicPath);
});

it.each(['vi', 'en'] as const)('quyền tải dữ liệu đồng nhất (%s), chữ pháp lý cũ không tự được áp lại', (language) => {
  learnerStore.getState().setPreferences({ uiLanguage: language });
  const privacy = APP_PAGE_MESSAGES['page-privacy'];
  const terms = APP_PAGE_MESSAGES['page-terms'];
  const oldPrivacy = {
    vi: { ...privacy.vi, rights3: privacy.vi.rights3.replace('“Tải dữ liệu của tôi”;', '“Tải dữ liệu của tôi” (bản web);') },
    en: { ...privacy.en, rights3: privacy.en.rights3.replace('“Download my data”;', '“Download my data” (web version);') },
  };
  const oldTerms = {
    vi: { ...terms.vi, data1: 'Tải dữ liệu: Cài đặt › Quyền riêng tư, trên bản web.' },
    en: { ...terms.en, data1: 'Download your data: Settings › Privacy, on the web version.' },
  };
  render(<MemoryRouter><PrivacyRoute /><TermsPage /></MemoryRouter>);
  const newTerms = language === 'vi' ? 'Tải dữ liệu: Cài đặt › Quyền riêng tư.' : 'Download your data: Settings › Privacy.';
  const newPrivacy = language === 'vi'
    ? 'Xem và sửa: tiến độ, thẻ ôn ở màn Tiến độ; tùy chỉnh, tên hiển thị ở Tùy chỉnh và Bạn học. Tải bản sao dữ liệu ở Cài đặt → Quyền riêng tư → “Tải dữ liệu của tôi”; không tải được thì liên hệ theo mục dưới.'
    : 'Access and correct: progress and review cards on the Progress screen; settings and display name in Settings and Study buddies. To download a copy of your data, go to Settings → Privacy → “Download my data”; if you cannot, use the contact below.';
  const assertCurrentCopy = () => {
    expect(screen.getByText(newTerms)).toBeTruthy();
    expect(screen.getByText(newPrivacy)).toBeTruthy();
    expect(screen.queryByText(oldTerms[language].data1)).toBeNull();
    expect(screen.queryByText(oldPrivacy[language].rights3)).toBeNull();
    expect(screen.getByText(terms[language].data2)).toBeTruthy();
  };
  assertCurrentCopy();
  expect(appPageBaseHash(oldPrivacy)).toBe('c61e087556e757aa');
  expect(appPageBaseHash(oldTerms)).toBe('8ae77958f2d0fdb5');
  expect(appPageBaseHash(privacy)).not.toBe(appPageBaseHash(oldPrivacy));
  expect(appPageBaseHash(terms)).not.toBe(appPageBaseHash(oldTerms));

  // Bản đã duyệt trước khi sửa chữ có dấu vết cũ: vẫn dùng bản đóng gói mới.
  act(() => applyNow({
    ...BUNDLED,
    appPages: [
      { id: 'page-privacy', ...oldPrivacy, baseHash: appPageBaseHash(oldPrivacy), reviewed: true },
      { id: 'page-terms', ...oldTerms, baseHash: appPageBaseHash(oldTerms), reviewed: true },
    ],
  }, builds));
  assertCurrentCopy();
});
