import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { ChatListScreen } from './ConversationList';
import { CHAT_UNREAD_EVENT } from '../state/useSocial';
import { conv, eligibleMe, fakeClient, ids } from '../test/fakeClient';
import { msg } from '../test/fakeClient';

const show = (f: ReturnType<typeof fakeClient>) =>
  render(
    <MemoryRouter>
      <ChatListScreen client={f.client} />
    </MemoryRouter>
  );
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const old = { seq: 3, kind: 'text' as const, preview: 'Chiều nay học nhóm không?', createdAt: '2026-11-25T08:00:00.000Z' };
const recent = { seq: 9, kind: 'text' as const, preview: 'Mai học bài nào chưa?', createdAt: '2026-11-26T10:24:00.000Z' };

describe('Danh sách cuộc trò chuyện', () => {
  it('sắp theo tin mới nhất, có chấm số chưa đọc (chữ cho trình đọc màn hình) và phát số tổng cho Host', async () => {
    const events: number[] = [];
    window.addEventListener(CHAT_UNREAD_EVENT, (e) => events.push((e as CustomEvent<number>).detail));
    const f = fakeClient({
      me: async () => eligibleMe as never,
      listConversations: async () => ({
        nextCursor: null,
        conversations: [conv({ id: ids.c1, peer: { id: ids.u1, displayName: 'Minh' }, lastMessage: old, lastSeq: 3, unread: 0 }), conv({ id: ids.c2, peer: { id: ids.u2, displayName: 'Lan' }, lastMessage: recent, lastSeq: 9, unread: 3 })]
      })
    });
    show(f);
    const items = await screen.findAllByRole('listitem');
    expect(items[0]!.textContent).toContain('Lan');
    expect(items[1]!.textContent).toContain('Minh');
    expect(screen.getByText('3 tin chưa đọc', { selector: '.sr-only' })).toBeTruthy();
    await waitFor(() => expect(events.at(-1)).toBe(3));
  });

  it('tin mới qua WebSocket đẩy cuộc trò chuyện lên đầu và tăng số chưa đọc', async () => {
    const f = fakeClient({
      me: async () => eligibleMe as never,
      listConversations: async () => ({
        nextCursor: null,
        conversations: [conv({ id: ids.c1, peer: { id: ids.u1, displayName: 'Minh' }, lastMessage: recent, lastSeq: 9 }), conv({ id: ids.c2, peer: { id: ids.u2, displayName: 'Lan' }, lastMessage: old, lastSeq: 3 })]
      })
    });
    show(f);
    await screen.findAllByRole('listitem');
    act(() => f.push({ t: 'msg', message: msg(4, { cid: ids.c2, body: 'Lan nhắn nè', createdAt: '2026-11-26T11:00:00.000Z' }) }));
    const items = await screen.findAllByRole('listitem');
    expect(items[0]!.textContent).toContain('Lan');
    expect(items[0]!.textContent).toContain('Lan nhắn nè');
    expect(screen.getByText('1 tin chưa đọc', { selector: '.sr-only' })).toBeTruthy();
  });

  it.each(['connecting', 'reconnecting'] as const)('bù tin tới giữa REST và lúc WebSocket nối xong (%s)', async (state) => {
    const list = vi.fn()
      .mockResolvedValueOnce({ conversations: [conv({ id: ids.c1, lastSeq: 0 })], nextCursor: null })
      .mockResolvedValue({ conversations: [conv({ id: ids.c1, lastSeq: 9, lastMessage: recent, unread: 1 })], nextCursor: null });
    const f = fakeClient({ me: async () => eligibleMe as never, listConversations: list }, { state });
    const connect = vi.spyOn(f.realtime, 'connect');
    const view = show(f);
    await screen.findByRole('listitem');
    expect(list).toHaveBeenCalledTimes(1);
    act(() => f.setState('online'));
    expect(await screen.findByText('1 tin chưa đọc')).toBeTruthy();
    expect(screen.getByText(recent.preview)).toBeTruthy();
    act(() => {
      f.setState('online');
      f.push({ t: 'msg', message: msg(9) }); // bản sao đã nằm trong REST
    });
    expect(screen.getByText('1 tin chưa đọc')).toBeTruthy();
    expect(screen.getByText(recent.preview)).toBeTruthy();
    expect(connect).toHaveBeenCalledTimes(1);
    view.unmount();
    act(() => { f.setState('reconnecting'); f.setState('online'); });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('không đếm lặp hay mất tin khi nhiều khung tới liền nhau', async () => {
    const list = vi.fn().mockResolvedValue({ conversations: [conv({ id: ids.c1, lastSeq: 1 })], nextCursor: null });
    const f = fakeClient({ me: async () => eligibleMe as never, listConversations: list });
    show(f);
    await screen.findByRole('listitem');
    act(() => {
      for (const seq of [2, 3, 3, 2]) f.push({ t: 'msg', message: msg(seq) });
    });
    expect(screen.getByText('2 tin chưa đọc')).toBeTruthy();
    expect(screen.getByText('tin 3')).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('khung nhảy số: lấy số chưa đọc đúng từ máy chủ thay vì chỉ cộng một', async () => {
    const list = vi.fn()
      .mockResolvedValueOnce({ conversations: [conv({ id: ids.c1, lastSeq: 4 })], nextCursor: null })
      .mockResolvedValue({ conversations: [conv({ id: ids.c1, lastSeq: 9, lastMessage: recent, unread: 3 })], nextCursor: null });
    const f = fakeClient({ me: async () => eligibleMe as never, listConversations: list });
    show(f);
    await screen.findByRole('listitem');
    act(() => f.push({ t: 'msg', message: msg(9) }));
    expect(await screen.findByText('3 tin chưa đọc')).toBeTruthy();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('đổi tài khoản trong lúc bù tin: không dùng kết quả cũ và gỡ bộ nghe cũ', async () => {
    let finish!: () => void;
    const slow = new Promise<void>((resolve) => { finish = resolve; });
    const list = vi.fn()
      .mockResolvedValueOnce({ conversations: [], nextCursor: null })
      .mockImplementation(async () => {
        await slow;
        return { conversations: [conv({ id: ids.c1, lastSeq: 9, lastMessage: recent, unread: 1 })], nextCursor: null };
      });
    const before = fakeClient({ me: async () => eligibleMe as never, listConversations: list }, { state: 'connecting' });
    const after = fakeClient({ me: async () => eligibleMe as never, listConversations: async () => ({ conversations: [conv({ id: ids.c2, lastMessage: old })], nextCursor: null }) });
    const view = render(<MemoryRouter><ChatListScreen key={1} client={before.client} /></MemoryRouter>);
    await screen.findByText('Chưa có cuộc trò chuyện nào');
    act(() => before.setState('online'));
    expect(list).toHaveBeenCalledTimes(2);
    view.rerender(<MemoryRouter><ChatListScreen key={2} client={after.client} /></MemoryRouter>);
    await screen.findByText(old.preview);
    await act(async () => {
      finish();
      before.setState('reconnecting');
      before.setState('online');
      before.push({ t: 'msg', message: msg(10) });
    });
    expect(list).toHaveBeenCalledTimes(2);
    expect(screen.getByText(old.preview)).toBeTruthy();
    expect(screen.queryByText(recent.preview)).toBeNull();
    expect(screen.queryByText('1 tin chưa đọc')).toBeNull();
  });

  it('tìm trong các hội thoại đang tải, giữ thứ tự, xử lý dấu và không gọi mạng', async () => {
    const list = vi.fn().mockResolvedValue({
      nextCursor: 'older-page',
      conversations: [
        conv({ id: ids.c1, peer: { id: ids.u1, displayName: 'Đỗ Mai' }, lastMessage: recent, unread: 101 }),
        conv({ id: ids.c2, kind: 'group', peer: undefined, title: 'Nhóm tập nói', lastMessage: old, memberCount: 3 })
      ]
    });
    show(fakeClient({ me: async () => eligibleMe as never, listConversations: list }));
    const input = await screen.findByRole('searchbox', { name: 'Tìm tên hội thoại' });
    expect(screen.getAllByRole('searchbox')).toHaveLength(1);
    fireEvent.change(input, { target: { value: '  DO   mai  ' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Đỗ Mai')).toBeTruthy();
    expect(screen.getByText('99+')).toBeTruthy();
    expect(screen.getByText('101 tin chưa đọc')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain('Tìm thấy 1 cuộc trò chuyện.');
    fireEvent.change(input, { target: { value: 'nhom tap' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Nhóm tập nói')).toBeTruthy();
    fireEvent.change(input, { target: { value: old.preview } }); // không dò lịch sử hay cả nội dung trong preview
    expect(screen.queryByRole('listitem')).toBeNull();
    expect(screen.getByRole('status').textContent).toMatch(/Không thấy hội thoại.*danh sách đã tải/);
    const e = new KeyboardEvent('keydown', { key: 'Escape', isComposing: true, bubbles: true });
    fireEvent(input, e);
    expect((input as HTMLInputElement).value).toBe(old.preview);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect((input as HTMLInputElement).value).toBe('');
    expect(document.activeElement).toBe(input);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('đếm số kết quả và chia số ít, số nhiều trong tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    show(fakeClient({
      me: async () => eligibleMe as never,
      listConversations: async () => ({
        conversations: [
          conv({ id: ids.c1, peer: { id: ids.u1, displayName: 'Mai' } }),
          conv({ id: ids.c2, peer: { id: ids.u2, displayName: 'Mai Anh' } })
        ],
        nextCursor: null
      })
    }));
    const input = await screen.findByRole('searchbox', { name: 'Find chat by name' });
    const status = screen.getByRole('status');
    fireEvent.change(input, { target: { value: 'mai' } });
    expect(status.textContent).toContain('Found 2 conversations.');
    fireEvent.change(input, { target: { value: 'mai anh' } });
    expect(status.textContent).toContain('Found 1 conversation.');
    fireEvent.change(input, { target: { value: 'other' } });
    expect(status.textContent).toContain('No matching chats.');
  });

  it('rỗng ⇒ có Cu Tít và nút Thêm bạn', async () => {
    show(fakeClient({ me: async () => eligibleMe as never, listConversations: async () => ({ conversations: [], nextCursor: null }) }));
    expect(await screen.findByText('Chưa có cuộc trò chuyện nào')).toBeTruthy();
    expect(screen.queryByRole('searchbox')).toBeNull();
    for (const [label, href] of [
      ['Quay lại', '/ban-be'],
      ['Quyền riêng tư', '/cai-dat/quyen-rieng-tu'],
      ['Tạo nhóm', '/tin-nhan/moi'],
      ['Thêm bạn', '/ban-be/tim']
    ]) {
      const link = screen.getAllByRole('link', { name: label }).find((el) => el.textContent === '')!;
      expect(link).toBeTruthy();
      expect(link.getAttribute('href')).toBe(href);
      expect(link.getAttribute('aria-label')).toBe(label);
      expect(link.getAttribute('title')).toBe(label);
    }
    const addLinks = screen.getAllByRole('link', { name: 'Thêm bạn' });
    expect(addLinks).toHaveLength(2);
    const cta = addLinks.find((el) => el.textContent === 'Thêm bạn')!;
    expect(cta).toBeTruthy();
    expect(cta.getAttribute('href')).toBe('/ban-be/tim');
    expect(cta.classList.contains('cta')).toBe(true);
    expect(screen.getByRole('link', { name: 'Lời mời kết bạn' }).textContent).toBe('Lời mời kết bạn');
  });

  it('có cuộc trò chuyện ⇒ không hiện nút Thêm bạn ở trạng thái rỗng', async () => {
    show(fakeClient({
      me: async () => eligibleMe as never,
      listConversations: async () => ({ conversations: [conv({ id: ids.c1 })], nextCursor: null })
    }));
    await screen.findByRole('listitem');
    expect(screen.queryByText('Chưa có cuộc trò chuyện nào')).toBeNull();
    const addLinks = screen.getAllByRole('link', { name: 'Thêm bạn' });
    expect(addLinks).toHaveLength(1);
    expect(addLinks[0]!.textContent).toBe('');
    expect(addLinks[0]!.classList.contains('cta')).toBe(false);
  });

  it('lỗi mạng ⇒ thông báo + Thử lại, tải lại được', async () => {
    const list = vi.fn().mockRejectedValueOnce({ kind: 'offline' }).mockResolvedValue({ conversations: [], nextCursor: null });
    show(fakeClient({ me: async () => eligibleMe as never, listConversations: list }));
    expect((await screen.findByRole('alert')).textContent).toContain('cần mạng');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('Chưa có cuộc trò chuyện nào')).toBeTruthy();
  });

  it('đang nối lại ⇒ thanh "Đang kết nối…"', async () => {
    const f = fakeClient({ me: async () => eligibleMe as never, listConversations: async () => ({ conversations: [conv({ id: ids.c1 })], nextCursor: null }) }, { state: 'reconnecting' });
    show(f);
    expect(await screen.findByText('Đang kết nối…')).toBeTruthy();
  });
});
