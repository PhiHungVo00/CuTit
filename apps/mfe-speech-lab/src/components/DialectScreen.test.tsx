import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { DialectScreen } from './DialectScreen';

const { playText } = vi.hoisted(() => ({ playText: vi.fn(async (_text: string, _region: string) => undefined) }));
vi.mock('@vietlearning/exercises', () => ({ playText }));

vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));

// Nạp sẵn mảnh tải trễ: lần import đầu trên CI có thể lâu hơn hạn chờ của findBy
beforeAll(() => import('./DialectCard').then(() => undefined));
beforeEach(() => {
  learnerStore.getState().reset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(cleanup);

describe('M6 DialectScreen', () => {
  it('tìm không dấu lọc đúng mục; lưu để ôn tạo thẻ SRS (A7 → A4)', () => {
    render(<DialectScreen />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'thom' } });
    expect(screen.getByText('1 từ')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Lưu để ôn tập/ }));
    expect(learnerStore.getState().srs['dialect:d3']).toBeTruthy();
  });

  it.each([
    ['vi', 'Miền khác nói thế nào?', 'Chương'],
    ['en', 'How do other regions say it?', 'Chapter']
  ] as const)('giữ từ theo từng chương và nút nghe đúng ba miền (%s)', async (locale, comparison, chapterLabel) => {
    learnerStore.getState().setPreferences({ uiLanguage: locale });
    const { container } = render(<DialectScreen />);
    const details = container.querySelector('details')!;
    expect(details.open).toBe(false);
    expect(screen.queryByRole('table', { name: comparison })).toBeNull();
    details.open = true;
    fireEvent(details, new Event('toggle'));
    const table = await screen.findByRole('table', { name: comparison });
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    const first = within(table).getAllByRole('row')[1]!.textContent;
    fireEvent.change(screen.getByLabelText(chapterLabel), { target: { value: 'u2' } });
    const row = within(table).getAllByRole('row')[1]!;
    expect(row.textContent).not.toBe(first);
    playText.mockClear();
    within(row).getAllByRole('button').forEach((button) => fireEvent.click(button));
    expect(playText.mock.calls.map(([, region]) => region)).toEqual(['north', 'central', 'south']);
  });

  it('shows a recovery hint when the search and filters return no words', () => {
    render(<DialectScreen />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzzqqqq' } });
    expect(screen.getByRole('status').textContent).toBe('Không tìm thấy từ phù hợp. Hãy đổi từ tìm kiếm hoặc bộ lọc.');
  });

  it('shows the empty state in English when the UI language is English', () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    render(<DialectScreen />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'zzzzqqqq' } });
    expect(screen.getByRole('status').textContent).toBe('No matching words. Try changing your search or filters.');
  });
});
