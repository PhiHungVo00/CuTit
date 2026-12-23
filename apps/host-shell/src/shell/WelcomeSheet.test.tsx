// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';

vi.mock('../screens/hoc/PathHomeRoute', () => ({ default: () => <p>lộ trình</p> }));

import { Home } from '../screens/hoc/Home';
import { TOUR_KEY, WELCOME_KEY } from './welcomeFlag';

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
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

const show = (notice = false) =>
  render(
    <MemoryRouter initialEntries={['/']}>
      <Routes>
        <Route path="/" element={<Home bubbleReady painted />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
      {notice && <dialog open role="alertdialog" aria-label="Cần cập nhật" />}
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

  it('Học thử: tự mở hướng dẫn, bỏ qua và lần sau không hiện', async () => {
    show();
    fireEvent.click(await screen.findByRole('button', { name: 'Học thử, chưa cần tài khoản' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ qua' }));
    expect(localStorage.getItem(WELCOME_KEY)).toBe('1');
    expect(localStorage.getItem(TOUR_KEY)).toBe('1');
    expect(screen.getByTestId('where').textContent).toBe('/');
    cleanup();
    show();
    expect(await screen.findByRole('button', { name: 'Đã hiểu' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Chào bạn mới!' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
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

  it('đã xếp lớp và chỉ có cờ màn chào: vẫn tự mở hướng dẫn', async () => {
    localStorage.setItem(WELCOME_KEY, '1');
    learnerStore.setState((s) => ({ profile: { ...s.profile, onboarded: true } }));
    show();
    expect(await screen.findByRole('button', { name: 'Bỏ qua' })).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Chào bạn mới!' })).toBeNull();
  });

  it('chờ hộp cập nhật đóng mới mở hướng dẫn', async () => {
    localStorage.setItem(WELCOME_KEY, '1');
    const { container } = show(true);
    const update = screen.getByRole('alertdialog', { name: 'Cần cập nhật' });
    await waitFor(() => expect(container.querySelector('dialog.learner-spotlight')).toBeTruthy());
    expect(localStorage.getItem(TOUR_KEY)).toBeNull();
    expect(screen.queryByRole('dialog', { name: 'Học' })).toBeNull();
    update.removeAttribute('open');
    expect(await screen.findByRole('dialog', { name: 'Học' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp' }));
    const call = document.createElement('section');
    call.setAttribute('role', 'alertdialog');
    container.appendChild(call);
    await waitFor(() => expect(container.querySelector('dialog.learner-spotlight[open]')).toBeNull());
    call.remove();
    expect(await screen.findByRole('dialog', { name: 'Luyện tập' })).toBeTruthy();
  });

  it('máy đã có tiến độ học (chưa xếp lớp): không hiện và ghi cờ luôn', async () => {
    progressStore.setState({ lessonsDone: 1 });
    show();
    await waitFor(() => expect(localStorage.getItem(WELCOME_KEY)).toBe('1'));
    expect(screen.queryByRole('dialog', { name: 'Chào bạn mới!' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Bỏ qua' })).toBeNull();
  });

  it('tiếng Anh có đủ chữ', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(await screen.findByRole('dialog', { name: 'Welcome!' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try it first, no account yet' })).toBeTruthy();
  });
});
