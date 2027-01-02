import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { learnerStore } from '@vietlearning/state';
import { CU_CAST } from '@vietlearning/ui/cu';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';
import './Search';
import { FRIENDS_CHANGED_EVENT } from './Discovery';
import { FindFriendScreen } from './FindFriend';
import { InviteScreen } from './Invite';
import { eligibleMe, fakeClient, ids } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

const found = (n: number, over: Partial<FriendSearchResult> = {}): FriendSearchResult => ({
  id: String(n).padStart(32, '0'),
  displayName: `Người ${n}`,
  relation: 'none',
  refId: null,
  mutualFriends: 0,
  mutualNames: [],
  sharedGroup: null,
  ...over
});
const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const row = (name: string) => within(screen.getByRole('heading', { name }).closest('li')!);
const failSearch = async () => Promise.reject({ status: 404, code: 'search_disabled' });

const find = (over: Partial<SocialRest> = {}) => {
  const f = fakeClient({ me: async () => eligibleMe as never, ...over });
  render(
    <MemoryRouter>
      <FindFriendScreen client={f.client} />
    </MemoryRouter>
  );
  return f;
};
afterEach(() => {
  cleanup();
  learnerStore.getState().reset();
});

describe('Tìm bạn bằng handle', () => {
  it.each([['vi', 'Thêm bạn'], ['en', 'Add a friend']] as const)('chỉ hiện một tiêu đề chính (%s)', async (uiLanguage, title) => {
    learnerStore.getState().setPreferences({ uiLanguage });
    find();
    const name = new RegExp(`^${title}$`);
    expect(await screen.findByRole('heading', { name })).toBeTruthy();
    expect(screen.getAllByRole('heading', { name }).map((h) => h.tagName)).toEqual(['H1']);
  });

  it('chỉ trang trí Mai trên thanh Thêm bạn, không thêm nhãn cho trình đọc màn hình', async () => {
    find();
    await screen.findByLabelText('Tìm bạn');
    const header = screen.getByRole('heading', { name: 'Thêm bạn' }).closest('header');
    const art = header?.querySelector('img');
    expect(art?.getAttribute('src')).toBe(CU_CAST.mai);
    expect(art?.getAttribute('alt')).toBe('');
  });

  it('nhập handle (chuẩn hóa chữ thường, bỏ @) ⇒ gửi lời mời khi tìm không dùng được', async () => {
    const create = vi.fn(async () => ({ status: 'pending' as const }));
    find({ createFriendRequest: create, searchPeople: failSearch });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: ' @Thu_Ha ' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(create).toHaveBeenCalledWith('thu_ha'));
    expect((await screen.findByRole('status')).textContent).toContain('Đã gửi lời mời');
  });

  it('handle_not_found hiện MỘT câu trung tính; tên sai định dạng không gọi server', async () => {
    const create = vi.fn().mockRejectedValue({ status: 404, code: 'handle_not_found' });
    find({ createFriendRequest: create, searchPeople: failSearch });
    const input = await screen.findByLabelText('Tìm bạn');
    fireEvent.change(input, { target: { value: 'ab' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Chưa đúng dạng');
    expect(create).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'nguoi.la' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Không tìm thấy. Kiểm tra lại tên hoặc xin bạn một mã mới.'));
  });

  it('hết lượt lời mời trong ngày ⇒ câu riêng', async () => {
    find({ createFriendRequest: async () => Promise.reject({ status: 429, code: 'request_limit' }), searchPeople: failSearch });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: 'abc' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('ngày mai');
  });

  it('bên kia cũng vừa mời mình ⇒ báo đã là bạn, không báo "đã gửi lời mời"', async () => {
    find({ createFriendRequest: async () => ({ status: 'accepted' }), searchPeople: failSearch });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: 'thu_ha' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('status')).textContent).toContain('Hai bạn đã là bạn rồi');
  });

  it('hiện tên bạn bè của mình để gửi cho người khác; nhãn ô tìm chỉ cho trình đọc màn hình; giải thích link rút gọn', async () => {
    find();
    const mine = await screen.findByText(`Tên bạn bè của bạn: ${eligibleMe.handle}`);
    expect(mine).toBeTruthy();
    expect(screen.getByLabelText('Tìm bạn').previousElementSibling?.className).toContain('sr-only');
    expect(screen.getByText('Link dùng một lần, trong 48 giờ.')).toBeTruthy();
    const copy = screen.getByRole('button', { name: 'Chép' });
    expect(parseInt(copy.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
    expect(copy.getAttribute('style')).toMatch(/border:\s*0/);
  });

  it.each([['ABCD-2345'], ['https://app.becutit.me/moi/ABCD2345']])('một ô nhận cả mã mời: %s ⇒ không tự nhận, bấm mới kết bạn', async (typed) => {
    const accept = vi.fn(async () => ({ friend: { displayName: 'Minh' } }));
    const create = vi.fn();
    const searchPeople = vi.fn();
    find({ acceptInvite: accept, createFriendRequest: create, searchPeople });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: typed } });
    expect(accept).not.toHaveBeenCalled();
    expect(searchPeople).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã kết bạn với Minh!');
    expect(accept).toHaveBeenCalledWith('ABCD2345');
    expect(create).not.toHaveBeenCalled();
  });

  it.each([['abcd 2345'], ['ABCD2345']])('%s có thể là tên hay mã: tìm tên trước, không thấy ai mới hiện nút', async (typed) => {
    const accept = vi.fn(async () => ({ friend: { displayName: 'Minh' } }));
    const searchPeople = vi.fn(async () => ({ results: [] }));
    find({ acceptInvite: accept, searchPeople, createFriendRequest: async () => Promise.reject({ status: 404, code: 'handle_not_found' }) });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: typed } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã kết bạn với Minh!');
    expect(searchPeople).toHaveBeenCalled();
    expect(accept).toHaveBeenCalledWith('ABCD2345');
  });

  it('mã gõ liền trông như một tên: tìm tên trước, không có ai thì thử như mã; cả hai đều sai vẫn một câu trung tính', async () => {
    const accept = vi.fn().mockResolvedValueOnce({ friend: { displayName: 'Minh' } }).mockRejectedValue({ status: 404, code: 'invite_invalid' });
    find({ acceptInvite: accept, searchPeople: failSearch, createFriendRequest: async () => Promise.reject({ status: 404, code: 'handle_not_found' }) });
    const input = await screen.findByLabelText('Tìm bạn');
    fireEvent.change(input, { target: { value: 'abcd2345' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã kết bạn với Minh!');
    fireEvent.change(input, { target: { value: 'nguoila1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Không tìm thấy');
  });

  it('gửi link mời: máy không chia sẻ được cũng không chép được thì hiện mã để đọc', async () => {
    find({ myInvite: async () => ({ code: 'WXYZ-2345' }) });
    fireEvent.click(await screen.findByRole('button', { name: 'Gửi link mời' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đọc mã này cho bạn: WXYZ-2345');
  });

  it('khách ⇒ lời mời tạo tài khoản thay vì ô tìm bạn', async () => {
    find({ me: async () => ({ ...eligibleMe, ineligible: 'guest' }) as never });
    expect(await screen.findByRole('link', { name: 'Tạo tài khoản' })).toBeTruthy();
    expect(screen.queryByLabelText('Tìm bạn')).toBeNull();
  });
});

describe('Tìm bạn một ô', () => {
  it('thứ tự Thêm bạn: ô tìm lên đầu, thẻ Gửi link mời, nhập mã/dán link, tên của bạn + Chép, Ai tìm được mình, rồi lời mời/gợi ý; Enter khi đang tìm không tự gửi lời mời', async () => {
    const create = vi.fn();
    const accept = vi.fn();
    find({
      me: async () => ({ ...eligibleMe, settings: { ...eligibleMe.settings, suggestible: true } }) as never,
      createFriendRequest: create,
      acceptInvite: accept,
      listFriendRequests: async () => ({ requests: [{ id: ids.c1, from: { displayName: 'Hoa' }, createdAt: '2026-12-29T09:00:00.000Z' }] }),
      listFriendSuggestions: async () => ({ suggestions: [{ id: String(2).padStart(32, '0'), displayName: 'Bình', mutualFriends: 1, sharedGroup: null }] }),
      searchPeople: async () => ({ results: [found(1, { displayName: 'An', mutualFriends: 1, mutualNames: ['Mai'], sharedGroup: 'Lớp tối' })] })
    });
    const box = await screen.findByLabelText('Tìm bạn');
    const inviteBtn = screen.getByRole('button', { name: 'Gửi link mời' });
    const codeInput = screen.getByLabelText('Nhập mã hoặc dán link');
    const mine = screen.getByText(`Tên bạn bè của bạn: ${eligibleMe.handle}`);
    const privacy = screen.getByText('Ai tìm được mình?');
    const reqHeading = await screen.findByRole('heading', { name: /Lời mời kết bạn/ });
    const suggHeading = await screen.findByRole('heading', { name: 'Những người bạn có thể biết' });
    const order = [box, inviteBtn, codeInput, mine, privacy, reqHeading, suggHeading];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect((privacy.closest('details') as HTMLDetailsElement).open).toBe(false);
    expect(screen.queryByRole('button', { name: 'Kết bạn' })).toBeNull();
    fireEvent.change(box, { target: { value: 'an' } });
    fireEvent.submit(box.closest('form')!);
    expect(create).not.toHaveBeenCalled();
    expect(accept).not.toHaveBeenCalled();
    expect(await screen.findByRole('heading', { name: 'An' })).toBeTruthy();
    expect(screen.getByText('Mai là bạn chung · Cùng nhóm Lớp tối')).toBeTruthy();
  });

  it('ô nhập mã/dán link riêng gọi acceptInvite khi bấm Dùng mã', async () => {
    const accept = vi.fn(async () => ({ friend: { displayName: 'Minh' } }));
    find({ acceptInvite: accept });
    const codeInput = await screen.findByLabelText('Nhập mã hoặc dán link');
    fireEvent.change(codeInput, { target: { value: 'https://app.becutit.me/moi/wxyz-2345' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dùng mã' }));
    expect((await screen.findByRole('status')).textContent).toBe('Đã kết bạn với Minh!');
    expect(accept).toHaveBeenCalledWith('WXYZ2345');
  });

  it('phản hồi cũ không đè phản hồi mới và hủy yêu cầu cũ bằng AbortController', async () => {
    const p1 = deferred<{ results: FriendSearchResult[] }>();
    const p2 = deferred<{ results: FriendSearchResult[] }>();
    const searchPeople = vi.fn().mockReturnValueOnce(p1.promise).mockReturnValueOnce(p2.promise);
    find({ searchPeople });
    const box = await screen.findByLabelText('Tìm bạn');
    fireEvent.change(box, { target: { value: 'an' } });
    await waitFor(() => expect(searchPeople).toHaveBeenCalledTimes(1));
    expect(searchPeople).toHaveBeenLastCalledWith('an', expect.any(AbortSignal));
    const signal1 = searchPeople.mock.calls[0][1] as AbortSignal;
    fireEvent.change(box, { target: { value: 'binh' } });
    expect(signal1.aborted).toBe(true);
    await waitFor(() => expect(searchPeople).toHaveBeenCalledTimes(2));
    expect(searchPeople).toHaveBeenLastCalledWith('binh', expect.any(AbortSignal));
    p2.resolve({ results: [found(2, { displayName: 'Bình' })] });
    expect(await screen.findByRole('heading', { name: 'Bình' })).toBeTruthy();
    p1.resolve({ results: [found(1, { displayName: 'An cũ' })] });
    await Promise.resolve();
    await Promise.resolve();
    expect(screen.getByRole('heading', { name: 'Bình' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'An cũ' })).toBeNull();
  });

  it('bấm Kết bạn gọi inviteFound đúng id và q; chạm hai lần chỉ gửi một; accepted báo tải lại bạn', async () => {
    const changed = vi.fn();
    window.addEventListener(FRIENDS_CHANGED_EVENT, changed);
    const inviteFound = vi
      .fn()
      .mockResolvedValueOnce({ status: 'pending' as const, requestId: ids.c2 })
      .mockResolvedValueOnce({ status: 'accepted' as const });
    const cancelFriendRequest = vi.fn(async () => undefined);
    const respondFriendRequest = vi.fn(async () => ids.c3);
    find({
      inviteFound,
      cancelFriendRequest,
      respondFriendRequest,
      searchPeople: async () => ({
        results: [
          found(1, { displayName: 'Minh Một', relation: 'none' }),
          found(2, { displayName: 'Minh Hai', relation: 'none' }),
          found(3, { displayName: 'Minh Bạn', relation: 'friend', refId: ids.f1 }),
          found(4, { displayName: 'Minh Đã Gửi', relation: 'sent', refId: ids.c1 }),
          found(5, { displayName: 'Minh Mời', relation: 'received', refId: ids.f2 })
        ]
      })
    });
    const box = await screen.findByLabelText('Tìm bạn');
    fireEvent.change(box, { target: { value: 'minh' } });
    await screen.findByRole('heading', { name: 'Minh Một' });

    const btn1 = row('Minh Một').getByRole('button', { name: 'Kết bạn' });
    fireEvent.click(btn1);
    fireEvent.click(btn1);
    expect((await row('Minh Một').findByRole('status')).textContent).toBe('Đã gửi lời mời');
    expect(inviteFound).toHaveBeenCalledTimes(1);
    expect(inviteFound).toHaveBeenCalledWith(found(1).id, 'minh');

    fireEvent.click(row('Minh Hai').getByRole('button', { name: 'Kết bạn' }));
    expect((await row('Minh Hai').findByRole('status')).textContent).toBe('Đã là bạn');
    expect(inviteFound).toHaveBeenCalledWith(found(2).id, 'minh');
    expect(changed).toHaveBeenCalledTimes(1);

    expect(row('Minh Bạn').getByText('Bạn bè')).toBeTruthy();
    expect(row('Minh Bạn').getByRole('link', { name: 'Nhắn tin' }).getAttribute('href')).toBe(`/tin-nhan/ban-be/${ids.f1}`);

    expect(row('Minh Đã Gửi').getByRole('status').textContent).toBe('Đã gửi lời mời');
    const cancelBtn = row('Minh Đã Gửi').getByRole('button', { name: 'Hủy lời mời' });
    expect(cancelBtn.textContent).toBe('Hủy lời mời');
    expect(cancelBtn.className).toContain('quiet');
    expect(parseInt(cancelBtn.style.minHeight, 10)).toBeGreaterThanOrEqual(44);
    expect(row('Minh Đã Gửi').getByRole('heading', { name: 'Minh Đã Gửi' }).closest('li')!.querySelector('.avatar')!.getAttribute('style')).toContain('width: 44px');
    fireEvent.click(cancelBtn);
    expect(await row('Minh Đã Gửi').findByRole('button', { name: 'Kết bạn' })).toBeTruthy();
    expect(cancelFriendRequest).toHaveBeenCalledWith(ids.c1);

    fireEvent.click(row('Minh Mời').getByRole('button', { name: 'Chấp nhận' }));
    expect((await row('Minh Mời').findByRole('status')).textContent).toBe('Đã là bạn');
    expect(respondFriendRequest).toHaveBeenCalledWith(ids.f2, true);
    expect(changed).toHaveBeenCalledTimes(2);
    window.removeEventListener(FRIENDS_CHANGED_EVENT, changed);
  });

  it('không có kết quả hiện đúng câu hướng dẫn; lỗi searchPeople không hiện lỗi và mở lại nút gửi @tên', async () => {
    find({ searchPeople: async () => ({ results: [] }) });
    const box = await screen.findByLabelText('Tìm bạn');
    fireEvent.change(box, { target: { value: 'khongco' } });
    expect(await screen.findByText('Không thấy ai tên này. Người chưa quen chỉ hiện khi họ bật tìm theo tên. Bạn có thể gửi link mời.')).toBeTruthy();
    cleanup();
    const create = vi.fn(async () => ({ status: 'pending' as const }));
    find({ searchPeople: failSearch, createFriendRequest: create });
    fireEvent.change(await screen.findByLabelText('Tìm bạn'), { target: { value: '@lan_anh' } });
    const submitBtn = await screen.findByRole('button', { name: 'Kết bạn' });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(submitBtn);
    await waitFor(() => expect(create).toHaveBeenCalledWith('lan_anh'));
  });

  it('công tắc Cho người khác tìm mình theo tên: nằm trong hàng gập Ai tìm được mình? (mặc định đóng), lỗi đổi trả về cũ, lỗi đọc thì ẩn', async () => {
    const setFindableByName = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('mạng'));
    find({ getSearchSetting: async () => ({ findableByName: true }), setFindableByName });
    const label = await screen.findByText('Ai tìm được mình?');
    const summary = label.closest('summary');
    const details = label.closest('details') as HTMLDetailsElement;
    await waitFor(() => expect(details.style.display).not.toBe('none'));
    expect(details.open).toBe(false);
    expect(summary?.tagName).toBe('SUMMARY');
    expect(summary?.parentElement).toBe(details);
    details.open = true;
    const sw = (await screen.findByRole('switch', { name: 'Cho người khác tìm mình theo tên' })) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    fireEvent.click(sw);
    await waitFor(() => expect(sw.disabled).toBe(false));
    expect(setFindableByName).toHaveBeenLastCalledWith(false);
    expect(sw.checked).toBe(false);
    fireEvent.click(sw);
    expect((await screen.findByRole('alert')).textContent).toContain('Chưa lưu được');
    expect(sw.checked).toBe(false);
    cleanup();
    const getSearchSetting = vi.fn(async () => Promise.reject({ status: 404 }));
    find({ getSearchSetting });
    await screen.findByLabelText('Tìm bạn');
    await waitFor(() => expect(getSearchSetting).toHaveBeenCalled());
    await Promise.resolve();
    expect(screen.queryByRole('switch', { name: 'Cho người khác tìm mình theo tên' })).toBeNull();
    expect((screen.getByText('Ai tìm được mình?').closest('details') as HTMLDetailsElement).style.display).toBe('none');
  });
});

describe('Nhập mã mời (/moi/:code)', () => {
  const invite = (client: ReturnType<typeof fakeClient>['client'], code?: string) =>
    render(
      <MemoryRouter>
        <InviteScreen client={client} code={code} />
      </MemoryRouter>
    );

  it('điền sẵn mã từ link; kết bạn xong ⇒ Cu Tít khen + về Bạn bè (không cần đủ điều kiện chat)', async () => {
    const accept = vi.fn(async () => ({ friend: { displayName: 'Minh' } }));
    invite(fakeClient({ acceptInvite: accept }).client, 'abcd2345');
    expect((screen.getByLabelText('Mã mời của bạn bè') as HTMLInputElement).value).toBe('ABCD2345');
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(accept).toHaveBeenCalledWith('ABCD2345'));
    expect(await screen.findByText('Đã kết bạn với Minh!')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Về màn Bạn bè' }).getAttribute('href')).toBe('/ban-be');
  });

  it('mã sai/hết hạn/của mình ⇒ câu riêng; mã sai định dạng không gọi server', async () => {
    const accept = vi.fn().mockRejectedValue({ status: 400, code: 'invite_invalid' });
    invite(fakeClient({ acceptInvite: accept }).client);
    const input = screen.getByLabelText('Mã mời của bạn bè');
    fireEvent.change(input, { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect((await screen.findByRole('alert')).textContent).toContain('Mã không đúng');
    expect(accept).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: 'ZZZZ2222' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(accept).toHaveBeenCalled());
    accept.mockRejectedValue({ status: 400, code: 'self_invite' });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('của chính bạn'));
  });

  it('chưa có tên hiển thị ⇒ hỏi tên ngay tại màn, giữ nguyên mã rồi kết bạn', async () => {
    let named = false;
    const setDisplayName = vi.fn(async () => void (named = true));
    const accept = vi.fn(async () => (named ? { friend: { displayName: 'Minh' } } : Promise.reject({ status: 409, code: 'display_name_required' })));
    invite(fakeClient({ acceptInvite: accept, setDisplayName }).client, 'ABCD2345');
    expect(screen.queryByLabelText('Tên hiển thị của bạn')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    fireEvent.change(await screen.findByLabelText('Tên hiển thị của bạn'), { target: { value: ' An ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kết bạn' }));
    expect(await screen.findByText('Đã kết bạn với Minh!')).toBeTruthy();
    expect(setDisplayName).toHaveBeenCalledWith('An');
    expect(accept).toHaveBeenLastCalledWith('ABCD2345');
  });
});
