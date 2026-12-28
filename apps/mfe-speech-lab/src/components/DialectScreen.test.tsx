import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { DialectScreen } from './DialectScreen';

const { playText } = vi.hoisted(() => ({ playText: vi.fn(async (_text: string, _region: string, _opts: { exact: boolean; signal: AbortSignal }) => true) }));
vi.mock('@vietlearning/exercises', () => ({ playText }));

vi.mock('@vietlearning/native', () => ({ getDeviceSpeech: () => ({ speak: vi.fn(async () => undefined) }) }));

// Nạp sẵn mảnh tải trễ: lần import đầu trên CI có thể lâu hơn hạn chờ của findBy
beforeAll(() => import('./DialectCard').then(() => undefined));
beforeEach(() => {
  playText.mockReset().mockResolvedValue(true);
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
    const buttons = within(row).getAllByRole('button');
    for (const [index, region] of ['north', 'central', 'south'].entries()) {
      fireEvent.click(buttons[index]!);
      await waitFor(() => expect(playText).toHaveBeenNthCalledWith(index + 1, expect.any(String), region, expect.objectContaining({ exact: true })));
    }
    expect(playText.mock.calls.map(([, region]) => region)).toEqual(['north', 'central', 'south']);
    expect(playText.mock.calls.every(([, , opts]) => opts.exact)).toBe(true);
  });

  it('list explicitly requests the selected region and reports missing exact audio', async () => {
    playText.mockResolvedValueOnce(false);
    render(<DialectScreen />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'thom' } });
    fireEvent.click(screen.getByRole('button', { name: /Nam.*Nghe/i }));
    expect(await screen.findByText('Chưa phát được mẫu âm thanh đúng miền. Hãy thử lại sau.')).toBeTruthy();
    expect(playText).toHaveBeenCalledWith(expect.any(String), 'south', expect.objectContaining({ exact: true }));
  });

  it('comparison reports unavailable regional audio in English rather than a substitute', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    playText.mockResolvedValueOnce(false);
    const { container } = render(<DialectScreen />);
    const details = container.querySelector('details')!;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    const table = await screen.findByRole('table', { name: 'How do other regions say it?' });
    const row = within(table).getAllByRole('row')[1]!;
    fireEvent.click(within(row).getAllByRole('button')[1]!);
    expect(await screen.findByText('The matching regional audio is unavailable. Please try again later.')).toBeTruthy();
    expect(playText).toHaveBeenCalledWith(expect.any(String), 'central', expect.objectContaining({ exact: true }));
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
