// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { BUNDLED } from '@vietlearning/content';
import { APP_PAGE_MESSAGES, appPageBaseHash } from '@vietlearning/content/pages';
import { learnerStore } from '@vietlearning/state';
import { afterEach, expect, it } from 'vitest';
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

it('trang không phải pháp lý (page-guide) vẫn áp bản phát hành khi không có baseHash', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const { result } = renderHook(() => useAppPageText('page-guide'));
  act(() => applyNow({
    ...BUNDLED,
    appPages: [{ id: 'page-guide', vi: { title: 'Hướng dẫn mới' }, en: { title: 'New guide' }, reviewed: true }],
  }, builds));
  expect(result.current('title')).toBe('Hướng dẫn mới');
});
