import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { friendAvatarUrl } from '@vietlearning/api-client/avatar';
import { FriendAvatar } from './FriendAvatar';

vi.mock('@vietlearning/api-client/avatar', () => ({ friendAvatarUrl: vi.fn() }));
let changeUser: (() => void) | undefined;
vi.mock('@vietlearning/api-client/session', () => ({
  getAuthSession: () => ({
    onUserChange: (listener: () => void) => {
      changeUser = listener;
      return () => { changeUser = undefined; };
    }
  })
}));
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('thẻ chuỗi không cần đóng để biết ảnh bạn đã xóa; thu hồi URL cũ', async () => {
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  const get = vi.mocked(friendAvatarUrl).mockResolvedValueOnce('blob:demo-before-delete').mockResolvedValue(null);
  const { container } = render(<FriendAvatar kind="diligence" id="pair" side="peer" name="Mai" />);
  await waitFor(() => expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:demo-before-delete'));
  expect(get).toHaveBeenCalledTimes(1);
  cleanup();
  vi.useFakeTimers();
  // Lắp lại bằng timer giả để đợi đúng một chu kỳ mà không mất 15 giây thực.
  get.mockResolvedValueOnce('blob:demo-open-board').mockResolvedValue(null);
  const next = render(<FriendAvatar kind="diligence" id="other-pair" side="peer" name="Mai" />);
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(next.container.querySelector('img')?.getAttribute('src')).toBe('blob:demo-open-board');
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(next.container.querySelector('img')).toBeNull();
  expect(next.container.textContent).toBe('M');
  expect(revoke).toHaveBeenCalledWith('blob:demo-open-board');
});

it('đổi tài khoản trong lúc làm mới: thu hồi cả ảnh đang hiện lẫn ảnh về muộn, không tải lại vào thẻ cũ', async () => {
  vi.useFakeTimers();
  const revoke = vi.fn();
  vi.stubGlobal('URL', class extends URL { static revokeObjectURL = revoke; });
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  let finish!: (value: string) => void;
  const get = vi.mocked(friendAvatarUrl)
    .mockResolvedValueOnce('blob:own')
    .mockReturnValueOnce(new Promise<string>(resolve => { finish = resolve; }));
  const { container } = render(<FriendAvatar kind="own" name="An Tít" />);
  await act(async () => vi.advanceTimersByTimeAsync(0));
  expect(get).toHaveBeenCalledWith({ kind: 'own' }, expect.any(AbortSignal));
  expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:own');
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(get).toHaveBeenCalledTimes(2);
  act(() => changeUser!());
  expect(get.mock.calls[1][1].aborted).toBe(true);
  expect(container.querySelector('img')).toBeNull();
  await act(async () => { finish('blob:late'); });
  await act(async () => vi.advanceTimersByTimeAsync(15_000));
  expect(revoke.mock.calls).toEqual([['blob:own'], ['blob:late']]);
  expect(get).toHaveBeenCalledTimes(2);
  expect(container.textContent).toBe('A');
});
