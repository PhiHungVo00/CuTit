// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import ServiceBanner from './ServiceBanner';

beforeEach(() => {
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('ServiceBanner', () => {
  it('không render gì khi không có bảo trì và AI không tạm ngưng', () => {
    const { container } = render(<ServiceBanner maintenanceText={null} aiPaused={false} padTop />);
    expect(container.firstChild).toBeNull();
  });

  it('hiện thông báo bảo trì dạng chữ thuần (không render HTML)', () => {
    render(<ServiceBanner maintenanceText="<b>Bảo trì</b> 22:00" aiPaused={false} padTop />);
    const banner = screen.getByRole('status');
    expect(banner.textContent).toBe('<b>Bảo trì</b> 22:00');
    expect(banner.querySelector('b')).toBeNull();
  });

  it('hiện thông báo tạm ngưng AI theo đúng ngôn ngữ vi/en', () => {
    const { rerender } = render(<ServiceBanner maintenanceText={null} aiPaused padTop />);
    expect(screen.getByRole('status').textContent).toBe('Tính năng AI đang tạm ngưng');

    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    rerender(<ServiceBanner maintenanceText={null} aiPaused padTop />);
    expect(screen.getByRole('status').textContent).toBe('AI features are temporarily paused');
  });

  it('hiện cả hai thông báo trong cùng một dải khi vừa bảo trì vừa tạm ngưng AI', () => {
    render(<ServiceBanner maintenanceText="Hệ thống bảo trì" aiPaused padTop={false} />);
    const banner = screen.getByRole('status');
    expect(banner.textContent).toContain('Hệ thống bảo trì');
    expect(banner.textContent).toContain('Tính năng AI đang tạm ngưng');
    expect((banner as HTMLElement).style.paddingTop).toBe('6px');
  });
});
