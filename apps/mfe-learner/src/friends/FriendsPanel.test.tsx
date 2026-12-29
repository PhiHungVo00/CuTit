import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import type { FriendQuest, FriendsResponse } from '@vietlearning/contracts/api';
import { FriendsPanel, type FriendsApi } from './FriendsPanel';

beforeEach(() => learnerStore.getState().setPreferences({ uiLanguage: 'vi' }));
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

const err = (status: number, code: string) => Object.assign(new Error(code), { status, code, kind: status === 429 ? 'quota' : 'server' });

const quest = (over: Partial<FriendQuest['quest']> = {}): FriendQuest => ({
  id: '11111111-1111-4111-8111-111111111111',
  displayName: 'Tom',
  since: '2026-11-01T00:00:00.000Z',
  quest: {
    weekStart: '2026-11-16',
    weekEnd: '2026-11-22',
    goalMinutes: 60,
    totalMinutes: 35,
    completed: false,
    members: [
      { displayName: 'Lan', minutes: 20, me: true },
      { displayName: 'Tom', minutes: 15, me: false }
    ],
    streakWeeks: 0,
    ...over
  }
});

function fakeApi(state: Partial<FriendsResponse> = {}, over: Partial<FriendsApi> = {}) {
  const data: FriendsResponse = { displayName: 'Lan', invite: null, maxFriends: 5, friends: [], ...state };
  const api: FriendsApi = {
    list: vi.fn(async () => structuredClone(data)),
    invite: vi.fn(async () => (data.invite = { code: 'ABCD-EFGH', expiresAt: '2026-11-20T10:00:00.000Z' })),
    accept: vi.fn(async () => {
      const q = quest();
      data.friends.push(q);
      return q;
    }),
    setGoal: vi.fn(async (_id: string, goal: number) => {
      data.friends[0].quest.goalMinutes = goal;
      return data.friends[0];
    }),
    remove: vi.fn(async () => void data.friends.splice(0, 1)),
    ...over
  };
  return api;
}

