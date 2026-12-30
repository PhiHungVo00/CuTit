import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { conv, eligibleMe, fakeClient, ids } from '../test/fakeClient';
import { ChatScreen } from './ConversationScreen';
import { OpenDirectMessageScreen } from './OpenDirectMessage';
// Gate tải màn đặt tên bằng lazy(): nạp sẵn để findBy không hết 1 giây vì lần biên dịch đầu.
import '../privacy/HandleSetup';

const friendshipId = '44444444-4444-4444-8444-444444444444';
const conversation = conv({ id: ids.c1, peer: { id: ids.u2, displayName: 'Lan' } });

function show(f: ReturnType<typeof fakeClient>) {
  render(
    <MemoryRouter initialEntries={[`/tin-nhan/ban-be/${friendshipId}`]}>
      <Routes>
        <Route path="/tin-nhan/ban-be/:friendshipId" element={<OpenDirectMessageScreen client={f.client} friendshipId={friendshipId} />} />
        <Route path={`/tin-nhan/${ids.c1}`} element={<ChatScreen client={f.client} conversationId={ids.c1} />} />
        <Route path="/goi/moi" element={<p>MÀN GỌI</p>} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(cleanup);

it('mở cuộc trò chuyện theo id quan hệ bạn bè, rồi có thể mở màn gọi', async () => {
  const createDm = vi.fn().mockResolvedValue(conversation);
  show(fakeClient({
    me: async () => eligibleMe,
    createDm,
    listConversations: async () => ({ conversations: [conversation], nextCursor: null }),
    listMessages: async () => ({ messages: [], hasMore: false }),
  }));

  fireEvent.click(await screen.findByRole('button', { name: 'Gọi thoại' }));
  expect(createDm).toHaveBeenCalledExactlyOnceWith(friendshipId);
  expect(await screen.findByText('MÀN GỌI')).toBeTruthy();
});

it('giữ điều kiện có tên bạn bè trước khi gọi API tạo cuộc trò chuyện', async () => {
  const createDm = vi.fn();
  show(fakeClient({ me: async () => ({ ...eligibleMe, ineligible: 'no_handle', handle: null }), createDm }));
  expect(await screen.findByLabelText('@tên để tìm kiếm')).toBeTruthy();
  expect(createDm).not.toHaveBeenCalled();
});

it('mất mạng thì thử lại được; bạn kia chưa sẵn sàng thì chỉ cách gỡ và cũng thử lại được', async () => {
  const createDm = vi.fn().mockRejectedValueOnce({ kind: 'offline' }).mockRejectedValueOnce({ status: 404, code: 'peer_unavailable' }).mockResolvedValue(conversation);
  show(fakeClient({
    me: async () => eligibleMe,
    createDm,
    listConversations: async () => ({ conversations: [conversation], nextCursor: null }),
    listMessages: async () => ({ messages: [], hasMore: false })
  }));
  expect((await screen.findByRole('alert')).textContent).toContain('cần mạng');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Chưa nhắn tin được với bạn này')).toBeTruthy();
  // gợi ý chung, không khẳng định lý do ở phía người kia
  expect(screen.getByRole('alert').textContent).toContain('Có thể bạn ấy chưa mở Tin nhắn');
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByRole('button', { name: 'Gọi thoại' })).toBeTruthy();
  expect(createDm).toHaveBeenCalledTimes(3);
});
