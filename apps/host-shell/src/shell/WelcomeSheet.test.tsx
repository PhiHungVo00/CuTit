// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';

vi.mock('../screens/hoc/PathHomeRoute', () => ({ default: () => <p>lộ trình</p> }));
vi.mock('../screens/hoc/HomeCheckpoint', () => ({ default: () => <p>xem tiến độ</p> }));

import { Home } from '../screens/hoc/Home';
import { WELCOME_KEY } from './welcomeFlag';

beforeAll(() => {
  // jsdom chưa có showModal/close của <dialog>
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});

beforeEach(() => {
  localStorage.clear();
  learnerStore.getState().reset();
  progressStore.setState({ lessonsDone: 0, xpByDay: {} });
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

function Where() {
  const l = useLocation();
  return <output data-testid="where">{l.pathname + l.search}</output>;
}

const show = () =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
    </MemoryRouter>
  );

describe('Màn chào lần đầu (Đăng nhập / Tạo tài khoản / Học thử bằng khách)', () => {
  it('người mới: học thử, xem hướng dẫn hoặc tài khoản, không gọi mạng', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    show();
    expect(await screen.findByRole('dialog', { name: 'Chào bạn mới!' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Học thử, chưa cần tài khoản' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xem hướng dẫn' })).toBeTruthy();
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('Học thử: đóng, ghi cờ, ở lại trang Học và lần sau không hiện', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Học thử, chưa cần tài khoản' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    expect(screen.getByTestId('where').textContent).toBe('/');
    cleanup();
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Tạo tài khoản: sang /dang-nhap?tab=dang-ky; Đăng nhập: sang /dang-nhap', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo tài khoản' }));
    expect(screen.getByTestId('where').textContent).toBe('/dang-nhap?tab=dang-ky');
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    cleanup();
    localStorage.clear();
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Đăng nhập' }));
    expect(screen.getByTestId('where').textContent).toBe('/dang-nhap');
  });

  it('người dùng cũ: đã xếp lớp thì không hiện', async () => {
    learnerStore.setState((s) => ({ profile: { ...s.profile, onboarded: true } }));
    show();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('máy đã có tiến độ học (chưa xếp lớp): không hiện và ghi cờ luôn', async () => {
    progressStore.setState({ lessonsDone: 1 });
    show();
    await waitFor(() => expect(localStorage.getItem(WELCOME_KEY)).toBe('1'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tiếng Anh có đủ chữ', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(await screen.findByRole('dialog', { name: 'Welcome!' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try it first, no account yet' })).toBeTruthy();
  });
});
