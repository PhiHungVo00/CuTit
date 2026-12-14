import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  });
});
