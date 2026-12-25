// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import NoticeBanner from './NoticeBanner';

afterEach(cleanup);
const at = (path: string) => render(<MemoryRouter initialEntries={[path]}><NoticeBanner notice="accountLocked" /></MemoryRouter>);

describe('báo tài khoản bị khóa', () => {
  it('ở màn khác thì hiện báo kèm nút Xem', () => {
    at('/');
    expect(screen.getByRole('alert')).toBeTruthy();
  });

  it('đang ở chính màn bị khóa thì không báo lặp lại', () => {
    at('/tai-khoan-bi-khoa');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
