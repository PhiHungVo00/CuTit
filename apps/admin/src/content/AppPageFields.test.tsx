import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { I18nProvider, makeT } from '../i18n';
import type { ContentApi } from './api';
import { ItemFields } from './ItemFields';
import { appPageLabels } from './labels';

it('soạn hai ngôn ngữ cho trang bị khóa bằng biểu mẫu app_page có sẵn', () => {
  expect(makeT('vi')(appPageLabels['page-account-locked'])).toBe('Tài khoản bị khóa');
  expect(makeT('en')(appPageLabels['page-account-locked'])).toBe('Locked account');
  const set = vi.fn();
  render(<I18nProvider initial="vi">
    <ItemFields api={{} as ContentApi} kind="app_page" doc={{ id: 'page-account-locked', vi: {}, en: {} }}
      set={set} errors={{}} pending={vi.fn()} />
  </I18nProvider>);
  fireEvent.change(screen.getByLabelText(/Tài khoản đang bị khóa/), { target: { value: 'Tạm khóa' } });
  fireEvent.change(screen.getByLabelText(/Your account is locked/), { target: { value: 'Temporarily locked' } });
  expect(set.mock.calls).toEqual([
    ['vi', { lockedTitle: 'Tạm khóa' }],
    ['en', { lockedTitle: 'Temporarily locked' }],
  ]);
});

it('chỉ mở các ô chữ giới thiệu khi soạn trang xóa tài khoản', () => {
  expect(makeT('vi')(appPageLabels['page-delete-account'])).toBe('Hướng dẫn xóa tài khoản');
  expect(makeT('en')(appPageLabels['page-delete-account'])).toBe('Account deletion instructions');
  render(<I18nProvider initial="en">
    <ItemFields api={{} as ContentApi} kind="app_page" doc={{ id: 'page-delete-account', vi: {}, en: {} }}
      set={vi.fn()} errors={{}} pending={vi.fn()} />
  </I18nProvider>);
  expect(screen.getByRole('group', { name: /page text/i })).toBeTruthy();
  expect(screen.getAllByRole('textbox')).toHaveLength(6);
  expect(screen.getByText(/deletion steps, retention periods and contact details/)).toBeTruthy();
});

it('thêm ô sửa từng mục hướng dẫn bằng hai ngôn ngữ cho bản phát hành cũ', () => {
  const set = vi.fn();
  render(<I18nProvider initial="vi">
    <ItemFields api={{} as ContentApi} kind="app_page"
      doc={{ id: 'page-guide', vi: { title: 'Hướng dẫn cũ' }, en: { title: 'Old guide' } }}
      set={set} errors={{}} pending={vi.fn()} />
  </I18nProvider>);
  expect(screen.getByText(/viết tên mục ở dòng đầu/)).toBeTruthy();
  expect(screen.getByLabelText(/Xem thông báo trong app/)).toBeTruthy();
  expect(screen.getByLabelText(/See in-app notifications/)).toBeTruthy();
  expect(screen.getByLabelText(/Thi đua cùng bạn/)).toBeTruthy();
  expect(screen.getByLabelText(/Compete with friends(?! and)/)).toBeTruthy();
  const viValue = 'Gọi video\nMở camera khi đã sẵn sàng.';
  const enValue = 'Video calling\nTurn on your camera when ready.';
  fireEvent.change(screen.getByLabelText(/Gọi video với Cu Tít/), { target: { value: viValue } });
  fireEvent.change(screen.getByLabelText(/Video call with Cu Tít/), { target: { value: enValue } });
  expect(set.mock.calls).toEqual([
    ['vi', { title: 'Hướng dẫn cũ', topicVideo: viValue }],
    ['en', { title: 'Old guide', topicVideo: enValue }],
  ]);
});

it('dán chữ quá 4.000 ký tự không bị cắt ngầm: nhận đủ để báo lỗi', () => {
  const set = vi.fn();
  render(<I18nProvider initial="vi">
    <ItemFields api={{} as ContentApi} kind="app_page" doc={{ id: 'page-account-locked', vi: {}, en: {} }}
      set={set} errors={{}} pending={vi.fn()} />
  </I18nProvider>);
  const field = screen.getByLabelText(/Tài khoản đang bị khóa/);
  expect(field.hasAttribute('maxlength')).toBe(false);
  fireEvent.change(field, { target: { value: 'a'.repeat(4001) } });
  expect(set.mock.calls[0]).toEqual(['vi', { lockedTitle: 'a'.repeat(4001) }]);
});
