// @vitest-environment jsdom
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

// `pathPending`: chunk lộ trình chưa về (treo Suspense mãi) — để kiểm chunk Trạm về trước thì không hiện lẻ
const ctl = vi.hoisted(() => ({ pathPending: false }));
vi.mock('./PathHomeRoute', () => ({
  default: ({ checkpoint }: { checkpoint?: ReactNode }) => {
    if (ctl.pathPending) throw new Promise(() => undefined);
    return <><p>lộ trình</p>{checkpoint}</>;
  }
}));
vi.mock('./HomeCheckpoint', () => ({ default: () => <a href="/tien-do">Xem tiến độ</a> }));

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
    expect(screen.queryByRole('button', { name: /English|Switch the app/ })).toBeNull();
  });

  it('en có đủ chữ', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hi there!');
  });
});

describe('Trang Học: không xô bố cục khi chunk lười về lệch nhau (CLS 0,221 trên Lighthouse CI)', () => {
  it('chunk Trạm về trước chunk lộ trình => Trạm KHÔNG hiện dưới khung xương (sau đó lộ trình đẩy nó xuống)', async () => {
    ctl.pathPending = true;
    show();
    expect(screen.getByRole('status', { name: 'Đang tải lộ trình…' })).toBeTruthy();
    // Cho chunk Trạm (lazy, đã giải quyết ngay) đủ thời gian để hiện nếu nó nằm ngoài khối Suspense của lộ trình
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('link', { name: 'Xem tiến độ' })).toBeNull();
  });

  it('lộ trình về => Trạm hiện bên dưới lộ trình', async () => {
    show();
    expect(await screen.findByRole('link', { name: 'Xem tiến độ' })).toBeTruthy();
    const path = screen.getByText('lộ trình');
    const checkpoint = screen.getByRole('link', { name: 'Xem tiến độ' });
    expect(path.compareDocumentPosition(checkpoint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('main.tsx chờ loaderOf("/") xong => ngay lần vẽ ĐẦU đã có lộ trình, không qua khung xương', async () => {
    vi.resetModules();
    const { loaderOf } = await import('../../routes');
    const { Home: FreshHome } = await import('./Home');
    await loaderOf('/')!();
    render(<MemoryRouter><FreshHome /></MemoryRouter>);
    expect(screen.getByText('lộ trình')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Xem tiến độ' })).toBeTruthy();
  });

  it('chunk lộ trình đã tải => mở lại vẽ thẳng, không qua khung xương', async () => {
    const first = show();
    expect(await screen.findByText('lộ trình')).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Xem tiến độ' })).toBeTruthy();
    first.unmount();
    show();
    expect(screen.getByText('lộ trình')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Xem tiến độ' })).toBeTruthy();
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
