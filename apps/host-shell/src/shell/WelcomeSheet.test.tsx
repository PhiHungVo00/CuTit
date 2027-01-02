// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';

vi.mock('../screens/hoc/PathHomeRoute', () => ({ default: () => <p>lộ trình</p> }));

import { Home } from '../screens/hoc/Home';
import { TOUR_KEY, WELCOME_KEY } from './welcomeFlag';

const rect = { x: 20, y: 40, left: 20, top: 40, right: 120, bottom: 84, width: 100, height: 44 };
const emptyRect = { x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
const restorers: Array<() => void> = [];

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  for (const [name, value] of [['clientWidth', 360], ['clientHeight', 640]] as const) {
    const prev = Object.getOwnPropertyDescriptor(document.documentElement, name);
    Object.defineProperty(document.documentElement, name, { configurable: true, value });
    restorers.push(() => {
      if (prev) Object.defineProperty(document.documentElement, name, prev);
      else Reflect.deleteProperty(document.documentElement, name);
    });
  }
  const clientRects = vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.closest('dialog:not([open])') ? [] : [rect]) as unknown as DOMRectList;
  });
  const boundingRect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return (this.closest('dialog:not([open])') ? emptyRect : rect) as DOMRect;
  });
  restorers.push(() => clientRects.mockRestore(), () => boundingRect.mockRestore());
  // jsdom chưa có showModal/close của <dialog>
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  };
});
afterAll(() => restorers.splice(0).reverse().forEach((restore) => restore()));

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
      <nav aria-label="tab giả lập">
        <button type="button" data-tour="tab-hoc">Học</button>
        <button type="button" data-tour="tab-luyen-tap">Luyện tập</button>
      </nav>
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
    try {
      show();
      expect(await screen.findByRole('dialog', { name: 'Chào bạn mới!' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Đăng nhập' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Tạo tài khoản' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Học thử, chưa cần tài khoản' })).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Xem hướng dẫn' })).toBeTruthy();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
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

  it('máy đã có tiến độ học (chưa xếp lớp): không hiện màn chào, ghi cờ và cho xem hướng dẫn một lần', async () => {
    progressStore.setState({ lessonsDone: 1 });
    show();
    await waitFor(() => expect(localStorage.getItem(WELCOME_KEY)).toBe('1'));
    expect(screen.queryByRole('dialog', { name: 'Chào bạn mới!' })).toBeNull();
    expect(await screen.findByRole('button', { name: 'Bỏ qua' })).toBeTruthy();
  });

  it('tiếng Anh có đủ chữ', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(await screen.findByRole('dialog', { name: 'Welcome!' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try it first, no account yet' })).toBeTruthy();
  });
});
