import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { CreateGroupScreen } from './CreateGroup';
import { GroupInfo } from './GroupInfo';
import { ReadBy } from './ReadBy';
import { systemText } from './systemText';
import { ChatScreen } from '../chat/ConversationScreen';
import { ChatListScreen } from '../chat/ConversationList';
import { conv, eligibleMe, fakeClient, ids, msg } from '../test/fakeClient';
import type { Conversation, GroupMember, SocialRest } from '../client/types';
import { gMsg } from './i18n';
// Nạp sẵn các chunk mà màn lazy(): lần import đầu (Vite biến đổi theo yêu cầu) không được tính vào 1 giây chờ của findBy*,
// nếu không test đỏ chập chờn khi máy bận.
import './extras';
import './GroupInfo';

afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const friends = { displayName: 'Minh', friends: [{ id: ids.f1, displayName: 'Lan' }, { id: ids.f2, displayName: 'Tom' }] };
const peerOf = (fid: string) => (fid === ids.f1 ? ids.u2 : ids.u3);
const dm = async (fid: string) => conv({ id: ids.c3, peer: { id: peerOf(fid), displayName: 'x' } });

const groupConv = (over: Partial<Conversation> = {}): Conversation => ({ id: ids.c1, kind: 'group', title: 'Lớp tối', lastSeq: 3, unread: 0, muted: false, memberCount: 3, myRole: 'owner', ...over });
const members: GroupMember[] = [
  { id: ids.u1, displayName: 'Minh', role: 'owner', joinedAt: '2026-11-26T09:00:00.000Z' },
  { id: ids.u2, displayName: 'Lan', role: 'admin', joinedAt: '2026-11-26T09:00:00.000Z' },
  { id: ids.u3, displayName: 'Tom', role: 'member', joinedAt: '2026-11-26T09:00:00.000Z' }
];

const create = (over: Partial<SocialRest> = {}) => {
  const f = fakeClient({ me: async () => eligibleMe as never, listFriends: async () => friends, createDm: dm, ...over });
  render(
    <MemoryRouter initialEntries={['/tin-nhan/moi']}>
      <Routes>
        <Route path="/tin-nhan/moi" element={<CreateGroupScreen client={f.client} />} />
        <Route path="/tin-nhan/:id" element={<p>ĐÃ VÀO NHÓM</p>} />
      </Routes>
    </MemoryRouter>
  );
  return f;
};

