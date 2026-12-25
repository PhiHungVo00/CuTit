// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import NoticeBanner from './NoticeBanner';

beforeAll(() => {
  // jsdom chưa có showModal/close
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
});
afterEach(cleanup);

const Path = () => <output>{useLocation().pathname}</output>;
const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><NoticeBanner notice="accountLocked" /><Path /></MemoryRouter>);

// jsdom để ngôn ngữ mặc định là tiếng Anh
describe('báo tài khoản bị khóa', () => {
  it('nhảy hộp thoại giữa màn như hộp cập nhật, bấm View thì mở màn bị khóa', () => {
    at('/');
    expect(screen.getByRole('dialog', { name: 'Your account is locked' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'View' }));
    expect(screen.getByRole('status').textContent).toBe('/tai-khoan-bi-khoa');
  });

  it('hộp khóa dùng hình Cu Tít buồn', () => {
    at('/');
    expect(screen.getByRole('dialog').querySelector('img')?.getAttribute('src')).toContain('cutit-buon');
  });

  it('đang ở chính màn bị khóa thì không báo lặp lại', () => {
    at('/tai-khoan-bi-khoa');
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
