// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { APP_PAGE_MESSAGES, BUNDLED } from '@vietlearning/content';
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

it('cập nhật bản dịch đã phát hành và giữ chữ pháp lý đóng gói cho các mục còn thiếu', () => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  const { result } = renderHook(() => useAppPageText('page-privacy'));
  const original = APP_PAGE_MESSAGES['page-privacy'];
  expect(result.current('title')).toBe(original.vi.title);

  act(() => applyNow({
    ...BUNDLED,
    appPages: [{ id: 'page-privacy', vi: { title: 'Tiêu đề mới' }, en: { title: 'New title' }, reviewed: true }],
  }, builds));
  expect(result.current('title')).toBe('Tiêu đề mới');
  expect(result.current('delete1')).toBe(original.vi.delete1);
  act(() => learnerStore.getState().setPreferences({ uiLanguage: 'en' }));
  expect(result.current('title')).toBe('New title');
  expect(result.current('delete1')).toBe(original.en.delete1);

  act(() => applyNow(BUNDLED, builds));
  expect(result.current('title')).toBe(original.en.title);
});