describe('Tạo nhóm', () => {
  it('chọn bạn + đặt tên ⇒ tạo nhóm với id NGƯỜI DÙNG của bạn đã chọn, rồi vào nhóm', async () => {
    const createGroup = vi.fn(async () => groupConv());
    create({ createGroup });
    const send = await screen.findByRole('button', { name: 'Tạo nhóm' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(await screen.findByLabelText('Lan'));
    fireEvent.change(screen.getByLabelText('Tên nhóm'), { target: { value: '  Lớp tối  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm' }));
    await waitFor(() => expect(createGroup).toHaveBeenCalledWith({ title: 'Lớp tối', memberIds: [ids.u2] }));
    await screen.findByText('ĐÃ VÀO NHÓM');
  });

  it('tên 1–60 ký tự: trống hoặc dài quá thì không gửi; chưa chọn bạn thì không gửi', async () => {
    const createGroup = vi.fn(async () => groupConv());
    create({ createGroup });
    const name = await screen.findByLabelText('Tên nhóm');
    fireEvent.click(await screen.findByLabelText('Tom'));
    const btn = screen.getByRole('button', { name: 'Tạo nhóm' }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true); // tên trống
    fireEvent.change(name, { target: { value: 'a'.repeat(61) } });
    expect(btn.disabled).toBe(true);
    expect((name as HTMLInputElement).maxLength).toBe(60);
    fireEvent.change(name, { target: { value: 'a'.repeat(60) } });
    expect(btn.disabled).toBe(false);
    fireEvent.click(screen.getByLabelText('Tom')); // bỏ chọn
    expect(btn.disabled).toBe(true);
    expect(createGroup).not.toHaveBeenCalled();
  });

  it('lỗi chat_rate (5 nhóm/ngày) hiện câu riêng', async () => {
    const createGroup = vi.fn().mockRejectedValue({ status: 429, code: 'chat_rate' });
    create({ createGroup });
    fireEvent.click(await screen.findByLabelText('Lan'));
    fireEvent.change(screen.getByLabelText('Tên nhóm'), { target: { value: 'N' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo nhóm' }));
    expect((await screen.findByRole('alert')).textContent).toContain('tạo khá nhiều nhóm');
  });

  it('bị khóa chat thì không thấy màn tạo nhóm', async () => {
    const f = fakeClient({ me: async () => ({ ...eligibleMe, ineligible: 'restricted' }) as never });
    render(
      <MemoryRouter>
        <CreateGroupScreen client={f.client} />
      </MemoryRouter>
    );
    await screen.findByText('Tin nhắn đang tạm khóa');
    expect(screen.queryByLabelText('Tên nhóm')).toBeNull();
  });
});

const info = (c: Conversation, over: Partial<SocialRest> = {}) => {
  const f = fakeClient({
    listGroupMembers: async () => ({ members, nextCursor: null }),
    listFriends: async () => friends,
    createDm: dm,
    ...over
  });
  const onLeft = vi.fn();
  render(
    <MemoryRouter>
      <GroupInfo client={f.client} conv={c} onClose={() => undefined} onLeft={onLeft} />
    </MemoryRouter>
  );
  return { f, onLeft };
};

describe('Quản lý nhóm theo vai trò', () => {
  it('chủ nhóm: thấy Thêm thành viên, Xóa (người khác), đổi vai trò, đổi tên', async () => {
    info(groupConv({ myRole: 'owner' }));
    await screen.findByText('Lan');
    expect(screen.getByRole('button', { name: 'Thêm thành viên' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xóa Lan khỏi nhóm' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xóa Tom khỏi nhóm' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xóa Minh khỏi nhóm' })).toBeNull(); // chủ không bị xóa
    expect(screen.getByRole('button', { name: 'Gỡ quyền quản trị của Lan' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cho Tom làm quản trị' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Đổi tên nhóm' })).toBeTruthy();
  });

  it('quản trị: thêm/xóa thành viên thường, KHÔNG xóa được quản trị/chủ, KHÔNG đổi vai trò', async () => {
    info(groupConv({ myRole: 'admin' }));
    await screen.findByText('Tom');
    expect(screen.getByRole('button', { name: 'Thêm thành viên' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Xóa Tom khỏi nhóm' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Xóa Lan khỏi nhóm' })).toBeNull();
    expect(screen.queryByRole('button', { name: /quản trị/ })).toBeNull();
  });

  it('thành viên thường: không có nút thêm/xóa/đổi vai trò/đổi tên, vẫn có Rời nhóm', async () => {
    info(groupConv({ myRole: 'member' }));
    await screen.findByText('Tom');
    expect(screen.queryByRole('button', { name: 'Thêm thành viên' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Xóa .* khỏi nhóm/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Đổi tên nhóm' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Rời nhóm' })).toBeTruthy();
  });

  it('xóa thành viên cần xác nhận rồi gọi API và bỏ khỏi danh sách', async () => {
    const removeGroupMember = vi.fn(async () => undefined);
    info(groupConv({ myRole: 'owner' }), { removeGroupMember });
    fireEvent.click(await screen.findByRole('button', { name: 'Xóa Tom khỏi nhóm' }));
    expect(removeGroupMember).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Có, xóa' }));
    await waitFor(() => expect(removeGroupMember).toHaveBeenCalledWith(ids.c1, ids.u3));
    await waitFor(() => expect(screen.queryByText('Tom')).toBeNull());
  });

  it('đổi vai trò: gọi setGroupRole', async () => {
    const setGroupRole = vi.fn(async () => undefined);
    info(groupConv({ myRole: 'owner' }), { setGroupRole });
    fireEvent.click(await screen.findByRole('button', { name: 'Cho Tom làm quản trị' }));
    await waitFor(() => expect(setGroupRole).toHaveBeenCalledWith(ids.c1, ids.u3, 'admin'));
  });

  it('đổi tên nhóm 1–60 ký tự', async () => {
    const setGroupTitle = vi.fn(async () => undefined);
    info(groupConv({ myRole: 'admin' }), { setGroupTitle });
    fireEvent.click(await screen.findByRole('button', { name: 'Đổi tên nhóm' }));
    const input = screen.getByLabelText('Tên nhóm') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '   ' } });
    expect((screen.getByRole('button', { name: 'Lưu tên' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: 'Tên mới' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu tên' }));
    await waitFor(() => expect(setGroupTitle).toHaveBeenCalledWith(ids.c1, 'Tên mới'));
  });

  it('thêm thành viên: chọn bạn ⇒ addGroupMembers với id người dùng', async () => {
    const addGroupMembers = vi.fn(async () => undefined);
    info(groupConv({ myRole: 'owner' }), { addGroupMembers });
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm thành viên' }));
    fireEvent.click(await screen.findByLabelText('Tom'));
    fireEvent.click(screen.getByRole('button', { name: 'Thêm vào nhóm' }));
    await waitFor(() => expect(addGroupMembers).toHaveBeenCalledWith(ids.c1, [ids.u3]));
  });

  it('báo cáo nhóm từ GroupInfo cho chọn thành viên bị báo cáo', async () => {
    const report = vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' }));
    info(groupConv({ myRole: 'member' }), { report });
    await screen.findByText('Tom');
    fireEvent.click(screen.getByRole('button', { name: 'Báo cáo nhóm' }));
    const picker = await screen.findByLabelText('Báo cáo ai?');
    fireEvent.change(picker, { target: { value: ids.u3 } });
    fireEvent.click(screen.getByLabelText('Lừa đảo'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    await waitFor(() =>
      expect(report).toHaveBeenCalledWith({
        targetType: 'group',
        conversationId: ids.c1,
        reportedUserId: ids.u3,
        reason: 'scam'
      })
    );
  });
});

describe('Rời nhóm', () => {
  it('thành viên thường: xác nhận rồi rời, không cần người kế vị', async () => {
    const leaveGroup = vi.fn(async () => undefined);
    const { onLeft } = info(groupConv({ myRole: 'member' }), { leaveGroup });
    fireEvent.click(await screen.findByRole('button', { name: 'Rời nhóm' }));
    expect(leaveGroup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Có, rời nhóm' }));
    await waitFor(() => expect(leaveGroup).toHaveBeenCalledWith(ids.c1, undefined));
    await waitFor(() => expect(onLeft).toHaveBeenCalled());
  });

  it('chủ nhóm: bắt buộc chọn người kế vị mới rời được', async () => {
    const leaveGroup = vi.fn(async () => undefined);
    info(groupConv({ myRole: 'owner' }), { leaveGroup });
    fireEvent.click(await screen.findByRole('button', { name: 'Rời nhóm' }));
    const ok = screen.getByRole('button', { name: 'Có, rời nhóm' }) as HTMLButtonElement;
    expect(ok.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Người kế nhiệm'), { target: { value: ids.u2 } });
    expect(ok.disabled).toBe(false);
    fireEvent.click(ok);
    await waitFor(() => expect(leaveGroup).toHaveBeenCalledWith(ids.c1, ids.u2));
  });
});

describe('Nhóm lớn: thông báo', () => {
  it('nhóm ≥ 200 người tắt thông báo sẵn: hiện ghi chú, bật lại được', async () => {
    const muteConversation = vi.fn(async () => undefined);
    info(groupConv({ memberCount: 250, muted: true, myRole: 'member' }), { muteConversation });
    await screen.findByText(/Nhóm lớn.*thông báo tắt sẵn/);
    fireEvent.click(screen.getByRole('button', { name: 'Bật thông báo' }));
    await waitFor(() => expect(muteConversation).toHaveBeenCalledWith(ids.c1, null));
  });
});

describe('Danh sách thành viên lớn', () => {
  it('phân trang: tải trang đầu, "Xem thêm" nối thêm bằng cursor', async () => {
    const page1 = Array.from({ length: 3 }, (_, i) => ({ ...members[2]!, id: `a${i}000000-0000-4000-8000-000000000000`, displayName: `P${i}` }));
    const listGroupMembers = vi.fn(async (_c: string, cursor?: string) =>
      cursor ? { members: [{ ...members[2]!, id: ids.u3, displayName: 'Cuối' }], nextCursor: null } : { members: page1, nextCursor: 'c1' }
    );
    info(groupConv({ myRole: 'member', memberCount: 4 }), { listGroupMembers });
    await screen.findByText('P0');
    expect(screen.queryByText('Cuối')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Xem thêm' }));
    await screen.findByText('Cuối');
    expect(listGroupMembers).toHaveBeenLastCalledWith(ids.c1, 'c1');
    expect(screen.queryByRole('button', { name: 'Xem thêm' })).toBeNull();
  });
});

describe('Đã xem bởi', () => {
  it('tải lười khi bấm: không gọi API trước khi bấm', async () => {
    const listGroupReaders = vi.fn(async () => ({ count: 2, readers: [{ id: ids.u2, displayName: 'Lan' }, { id: ids.u3, displayName: 'Tom' }], nextCursor: null }));
    const f = fakeClient({ listGroupReaders });
    render(<ReadBy client={f.client} cid={ids.c1} seq={5} />);
    expect(listGroupReaders).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Ai đã xem?' }));
    await screen.findByText('Đã xem bởi 2');
    expect(listGroupReaders).toHaveBeenCalledWith(ids.c1, 5, undefined);
    expect(screen.getByText('Lan')).toBeTruthy();
  });
});

describe('Tin hệ thống vi/en', () => {
  const names = new Map([[ids.u1, 'Minh'], [ids.u2, 'Lan']]);
  const as = (lang: 'vi' | 'en') => {
    learnerStore.getState().setPreferences({ uiLanguage: lang });
    return gMsg;
  };
  it('dựng đúng chữ theo ngôn ngữ từ system_event', () => {
    const ev = { type: 'member_added', userId: ids.u2, byUserId: ids.u1 } as const;
    expect(systemText(ev, names, as('vi'))).toBe('Minh đã thêm Lan vào nhóm');
    expect(systemText(ev, names, as('en'))).toBe('Minh added Lan to the group');
    const ren = { type: 'title_changed', byUserId: ids.u1, title: 'Lớp mới' } as const;
    expect(systemText(ren, names, as('vi'))).toBe('Minh đã đổi tên nhóm thành “Lớp mới”');
    expect(systemText({ type: 'member_left', userId: ids.u2 }, names, as('en'))).toBe('Lan left the group');
    expect(systemText({ type: 'member_left', userId: ids.u3 }, names, as('vi'))).toBe('Một thành viên đã rời nhóm');
  });
});

const chat = (c: Conversation, over: Partial<SocialRest> = {}) => {
  const f = fakeClient({
    me: async () => eligibleMe as never,
    listConversations: async () => ({ conversations: [c], nextCursor: null }),
    listMessages: async () => ({
      messages: [
        msg(1, { sender: undefined, kind: 'system', body: undefined, system: { type: 'group_created', byUserId: ids.u1 } }),
        msg(2, { mine: true, sender: undefined })
      ],
      hasMore: false
    }),
    listGroupMembers: async () => ({ members, nextCursor: null }),
    ...over
  });
  render(
    <MemoryRouter initialEntries={[`/tin-nhan/${ids.c1}`]}>
      <Routes>
        <Route path="/tin-nhan/:id" element={<ChatScreen client={f.client} conversationId={ids.c1} />} />
        <Route path="/tin-nhan" element={<p>DANH SÁCH</p>} />
      </Routes>
    </MemoryRouter>
  );
  return f;
};

describe('Màn trò chuyện nhóm', () => {
  it('dựng tin hệ thống bằng tên thành viên; mở thông tin nhóm từ tiêu đề', async () => {
    chat(groupConv());
    await screen.findByText('Minh đã tạo nhóm');
    fireEvent.click(await screen.findByRole('button', { name: 'Thông tin nhóm' }));
    await screen.findByRole('button', { name: 'Thêm thành viên' });
  });

  it('nhóm ≤ 50: hiện "đang gõ" theo tên; nhóm > 50 thì KHÔNG hiện từng người', async () => {
    const small = chat(groupConv({ memberCount: 10 }));
    await screen.findByText('Minh đã tạo nhóm');
    await screen.findByRole('button', { name: 'Thông tin nhóm' });
    act(() => small.push({ t: 'typing', cid: ids.c1, userId: ids.u2 }));
    await screen.findByText('Lan đang gõ…');
    cleanup();
    const big = chat(groupConv({ memberCount: 80 }));
    await screen.findByText('Minh đã tạo nhóm');
    await screen.findByRole('button', { name: 'Thông tin nhóm' });
    act(() => big.push({ t: 'typing', cid: ids.c1, userId: ids.u2 }));
    expect(screen.queryByText(/đang gõ/)).toBeNull();
  });

  it('nhóm lớn: tin của mình có "Ai đã xem?" (tải lười)', async () => {
    chat(groupConv({ memberCount: 80 }));
    await screen.findByRole('button', { name: 'Ai đã xem?' });
  });

  it('chat 1-1 không có nút thông tin nhóm', async () => {
    chat(conv({ id: ids.c1 }));
    await screen.findByText('Minh');
    expect(screen.queryByRole('button', { name: 'Thông tin nhóm' })).toBeNull();
  });
});

describe('Danh sách: nhóm', () => {
  it('có nút Tạo nhóm; dòng nhóm hiện số thành viên; tin hệ thống không bị ghi "đã thu hồi"', async () => {
    const f = fakeClient({
      me: async () => eligibleMe as never,
      listConversations: async () => ({
        conversations: [groupConv({ lastMessage: { seq: 3, kind: 'system', createdAt: '2026-11-26T09:00:00.000Z' } })],
        nextCursor: null
      })
    });
    render(
      <MemoryRouter>
        <ChatListScreen client={f.client} />
      </MemoryRouter>
    );
    const row = await screen.findByText('Lớp tối');
    expect(within(row.closest('li')!).getByText(/3 thành viên/)).toBeTruthy();
    expect(screen.queryByText('Đã thu hồi một tin nhắn')).toBeNull();
    expect(screen.getByRole('link', { name: 'Tạo nhóm' }).getAttribute('href')).toBe('/tin-nhan/moi');
  });
});
