// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { deviceSettingsStore, learnerStore, setDeviceSettings } from '@vietlearning/state';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CuTitBubble from './CuTitBubble';

const show = (allowIntro = false) => render(<MemoryRouter><CuTitBubble allowIntro={allowIntro} /></MemoryRouter>);

beforeEach(() => {
  vi.setSystemTime(new Date(2026, 11, 18, 23, 55));
  setDeviceSettings({ seenBubbleIntro: true, lastHomeReminderDay: null });
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Bong bóng Cu Tít', () => {
  it('ghi ngày ngay khi hiện, đóng bằng nút và hiện lại vào ngày địa phương tiếp theo', () => {
    const first = show();
    expect(screen.getByRole('status').textContent).toBe('Mỗi ngày một chặng ngắn. Chọn chặng nổi bật trên bản đồ nhé!');
    expect(deviceSettingsStore.getState().lastHomeReminderDay).toBe('2026-12-18');
    expect(document.activeElement).toBe(document.body);
    fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));
    expect(screen.queryByRole('status')).toBeNull();
    first.unmount();

    const sameDay = show();
    expect(screen.queryByRole('status')).toBeNull();
    sameDay.unmount();
    vi.setSystemTime(new Date(2026, 11, 19, 0, 5));
    show();
    expect(screen.getByRole('status')).toBeTruthy();
  });

  it('hiện và đóng bằng tiếng Anh', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    expect(screen.getByRole('status').textContent).toBe('One short stop a day. Pick the highlighted stop on the map!');
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('nhường phần giới thiệu cả lượt mở app, kể cả khi quay lại Học', () => {
    setDeviceSettings({ seenBubbleIntro: false });
    const intro = show(true);
    expect(screen.getByRole('dialog', { name: /Cu Tít ở đây/ })).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
    expect(deviceSettingsStore.getState().seenBubbleIntro).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Đã hiểu' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    intro.unmount();
    show();
    expect(screen.queryByRole('status')).toBeNull();
    expect(deviceSettingsStore.getState().lastHomeReminderDay).toBeNull();
  });
});
