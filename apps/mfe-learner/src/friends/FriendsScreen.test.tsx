import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import type { FriendsResponse } from '@vietlearning/contracts/api';
import type { FriendsApi } from './FriendsPanel';
import { FriendsScreen } from './FriendsScreen';

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const api = (data: Partial<FriendsResponse>): FriendsApi => ({ list: vi.fn(async () => ({ displayName: 'Lan', invite: null, maxFriends: 5, friends: [], ...data })) }) as unknown as FriendsApi;
const show = (a: FriendsApi, messagingEnabled = false) =>
  render(
    <MemoryRouter>
      <FriendsScreen api={a} messagingEnabled={messagingEnabled} />
    </MemoryRouter>
  );

describe('FriendsScreen', () => {
  it('trạng thái rỗng: có FriendsPanel và Cu Tít chào', async () => {
    show(api({}));
    expect(await screen.findByRole('img', { name: 'Bé Cu Tít đang chào bạn' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Bạn bè' })).toBeTruthy();
  });

  it('mỗi lúc một nút đậm: chưa có bạn thì là Gửi link mời, có bạn rồi thì là Thêm bạn', async () => {
    show(api({}));
    expect((await screen.findByRole('button', { name: 'Gửi link mời' })).className).toContain('cta');
    expect(screen.getByRole('link', { name: 'Thêm bạn' }).className).not.toContain('cta');
  });

  it('chuyển chấm chưa đọc sang lối vào Hộp thư ở Bạn bè', async () => {
    show(api({}), true);
    await screen.findByRole('heading', { name: 'Bạn bè' });
    const link = screen.getByRole('link', { name: 'Tin nhắn' });
    expect(link.getAttribute('href')).toBe('/tin-nhan');
    expect(screen.getByRole('link', { name: 'Thêm bạn' }).getAttribute('href')).toBe('/ban-be/tim');
    const compete = screen.getByRole('link', { name: 'Thi đua' });
    expect(compete.getAttribute('href')).toBe('/thi-dua');
    expect(compete.className).not.toContain('cta');
    window.dispatchEvent(new CustomEvent('becutit:chat-unread', { detail: 2 }));
    expect(await screen.findByText('Có tin nhắn chưa đọc')).toBeTruthy();
    window.dispatchEvent(new CustomEvent('becutit:chat-unread', { detail: 0 }));
    await waitFor(() => expect(screen.queryByText('Có tin nhắn chưa đọc')).toBeNull());
  });

  it('lời mời ở trên cùng, rồi bạn bè, rồi gợi ý; vừa có bạn mới thì tải lại danh sách', async () => {
    const a = api({});
    render(
      <MemoryRouter>
        <FriendsScreen api={a} requests={<p>Lời mời từ Host</p>} suggestions={<p>Gợi ý từ Host</p>} />
      </MemoryRouter>
    );
    const invite = await screen.findByRole('button', { name: 'Gửi link mời' });
    const order = [screen.getByText('Lời mời từ Host'), screen.getByRole('img', { name: 'Bé Cu Tít đang chào bạn' }), invite, screen.getByText('Gợi ý từ Host')];
    for (let i = 1; i < order.length; i++) expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    window.dispatchEvent(new Event('becutit:friends-changed'));
    await waitFor(() => expect(a.list).toHaveBeenCalledTimes(2));
  });

  it.each([false, true])('đã có bạn: chỉ hiện lối nhắn tin khi bật (%s)', async (messagingEnabled) => {
    const friend = {
      id: '11111111-1111-4111-8111-111111111111',
      displayName: 'Tom',
      since: '2026-11-01T00:00:00.000Z',
      quest: { weekStart: '2026-11-16', weekEnd: '2026-11-22', goalMinutes: 60, totalMinutes: 5, completed: false, members: [{ displayName: 'Lan', minutes: 5, me: true }], streakWeeks: 0 }
    };
    show(api({ friends: [friend] }), messagingEnabled);
    await screen.findAllByText(/Tom/);
    await waitFor(() => expect(screen.queryByRole('img', { name: 'Bé Cu Tít đang chào bạn' })).toBeNull());
    expect(screen.queryByRole('link', { name: 'Tin nhắn' })?.getAttribute('href')).toBe(messagingEnabled ? '/tin-nhan' : undefined);
    expect(screen.getByRole('link', { name: 'Thêm bạn' }).className).toContain('cta');
    expect(screen.getByRole('searchbox', { name: 'Tìm trong bạn bè' })).toBeTruthy();
    const message = screen.queryByRole('link', { name: 'Nhắn tin với Tom' });
    expect(message?.getAttribute('href')).toBe(messagingEnabled ? `/tin-nhan/ban-be/${friend.id}` : undefined);
  });
});
