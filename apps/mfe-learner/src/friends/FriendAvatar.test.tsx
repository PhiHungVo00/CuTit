import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { friendAvatarUrl } from '@vietlearning/api-client/avatar';
import { FriendAvatar } from './FriendAvatar';

vi.mock('@vietlearning/api-client/avatar', () => ({ friendAvatarUrl: vi.fn() }));
vi.mock('@vietlearning/api-client/session', () => ({ getAuthSession: () => ({ onUserChange: () => () => undefined }) }));
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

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
