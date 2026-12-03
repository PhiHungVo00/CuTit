import { describe, expect, it, vi } from 'vitest';
import { adaptSocialClient, type AdapterDeps } from './adapter';

function setup() {
  const calls: unknown[][] = [];
  const rest = new Proxy({} as Record<string, unknown>, {
    get: (cache, name: string) =>
      (cache[name] ??= vi.fn(async (...a: unknown[]) => {
        calls.push([name, ...a]);
        if (name === 'listFriends') return { displayName: 'Tôi', friends: [{ id: 'f1', displayName: 'Lan', since: 'x' }] };
        if (name === 'acceptInvite') return { id: 'f1', displayName: 'Lan' };
        if (name === 'attachmentUrl') return { url: '/v1/chat/blob?k=a&sig=b', expiresAt: 'later' };
        if (name === 'uploadAttachment') return { attachmentId: 'att' };
        return { ok: name };
      }))
  });
  const realtime = { close: vi.fn(), connect: vi.fn() };
  let userChange: (() => void) | undefined;
  const client = adaptSocialClient({
    rest: rest as unknown as AdapterDeps['rest'],
    realtime: realtime as unknown as AdapterDeps['realtime'],
    baseUrl: () => 'https://gw.example',
    onUserChange: (cb) => void (userChange = cb)
  });
  return { client, calls, realtime, userChange: () => userChange?.() };
}

describe('bộ chuyển client mạng xã hội', () => {
  it('đổi tên hàm sang giao diện của mfe-social', async () => {
    const s = setup();
    const r = s.client.rest;
    await r.me();
    await r.recall('m1');
    await r.restore('m1');
    await r.createFriendRequest('lan');
    await r.respondFriendRequest('q1', true);
    await r.respondFriendRequest('q2', false);
    expect(s.calls.map((c) => c.slice(0, 2))).toEqual([
      ['getSocialMe'],
      ['recallMessage', 'm1'],
      ['restoreMessage', 'm1'],
      ['sendFriendRequest', 'lan'],
      ['acceptFriendRequest', 'q1'],
      ['declineFriendRequest', 'q2']
    ]);
  });

  it('bạn bè, mã mời đúng hình dạng màn cần', async () => {
    const s = setup();
    expect((await s.client.rest.listFriends()).friends).toEqual([expect.objectContaining({ id: 'f1', displayName: 'Lan' })]);
    expect(await s.client.rest.acceptInvite('ABCD-EFGH')).toEqual({ friend: { displayName: 'Lan' } });
  });

  it('tải tệp: suy loại từ blob, giữ meta đúng chỗ', async () => {
    const s = setup();
    const img = new Blob(['x'], { type: 'image/webp' });
    const voice = new Blob(['x'], { type: 'audio/webm' });
    await s.client.rest.uploadAttachment('c1', img, { width: 10 });
    await s.client.rest.uploadAttachment('c1', voice);
    expect(s.calls[0]).toEqual(['uploadAttachment', 'c1', img, 'image', undefined, { width: 10 }]);
    expect(s.calls[1]).toEqual(['uploadAttachment', 'c1', voice, 'voice', undefined, undefined]);
  });

  it('URL tệp tương đối của Gateway được ghép địa chỉ Gateway (app không cùng origin)', async () => {
    const s = setup();
    expect((await s.client.rest.getAttachmentUrl('a1')).url).toBe('https://gw.example/v1/chat/blob?k=a&sig=b');
  });

  it('các hàm cùng tên chuyển thẳng', async () => {
    const s = setup();
    await s.client.rest.startCall({ conversationId: 'c', kind: 'voice' });
    await s.client.rest.leaveCall('x');
    expect(s.calls.map((c) => c[0])).toEqual(['startCall', 'leaveCall']);
  });

  it('đổi/kết thúc phiên: đóng WebSocket đang xác thực bằng người cũ', () => {
    const s = setup();
    s.userChange();
    expect(s.realtime.close).toHaveBeenCalledTimes(1);
  });
});
