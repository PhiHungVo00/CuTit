// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';

// `pathPending`: chunk lộ trình chưa về (treo Suspense mãi) — để kiểm chunk tra cứu về trước thì không hiện lẻ
const ctl = vi.hoisted(() => ({ pathPending: false }));
vi.mock('./PathHomeRoute', () => ({
  default: () => {
    if (ctl.pathPending) throw new Promise(() => undefined);
    return <p>lộ trình</p>;
  }
}));
vi.mock('./HomeLookup', () => ({ default: () => <h2>Tra cứu</h2> }));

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
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Chào bạn!');
    expect(screen.queryByRole('button', { name: /English|Switch the app/ })).toBeNull();
  });

  it('en có đủ chữ', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hi there!');
  });
});

describe('Trang Học: không xô bố cục khi chunk lười về lệch nhau (CLS 0,221 trên Lighthouse CI)', () => {
  it('chunk tra cứu về trước chunk lộ trình => tra cứu KHÔNG hiện dưới khung xương (sau đó lộ trình đẩy nó xuống)', async () => {
    ctl.pathPending = true;
    show();
    expect(screen.getByRole('status', { name: 'Đang tải lộ trình…' })).toBeTruthy();
    // Cho chunk tra cứu (lazy, đã giải quyết ngay) đủ thời gian để hiện nếu nó nằm ngoài khối Suspense của lộ trình
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('heading', { name: 'Tra cứu' })).toBeNull();
  });

  it('lộ trình về => tra cứu hiện bên dưới lộ trình', async () => {
    show();
    expect(await screen.findByRole('heading', { name: 'Tra cứu' })).toBeTruthy();
    const path = screen.getByText('lộ trình');
    const lookup = screen.getByRole('heading', { name: 'Tra cứu' });
    expect(path.compareDocumentPosition(lookup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('Hướng dẫn trang Học', () => {
  it.each([
    ['vi', 1, 'Trình độ A1', 'Mỗi ngày một chặng ngắn'],
    ['vi', 3, 'Trình độ B1', 'Mỗi ngày một chặng ngắn'],
    ['en', 6, 'Level C2', 'One short stop a day']
  ] as const)('chỉ mở lần đầu, đúng bậc %s %i và không gập khi đang đọc', async (uiLanguage, level, label, guide) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    learnerStore.getState().completeOnboarding({ level, goal: 'daily', nativeLang: 'en', dialect: 'north' });
    const first = show();
    await screen.findByText('lộ trình');
    expect(screen.getByText(new RegExp(guide)).textContent).toContain(label + ' · ');
    first.unmount();
    const next = show();
    const summary = screen.getByText(label);
    expect(summary.closest('details')?.open).toBe(false);
    summary.click();
    expect(summary.closest('details')?.open).toBe(true);
    expect(summary.parentElement?.textContent).toContain(guide);
    next.unmount();
    learnerStore.getState().reset();
    learnerStore.getState().completeOnboarding({ level, goal: 'daily', nativeLang: 'en', dialect: 'north' });
    learnerStore.getState().setPreferences({ uiLanguage });
    show();
    expect(screen.getByText(new RegExp(guide)).textContent).toContain(label + ' · ');
  });
});
