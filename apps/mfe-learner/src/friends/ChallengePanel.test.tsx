import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { learnerStore } from '@vietlearning/state';
import { request } from '@vietlearning/api-client';
import ChallengePanel from './ChallengePanel';

vi.mock('@vietlearning/api-client', () => ({ request: vi.fn() }));
const api = vi.mocked(request);
const friends = [{ id: 'mai', displayName: 'Mai' }, { id: 'lan', displayName: 'Lan' }];
const base = { friendshipId: 'lan', roundId: 'round', version: 1, expiresAt: '2099-07-25T10:00:00.000Z' };
const waiting = { ...base, state: 'waiting' };
const play = { ...base, state: 'play', questions: Array.from({ length: 5 }, (_, i) => ({
  prompt: 'cá' + i, options: ['fish', 'egg', 'rice', 'soup']
})) };
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const show = () => render(<ChallengePanel friends={friends} />);
beforeEach(() => {
  api.mockReset();
  learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  learnerStore.getState().reset();
});

describe('Thử thách giữa hai bạn', () => {
  it.each([403, 404, 409])('không mời người chưa được bật/đủ điều kiện: %i', async (status) => {
    api.mockRejectedValueOnce({ status });
    show();
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect(api).toHaveBeenCalledTimes(1);
  });

  it('ưu tiên lời mời đến; không hiện điểm trước khi cả hai nộp; chỉ gửi chỉ số lựa chọn', async () => {
    api.mockResolvedValueOnce({ rounds: [{ ...base, state: 'incoming' }] })
      .mockResolvedValueOnce(play).mockResolvedValueOnce(waiting)
      .mockResolvedValueOnce({ rounds: [{ ...base, state: 'result', mine: 3, theirs: 4 }] });
    show();
    await screen.findByText('Lan mời bạn cùng chơi.');
    expect(screen.getByText(/Không cộng XP/)).toBeTruthy();
    click('Nhận lời');
    await screen.findByText('cá0');
    expect((screen.getByRole('button', { name: 'Câu tiếp' }) as HTMLButtonElement).disabled).toBe(true);
    for (let n = 0; n < 5; n++) {
      fireEvent.click(screen.getByRole('radio', { name: 'fish' }));
      click(n === 4 ? 'Nộp bài' : 'Câu tiếp');
    }
    await screen.findByText('Đã nộp. Đang chờ Lan.');
    expect(api).toHaveBeenLastCalledWith('/v1/friend-challenges/lan', expect.objectContaining({
      body: { action: 'submit', roundId: 'round', answers: [0, 0, 0, 0, 0] }
    }));
    expect(screen.queryByRole('radio')).toBeNull();
    click('Cập nhật');
    await screen.findByText('Bạn: 3/5 · Lan: 4/5');
  });

  it('English, switching friend sends one invite, error lets retry, cancel closes the round', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    api.mockResolvedValueOnce({ rounds: [] }).mockRejectedValueOnce({ kind: 'offline' })
      .mockResolvedValueOnce({ ...base, state: 'outgoing' }).mockResolvedValueOnce({ ...base, state: 'closed' });
    show();
    fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'lan' } });
    click('Invite to play');
    await screen.findByRole('alert');
    click('Invite to play');
    await screen.findByText('Waiting for Lan to accept.');
    expect(api).toHaveBeenLastCalledWith('/v1/friend-challenges/lan', expect.objectContaining({ body: { action: 'invite' } }));
    click('Cancel invitation');
    await screen.findByText('This round is closed.');
    expect(screen.getByText(/You can invite each other again from.*tap Refresh/)).toBeTruthy();
    expect(screen.queryByText(/^Ends /)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Invite to play' })).toBeNull();
  });

  it('mất mạng khi nộp không mất lựa chọn, từ chối không gửi câu trả lời', async () => {
    api.mockResolvedValueOnce({ rounds: [play] }).mockRejectedValueOnce({ kind: 'timeout' }).mockResolvedValueOnce({ ...base, state: 'closed' });
    show();
    await screen.findByText('cá0');
    for (let i = 0; i < 5; i++) {
      fireEvent.click(screen.getByRole('radio', { name: 'rice' }));
      click(i === 4 ? 'Nộp bài' : 'Câu tiếp');
    }
    await screen.findByRole('alert');
    expect((screen.getByRole('radio', { name: 'rice' }) as HTMLInputElement).checked).toBe(true);
    click('Rút lui');
    expect(api).toHaveBeenCalledTimes(2);
    click('Xác nhận rút lui');
    expect(api).toHaveBeenLastCalledWith('/v1/friend-challenges/lan', expect.objectContaining({
      body: { action: 'decline', roundId: 'round' }
    }));
    await screen.findByText('Vòng này đã đóng.');
    expect(screen.getByText(/Hai bạn có thể mời lại từ.*bấm Cập nhật/)).toBeTruthy();
    expect(screen.queryByText(/^Kết thúc lúc /)).toBeNull();
  });
});

