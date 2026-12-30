// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import LearnerSpotlight, { tourTargets, type Tour } from './LearnerSpotlight';
import { pageTourId } from './pageTourId';
import { tourKey } from './welcomeFlag';

const rect = { x: 20, y: 40, left: 20, top: 40, right: 120, bottom: 84, width: 100, height: 44 };
const tour: Tour = {
  id: 'test',
  steps: [
    { target: 'missing', title: 'Thiếu', copy: 'Không có đích' },
    { target: 'hidden', title: 'Ẩn', copy: 'Không hiện' },
    { target: 'first', title: 'Một', copy: 'Nội dung thứ nhất' },
    { target: 'second', title: 'Hai', copy: 'Nội dung thứ hai' }
  ]
};
const descriptors: Array<() => void> = [];
function setProperty(element: object, name: string, value: unknown) {
  const previous = Object.getOwnPropertyDescriptor(element, name);
  Object.defineProperty(element, name, { configurable: true, value });
  descriptors.push(() => {
    if (previous) Object.defineProperty(element, name, previous);
    else Reflect.deleteProperty(element, name);
  });
}

function show(children?: ReactNode) {
  const onClose = vi.fn();
  const view = render(
    <MemoryRouter>
      {children}
      <LearnerSpotlight tour={tour} onClose={onClose} />
    </MemoryRouter>
  );
  return { ...view, onClose, modal: view.container.querySelector('.learner-spotlight')! };
}

beforeEach(() => {
  localStorage.removeItem(tourKey(tour.id));
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  setProperty(document.documentElement, 'clientWidth', 360);
  setProperty(document.documentElement, 'clientHeight', 640);
  setProperty(HTMLDialogElement.prototype, 'showModal', function (this: HTMLDialogElement) { this.open = true; });
  setProperty(HTMLDialogElement.prototype, 'close', function (this: HTMLDialogElement) { this.open = false; });
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([rect] as unknown as DOMRectList);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(rect as DOMRect);
});

afterEach(() => {
  cleanup();
  descriptors.splice(0).reverse().forEach((restore) => restore());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem(tourKey(tour.id));
  learnerStore.getState().reset();
});

describe('Hướng dẫn tương tác', () => {
  it('không mở hoặc ghi cờ khi đích vắng hoặc ẩn', () => {
    const { modal } = show(<div hidden><button data-tour="hidden">Ẩn</button></div>);
    expect(tourTargets(tour.steps)).toEqual([]);
    expect(modal.hasAttribute('open')).toBe(false);
    expect(modal.querySelector('.spotlight-hole')).toBeNull();
    expect(localStorage.getItem(tourKey(tour.id))).toBeNull();
    expect(tourKey('hoc')).toBe('becutit.learner-tour');
  });

  it('bỏ qua đích ẩn, đếm đúng số bước, quay lại và đóng bằng Back', () => {
    const { modal, onClose } = show(<>
      <div style={{ display: 'none' }}><button data-tour="hidden">Ẩn</button></div>
      <button data-tour="first">A</button>
      <button data-tour="second">B</button>
    </>);
    expect(modal.hasAttribute('open')).toBe(true);
    expect(modal.querySelector('.spotlight-hole')).toBeTruthy();
    expect(localStorage.getItem(tourKey(tour.id))).toBe('1');
    expect(screen.getByText('Bước 1 / 2')).toBeTruthy();
    fireEvent.click(modal);
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tiếp' }));
    expect(screen.getByText('Bước 2 / 2')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại' }));
    expect(screen.getByText('Bước 1 / 2')).toBeTruthy();
    const back = new Event('app:back', { cancelable: true });
    act(() => { window.dispatchEvent(back); });
    expect(back.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('đợi hộp thoại khác đóng trước khi rọi đích', async () => {
    const { modal, container } = show(<><dialog open /><button data-tour="first">A</button></>);
    expect(modal.hasAttribute('open')).toBe(false);
    expect(localStorage.getItem(tourKey(tour.id))).toBeNull();
    act(() => { container.querySelector('dialog[open]')!.removeAttribute('open'); });
    await waitFor(() => expect(modal.hasAttribute('open')).toBe(true));
  });

  it('đóng vùng tối khi đích cuối cùng biến mất giữa tour', async () => {
    const { modal, container } = show(<button data-tour="first">A</button>);
    expect(modal.hasAttribute('open')).toBe(true);
    act(() => { container.querySelector('[data-tour="first"]')!.setAttribute('hidden', ''); });
    await waitFor(() => expect(modal.hasAttribute('open')).toBe(false));
    expect(modal.querySelector('.spotlight-hole')).toBeNull();
  });

  it('chỉ kích hoạt trên các route được liệt kê', () => {
    expect(pageTourId('/luyen-tap-chung/')).toBe('luyen-tap-chung');
    expect(pageTourId('/bai-hoc/u0al1')).toBe('bai-hoc');
    for (const path of ['/goi-thoai', '/goi/1', '/tin-nhan/nhom/1', '/kiem-tra/u1', '/dang-nhap', '/bat-dau', '/dieu-khoan']) {
      expect(pageTourId(path)).toBeUndefined();
    }
  });
});
