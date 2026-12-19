// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { learnerStore } from '@vietlearning/state';
import LearnerGuideRoute from './LearnerGuideRoute';

const social = vi.hoisted(() => ({ enabled: false }));
vi.mock('../../social/flag', () => ({ get SOCIAL_ENTRY_ENABLED() { return social.enabled; } }));

const show = (state?: { fromWelcome?: boolean; fromHelp?: boolean }) => render(
  <MemoryRouter initialEntries={[{ pathname: '/huong-dan', state }]}>
    <LearnerGuideRoute />
  </MemoryRouter>
);

beforeEach(() => {
  social.enabled = false;
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  learnerStore.getState().reset();
});

describe('Hướng dẫn cho người học', () => {
  it('chỉ dẫn đúng các trang đã có và quay về Học từ màn chào, không gọi API', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    show({ fromWelcome: true });
    expect(screen.getByRole('heading', { name: 'Hướng dẫn sử dụng' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Mở lộ trình' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Thử hướng dẫn trên màn hình' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Luyện phát âm' }).getAttribute('href')).toBe('/phat-am');
    expect(screen.getByRole('link', { name: 'Mở Hồ sơ' }).getAttribute('href')).toBe('/ho-so');
    expect(screen.getByRole('link', { name: 'Mở Bạn bè' }).getAttribute('href')).toBe('/ban-be');
    expect(screen.queryByText(/Bạn bè › Tin nhắn/)).toBeNull();
    expect(screen.queryByRole('link', { name: /tin nhắn|quản trị|xếp hạng/i })).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('khi bản có Tin nhắn, chỉ hướng dẫn có điều kiện, không mở cổng hay quyền', () => {
    social.enabled = true;
    show();
    const region = screen.getByRole('region', { name: 'Bạn bè' });
    expect(within(region).getByText(/Bạn bè › Tin nhắn/)).toBeTruthy();
    expect(within(region).getAllByRole('link').map(x => x.getAttribute('href'))).toEqual(['/ban-be']);
    expect(screen.getByRole('link', { name: 'Về Cài đặt' }).getAttribute('href')).toBe('/cai-dat');
  });

  it('tiếng Anh vẫn có cả năm mục với nhãn và đích rõ ràng', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getAllByRole('heading', { level: 2 }).map(x => x.textContent)).toEqual([
      'Learn', 'Practice', 'Cu Tít', 'Friends', 'Profile and settings'
    ]);
    expect(screen.getByRole('link', { name: 'Open Settings' }).getAttribute('href')).toBe('/cai-dat');
  });
});