describe('Đổi cổng và tính riêng tư khi đang mở trang', () => {
  const result = { ...base, state: 'result', mine: 3, theirs: 4 };
  const afterMs = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const hidden = () => vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  const visibility = () => document.dispatchEvent(new Event('visibilitychange'));

  it('vòng chưa đóng tự xác minh, tắt cổng bỏ điểm và không thăm dò, mở lại khi quay về', async () => {
    vi.useFakeTimers();
    const tab = hidden();
    api.mockResolvedValueOnce({ rounds: [result] }).mockRejectedValueOnce({ status: 404 }).mockResolvedValueOnce({ rounds: [result] });
    await act(async () => { show(); });
    expect(screen.getByText(/Bạn: 3/)).toBeTruthy();
    await afterMs(29_999);
    expect(api).toHaveBeenCalledTimes(1);
    await afterMs(1);
    expect(screen.queryByRole('region')).toBeNull();
    await afterMs(90_000);
    expect(api).toHaveBeenCalledTimes(2);
    await act(async () => { tab.mockReturnValue(true); visibility(); });
    await act(async () => { tab.mockReturnValue(false); visibility(); visibility(); });
    expect(screen.getByText(/Bạn: 3/)).toBeTruthy();
    expect(api).toHaveBeenCalledTimes(3);
    expect(api.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
  });

  it('ẩn thẻ khi đang đọc: không hiện kết quả về muộn; mạng lỗi không giữ điểm cũ', async () => {
    vi.useFakeTimers();
    const tab = hidden();
    let release!: (data: unknown) => void;
    api.mockResolvedValueOnce({ rounds: [result] })
      .mockReturnValueOnce(new Promise((resolve) => { release = resolve; }))
      .mockRejectedValueOnce({ kind: 'offline' });
    await act(async () => { show(); });
    await afterMs(30_000);
    await act(async () => { tab.mockReturnValue(true); visibility(); });
    await act(async () => { release({ rounds: [result] }); });
    expect(screen.queryByText(/Bạn: 3/)).toBeNull();
    await afterMs(120_000);
    expect(api).toHaveBeenCalledTimes(2);
    await act(async () => { tab.mockReturnValue(false); visibility(); });
    expect(screen.queryByText(/Bạn: 3/)).toBeNull();
    expect(screen.getByRole('alert')).toBeTruthy();
    await afterMs(60_000);
    expect(api).toHaveBeenCalledTimes(3);
  });

  it('không thử lại POST khi đổi thẻ; không gọi lúc rảnh và sau khi đóng', async () => {
    vi.useFakeTimers();
    const tab = hidden();
    let release!: (data: unknown) => void;
    api.mockResolvedValueOnce({ rounds: [] }).mockReturnValueOnce(new Promise((resolve) => { release = resolve; }))
      .mockResolvedValueOnce({ rounds: [{ ...base, state: 'closed' }] });
    await act(async () => { show(); });
    await afterMs(120_000);
    expect(api).toHaveBeenCalledTimes(1);
    click('Mời cùng chơi');
    await act(async () => { tab.mockReturnValue(true); visibility(); tab.mockReturnValue(false); visibility(); });
    await act(async () => { release({ ...base, state: 'outgoing' }); });
    await afterMs(120_000);
    expect(api).toHaveBeenCalledTimes(3);
    expect(api.mock.calls.filter(([, opts]) => opts?.body)).toHaveLength(1);
  });
});

it('giữ câu đã chọn qua lần tự kiểm tra cùng vòng, không gửi bài tự động', async () => {
  vi.useFakeTimers();
  api.mockResolvedValue({ rounds: [play] });
  await act(async () => { show(); });
  fireEvent.click(screen.getByRole('radio', { name: 'fish' }));
  await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
  expect((screen.getByRole('radio', { name: 'fish' }) as HTMLInputElement).checked).toBe(true);
  expect(api).toHaveBeenCalledTimes(2);
  expect(api.mock.calls.every(([, opts]) => !opts?.body)).toBe(true);
});
