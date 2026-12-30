// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

// Giữ chunk lộ trình ở trạng thái chờ để kiểm lần vẽ khung xương.
const ctl = vi.hoisted(() => ({ pathPending: false }));
vi.mock('./PathHomeRoute', () => ({
  default: () => {
    if (ctl.pathPending) throw new Promise(() => undefined);
    return <><p>lộ trình</p><a href="/tien-do">Tiến độ</a></>;
  }
}));

import { Home } from './Home';

beforeEach(() => {
  ctl.pathPending = false;
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

const show = () =>
  render(
    <MemoryRouter>
      <Home />
    </MemoryRouter>
  );

describe('Trang Học: tiêu đề (P1-1)', () => {
  it('h1 “Chào bạn!” có ngay (chữ thường trực, không đợi chunk lộ trình) và không có nút đổi ngôn ngữ', () => {
    ctl.pathPending = true;
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chào bạn!');
    expect(screen.getByText('HÀNH TRÌNH CỦA BẠN')).toBeTruthy();
    const guide = screen.getByRole('link', { name: 'Hướng dẫn sử dụng' });
    expect(guide.getAttribute('href')).toBe('/huong-dan');
    expect(guide.getAttribute('data-tour')).toBe('home-guide');
    expect(screen.queryByRole('button', { name: /English|Switch the app/ })).toBeNull();
  });

  it('en có đủ chữ', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hi there!');
    expect(screen.getByRole('link', { name: 'User guide' }).getAttribute('href')).toBe('/huong-dan');
  });
});

describe('Trang Học: không xô bố cục khi chunk lười về lệch nhau (CLS 0,221 trên Lighthouse CI)', () => {
  it('khung xương chờ cùng lộ trình và lối Tiến độ', () => {
    ctl.pathPending = true;
    show();
    expect(screen.getByRole('status', { name: 'Đang tải lộ trình…' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Tiến độ' })).toBeNull();
  });

  it('lộ trình về cùng lối Tiến độ', async () => {
    show();
    expect((await screen.findByRole('link', { name: 'Tiến độ' })).getAttribute('href')).toBe('/tien-do');
    expect(screen.getByText('lộ trình')).toBeTruthy();
  });

  it('main.tsx chờ loaderOf("/") xong => ngay lần vẽ ĐẦU đã có lộ trình, không qua khung xương', async () => {
    vi.resetModules();
    const { loaderOf } = await import('../../routes');
    const { Home: FreshHome } = await import('./Home');
    await loaderOf('/')!();
    render(<MemoryRouter><FreshHome /></MemoryRouter>);
    expect(screen.getByText('lộ trình')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tiến độ' })).toBeTruthy();
  });

  it('chunk lộ trình đã tải => mở lại vẽ thẳng, không qua khung xương', async () => {
    const first = show();
    expect(await screen.findByText('lộ trình')).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Tiến độ' })).toBeTruthy();
    first.unmount();
    show();
    expect(screen.getByText('lộ trình')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Tiến độ' })).toBeTruthy();
    expect(screen.queryByRole('status', { name: 'Đang tải lộ trình…' })).toBeNull();
  });
});

describe('Nhãn trình độ trên màn Học', () => {
  it.each([
    ['vi', 1, 'HÀNH TRÌNH CỦA BẠN · TRÌNH ĐỘ A1'],
    ['vi', 3, 'HÀNH TRÌNH CỦA BẠN · TRÌNH ĐỘ B1'],
    ['en', 6, 'YOUR JOURNEY · LEVEL C2']
  ] as const)('hiện đúng nhãn cho %s bậc %i', (uiLanguage, level, label) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    learnerStore.getState().completeOnboarding({ level, goal: 'daily', nativeLang: 'en', dialect: 'north' });
    const { container } = show();
    expect(screen.getByText(label).className).toBe('eyebrow');
    expect(container.querySelector('.cu-lead')).toBeNull();
  });
});
