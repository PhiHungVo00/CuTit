import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { OnboardingScreen } from './OnboardingScreen';
import { placementNext } from './placementClient';

vi.mock('./placementClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('./placementClient')>(),
  placementNext: vi.fn(),
}));

const show = () =>
  render(
    <MemoryRouter>
      <OnboardingScreen />
    </MemoryRouter>
  );

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('Làm quen (P1-5)', () => {
  it('bước 1: một Cu Tít vẫy tay cạnh câu hỏi mục tiêu', () => {
    const { container } = show();
    const pictures = container.querySelectorAll('.start-card img.cast');
    expect(pictures).toHaveLength(1);
    expect(pictures[0].getAttribute('src')).toContain('cutit-chao');
    expect(pictures[0].getAttribute('alt')).toBe('');
  });

  it('các bước chọn sau đó: Cu Tít suy nghĩ', () => {
    const { container } = show();
    fireEvent.click(screen.getByRole('radio', { name: /Du lịch/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    const img = container.querySelector('.start-head img.cast')!;
    expect(img.getAttribute('src')).toContain('cutit-suy-nghi');
    expect(container.querySelector('.with-mascot')).toBeNull();
  });

  it('bước 2: chỉ English hiện sẵn, các ngôn ngữ ít dùng gập trong “Xem thêm ngôn ngữ”', () => {
    show();
    fireEvent.click(screen.getByRole('radio', { name: /Du lịch/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(screen.getByRole('radio', { name: /English/ })).toBeTruthy();
    const more = screen.getByText('Xem thêm ngôn ngữ').closest('details')!;
    expect(more.open).toBe(false);
    for (const l of ['한국어', '日本語', '中文', 'Français']) expect(more.textContent).toContain(l);
    expect(more.textContent).toContain('Ngôn ngữ khác');
  });

  it('chọn ngôn ngữ trong mục gập vẫn bật nút Tiếp (cùng một nhóm radio)', () => {
    show();
    fireEvent.click(screen.getByRole('radio', { name: /Du lịch/ }));
    fireEvent.click(screen.getByRole('button', { name: /Tiếp/ }));
    expect(screen.getByRole('button', { name: /Tiếp/ })).toHaveProperty('disabled', true);
    fireEvent.click(screen.getByRole('radio', { name: '한국어' }));
    expect(screen.getByRole('button', { name: /Tiếp/ })).toHaveProperty('disabled', false);
  });

  it('en có đủ chữ', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    fireEvent.click(screen.getByRole('radio', { name: /Travel/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(screen.getByText('More languages')).toBeTruthy();
  });

  const reachBeginnerStep = () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show();
    fireEvent.click(screen.getByRole('radio', { name: /Travel/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'English' }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('radio', { name: /Northern/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
  };

  it('người mới hoàn toàn vào A1, bắt đầu từ Nhập môn và không gọi xếp lớp', () => {
    reachBeginnerStep();
    fireEvent.click(screen.getByRole('button', { name: "Yes, I'm brand new" }));
    expect(learnerStore.getState().profile).toMatchObject({ onboarded: true, level: 1, skipIntro: false });
    expect(placementNext).not.toHaveBeenCalled();
  });

  it('người đã biết chút ít có thể tự chọn trình độ và bỏ qua Nhập môn', () => {
    reachBeginnerStep();
    fireEvent.click(screen.getByRole('button', { name: 'I know a little' }));
    fireEvent.click(screen.getByRole('button', { name: /choose my level/ }));
    fireEvent.click(screen.getByRole('radio', { name: /^A2/ }));
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start learning' }));
    expect(learnerStore.getState().profile).toMatchObject({ onboarded: true, level: 2, skipIntro: true });
  });
});
