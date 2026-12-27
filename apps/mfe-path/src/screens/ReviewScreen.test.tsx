import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { progressStore } from '@vietlearning/state/progress';
import { ReviewScreen } from './ReviewScreen';

vi.mock('@vietlearning/shared/audio', () => ({ playSfx: vi.fn(), haptic: vi.fn() }));
vi.mock('@vietlearning/exercises', () => ({ prefetchPack: vi.fn(async () => undefined) }));

const show = () =>
  render(
    <MemoryRouter>
      <ReviewScreen />
    </MemoryRouter>
  );

const { speak } = vi.hoisted(() => ({ speak: vi.fn(async () => undefined) }));
vi.mock('@vietlearning/native', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@vietlearning/native')>()),
  getDeviceSpeech: () => ({ speak })
}));

beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
  progressStore.getState().resetProgress();
});
afterEach(cleanup);

describe('Ôn tập rỗng (P1-3)', () => {
  it.each([
    ['vi', 'Ghép thành tiếng', 'Ôn 1 thẻ', 'Nghe mặt trước thẻ', 'Lật thẻ'],
    ['en', 'Ghép thành tiếng', 'Review 1 cards', 'Listen to the card front', 'Show answer']
  ] as const)('thẻ Chính tả cũ đọc đề bằng tiếng Việt và giấu chữ đến khi lật (%s)', (uiLanguage, front, start, listen, flip) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    learnerStore.getState().addCard({
      itemRef: 'path:assemble:c1', front, back: 'cân', source: 'drill'
    }, new Date(2020, 1, 1));
    show();
    fireEvent.click(screen.getByRole('button', { name: start }));
    expect(screen.queryByText('cân')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: listen }));
    expect(speak).toHaveBeenLastCalledWith('cân', expect.objectContaining({ lang: 'vi-VN' }));
    fireEvent.click(screen.getByRole('button', { name: flip }));
    expect(screen.getByText('cân')).toBeTruthy();
  });

  it.each([
    ['sentence:s4', 'My mother cooks rice.', 'en-US'],
    ['path:situation-a', 'Bạn (nam, 22 tuổi) mới quen Mai.', 'vi-VN'],
    ['path:listen-w2', 'anh', 'vi-VN']
  ])('đọc mặt trước của thẻ %s bằng đúng ngôn ngữ', (itemRef, front, lang) => {
    learnerStore.setState({ srs: {
      [itemRef]: { itemRef, front, back: 'Đáp án', source: 'drill', ease: 250, intervalDays: 0, repetitions: 0, dueAt: new Date(Date.now() - 1000).toISOString() }
    } });
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Ôn 1 thẻ' }));
    fireEvent.click(screen.getByRole('button', { name: 'Nghe mặt trước thẻ' }));
    expect(speak).toHaveBeenLastCalledWith(front, expect.objectContaining({ lang }));
  });

  it('shows review progress, moves focus with the card, and offers a path return when done', () => {
    learnerStore.setState({
      srs: {
        a: {
          itemRef: 'a',
          front: 'xin chào',
          back: 'chào bạn',
          source: 'drill',
          ease: 250,
          intervalDays: 0,
          repetitions: 0,
          dueAt: new Date(Date.now() - 1000).toISOString()
        }
      }
    });
    show();

    fireEvent.click(screen.getByRole('button', { name: 'Ôn 1 thẻ' }));

    const progress = screen.getByRole('progressbar', { name: 'Tiến độ ôn thẻ' });
    expect(progress.getAttribute('aria-valuemin')).toBe('0');
    expect(progress.getAttribute('aria-valuemax')).toBe('1');
    expect(progress.getAttribute('aria-valuenow')).toBe('1');
    const front = screen.getByRole('heading', { name: 'xin chào' });
    expect(document.activeElement).toBe(front);
    expect(front.className).not.toContain('outline-none');

    fireEvent.click(screen.getByRole('button', { name: 'Lật thẻ' }));
    const answer = screen.getByText('chào bạn');
    expect(document.activeElement).toBe(answer);
    expect(answer.className).not.toContain('outline-none');

    fireEvent.click(screen.getByRole('button', { name: 'Nhớ' }));
    const completed = screen.getByRole('heading', { name: /Xong! Nhớ được 1\/1 thẻ/ });
    expect(document.activeElement).toBe(completed);
    expect(completed.className).not.toContain('outline-none');
    expect(screen.getByRole('link', { name: 'Về lộ trình' }).getAttribute('href')).toBe('/');
  });

  it('chưa có thẻ/lỗi/thanh yếu => Cu Tít nghĩ (nhân vật mẫu mới) + lời mời + nút về lộ trình, không còn ba khối “(0)”', () => {
    const { container } = show();
    expect(screen.getByRole('heading', { name: 'Chưa có gì để ôn' })).toBeTruthy();
    expect(container.querySelector('.mock-empty img')!.getAttribute('src')).toContain('cutit-suy-nghi');
    expect(screen.getByRole('link', { name: 'Về lộ trình' }).getAttribute('href')).toBe('/');
    expect(screen.queryByText(/Thẻ đến hạn \(0\)/)).toBeNull();
  });

  it('có thẻ chưa đến hạn => Cu Tít cổ vũ “ôn xong rồi”', () => {
    const later = new Date(Date.now() + 86_400_000).toISOString();
    learnerStore.setState({ srs: { a: { itemRef: 'a', front: 'a', back: 'a', source: 'drill', ease: 250, intervalDays: 3, repetitions: 1, dueAt: later } } });
    const { container } = show();
    expect(screen.getByRole('heading', { name: 'Hôm nay ôn xong rồi!' })).toBeTruthy();
    expect(container.querySelector('.mock-empty img')!.getAttribute('src')).toContain('cutit-dong-vien');
  });

  it('có thẻ đến hạn => vẫn hiện khối thẻ đến hạn, không hiện trạng thái rỗng', () => {
    learnerStore.setState({ srs: { a: { itemRef: 'a', front: 'a', back: 'a', source: 'drill', ease: 250, intervalDays: 0, repetitions: 0, dueAt: new Date(Date.now() - 1000).toISOString() } } });
    show();
    expect(screen.getByRole('button', { name: 'Ôn 1 thẻ' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Chưa có gì để ôn' })).toBeNull();
  });
});