describe('FriendsPanel (GĐ4c bạn học hợp tác)', () => {
  it('chưa có tên: dẫn tới Hồ sơ, không mở form đổi tên hoặc mã mời trong Bạn bè', async () => {
    const api = fakeApi({ displayName: null });
    render(<MemoryRouter><FriendsPanel api={api} /></MemoryRouter>);
    expect((await screen.findByRole('link', { name: 'Mở Hồ sơ để đặt tên' })).getAttribute('href')).toBe('/ho-so/ten-hien-thi');
    expect(screen.queryByLabelText('Tên hiển thị cho bạn bè')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Tạo mã mời' })).toBeNull();
  });

  it('tạo mã mời rồi nhập mã của bạn => thấy nhiệm vụ chung dạng “chúng ta”, mình đứng trước', async () => {
    const api = fakeApi();
    render(<FriendsPanel api={api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tạo mã mời' }));
    expect((await screen.findByTestId('friend-invite-code')).textContent).toBe('ABCD-EFGH');

    fireEvent.change(screen.getByLabelText('Mã mời của bạn bè'), { target: { value: 'wxyz-1234' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect(await screen.findByText('✓ Đã kết bạn với Tom!')).toBeTruthy();
    expect(api.accept).toHaveBeenCalledWith('wxyz-1234', expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(screen.getByText('Chúng ta: 35/60 phút tuần này')).toBeTruthy();
    expect(screen.getByText('Còn 25 phút nữa là cả hai cùng đạt.')).toBeTruthy();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toEqual(['Bạn: 20 phút', 'Tom: 15 phút']);
  });

  it('gửi link mời: có bảng chia sẻ của máy thì mở, không có thì chép link', async () => {
    const share = vi.fn(async () => undefined);
    const writeText = vi.fn(async () => undefined);
    const link = `${location.origin}/moi/ABCD-EFGH`;
    // Gắn thẳng vào navigator của jsdom: thay cả đối tượng thì các getter như onLine ném lỗi ở thành phần đang chạy
    const define = (key: 'share' | 'clipboard', value: unknown) => Object.defineProperty(navigator, key, { value, configurable: true });
    define('share', share);
    define('clipboard', { writeText });
    try {
      render(<FriendsPanel api={fakeApi()} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Tạo mã mời' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Gửi link mời' }));
      await waitFor(() => expect(share).toHaveBeenCalledWith(expect.objectContaining({ url: link })));
      expect(writeText).not.toHaveBeenCalled();
      define('share', undefined);
      fireEvent.click(screen.getByRole('button', { name: 'Gửi link mời' }));
      expect(await screen.findByRole('button', { name: /Đã chép link/ })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith(link);
    } finally {
      Reflect.deleteProperty(navigator, 'share');
      Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('mã sai => câu báo lỗi rõ theo mã lỗi của Gateway', async () => {
    const api = fakeApi({}, { accept: vi.fn(async () => Promise.reject(err(404, 'invite_invalid'))) });
    render(<FriendsPanel api={api} />);
    fireEvent.change(await screen.findByLabelText('Mã mời của bạn bè'), { target: { value: 'ABCD-EFGH' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect(await screen.findByText(/Mã không đúng, đã dùng hoặc đã hết hạn/)).toBeTruthy();
  });

  it('đạt mục tiêu + streak; đổi mục tiêu; hủy kết bạn cần xác nhận', async () => {
    const api = fakeApi({ friends: [quest({ totalMinutes: 65, completed: true, streakWeeks: 3 })] });
    render(<FriendsPanel api={api} />);
    expect(await screen.findByText('🎉 Chúng ta đã đạt mục tiêu tuần!')).toBeTruthy();
    expect(screen.getByText('🔥 3 tuần liên tiếp cùng đạt')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Mục tiêu chung mỗi tuần'), { target: { value: '90' } });
    await waitFor(() => expect(api.setGoal).toHaveBeenCalledWith('11111111-1111-4111-8111-111111111111', 90, expect.any(String)));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Hủy kết bạn' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy kết bạn' }));
    expect(api.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Có, hủy kết bạn' }));
    await waitFor(() => expect(api.remove).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Chưa có bạn học/)).toBeTruthy();
  });

  it('đang hủy kết bạn: bấm hai lần chỉ gửi MỘT yêu cầu, mọi nút gây thay đổi bị khóa và có chỉ báo “Đang gửi…”', async () => {
    let finish!: () => void;
    const api = fakeApi({ friends: [quest()] });
    const realRemove = api.remove;
    api.remove = vi.fn((id: string) => new Promise<void>((ok) => (finish = () => void realRemove(id).then(ok))));
    render(<FriendsPanel api={api} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Hủy kết bạn' }));
    const yes = screen.getByRole('button', { name: 'Có, hủy kết bạn' });
    fireEvent.click(yes);
    fireEvent.click(yes);
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('button', { name: 'Đang gửi…' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('button', { name: 'Tạo mã mời' })).toHaveProperty('disabled', true);
    expect(screen.getByLabelText('Mục tiêu chung mỗi tuần')).toHaveProperty('disabled', true);
    finish();
    expect(await screen.findByText(/Chưa có bạn học/)).toBeTruthy();
    expect(api.remove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Tạo mã mời' })).toHaveProperty('disabled', false);
  });

  it('tạo mã mời: chạm hai lần liên tiếp chỉ tạo một mã', async () => {
    const api = fakeApi();
    render(<FriendsPanel api={api} />);
    const btn = await screen.findByRole('button', { name: 'Tạo mã mời' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(await screen.findByTestId('friend-invite-code')).toBeTruthy();
    expect(api.invite).toHaveBeenCalledTimes(1);
  });

  it('tên đã đặt: chỉ đọc, không có nút đổi tên, vẫn thấy hoạt động chung', async () => {
    render(<FriendsPanel api={fakeApi({ friends: [quest()] })} />);
    expect(await screen.findByText('Bạn là: Lan')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Đổi tên' })).toBeNull();
    expect(screen.queryByLabelText('Tên hiển thị cho bạn bè')).toBeNull();
    expect(screen.getByText('Chúng ta: 35/60 phút tuần này')).toBeTruthy();
  });

  it('tiếng Anh', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    render(<FriendsPanel api={fakeApi({ friends: [quest()] })} />);
    expect(await screen.findByText('Together: 35/60 minutes this week')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change name' })).toBeNull();
  });
});

describe('Trạng thái tải/lỗi có Cu Tít (P1-3)', () => {
  it('đang tải => Cu Tít suy nghĩ + chữ “Đang tải…”', () => {
    const api = fakeApi({}, { list: vi.fn(() => new Promise<FriendsResponse>(() => undefined)) });
    const { container } = render(<FriendsPanel api={api} />);
    expect(screen.getByText('Đang tải…')).toBeTruthy();
    expect(container.querySelector('img')!.getAttribute('src')).toContain('cutit-suy-nghi');
  });

  it('lỗi khác => Cu Tít buồn + Thử lại; mất mạng => Cu Tít ngủ', async () => {
    const api = fakeApi({}, { list: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { status: 500 }))) });
    const { container, unmount } = render(<FriendsPanel api={api} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy());
    expect(container.querySelector('img')!.getAttribute('src')).toContain('cutit-buon');
    unmount();
    const off = fakeApi({}, { list: vi.fn(async () => Promise.reject(Object.assign(new Error('x'), { kind: 'offline' }))) });
    const r2 = render(<FriendsPanel api={off} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Thử lại' })).toBeTruthy());
    expect(r2.container.querySelector('img')!.getAttribute('src')).toContain('cutit-ngu');
  });
});
