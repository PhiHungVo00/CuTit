import { describe, expect, it, vi } from 'vitest';
import { adaptSocialClient, type AdapterDeps } from './adapter';

function setup() {
  const calls: unknown[][] = [];
  const rest = new Proxy({} as Record<string, unknown>, {
    get: (cache, name: string) =>
      (cache[name] ??= vi.fn(async (...a: unknown[]) => {
        calls.push([name, ...a]);
        if (name === 'listFriends') return { displayName: 'Tôi', friends: [{ id: 'f1', displayName: 'Lan', since: 'x' }] };
        if (name === 'createInvite') return { code: 'MOI1-MOI1', expiresAt: 'x' };
        if (name === 'acceptFriendRequest') return { id: 'quan-he', displayName: 'Lan' };
        if (name === 'acceptInvite') return { id: 'f1', displayName: 'Lan' };
        if (name === 'attachmentUrl') return { url: '/v1/chat/blob?k=a&sig=b', expiresAt: 'later' };
        if (name === 'uploadAttachment') return { attachmentId: 'att' };
        return { ok: name };
      }))
  });
  const realtime = { close: vi.fn(), connect: vi.fn() };
  const outbox: AdapterDeps['outbox'] = {
    enqueue: vi.fn(),
    retry: vi.fn(),
    discard: vi.fn(),
    pending: vi.fn(),
    onChange: vi.fn(),
    onSent: vi.fn()
  };
  const client = adaptSocialClient({
    rest: rest as unknown as AdapterDeps['rest'],
    realtime: realtime as unknown as AdapterDeps['realtime'],
    outbox,
    baseUrl: () => 'https://gw.example'
  });
  return { client, calls, outbox };
}

describe('bộ chuyển client mạng xã hội', () => {
  it('đổi tên hàm sang giao diện của mfe-social', async () => {
    const s = setup();
    const r = s.client.rest;
    await r.me();
    await r.recall('m1');
    await r.restore('m1');
    await r.createFriendRequest('lan');
    expect(await r.respondFriendRequest('q1', true)).toBe('quan-he');
    expect(await r.respondFriendRequest('q2', false)).toBeUndefined();
    await r.cancelFriendRequest('q3');
    expect(s.calls.map((c) => c.slice(0, 2))).toEqual([
      ['getSocialMe'],
      ['recallMessage', 'm1'],
      ['restoreMessage', 'm1'],
      ['sendFriendRequest', 'lan'],
      ['acceptFriendRequest', 'q1'],
      ['declineFriendRequest', 'q2'],
      ['cancelFriendRequest', 'q3']
    ]);
  });

  it('bạn bè, mã mời đúng hình dạng màn cần', async () => {
    const s = setup();
    expect((await s.client.rest.listFriends()).friends).toEqual([expect.objectContaining({ id: 'f1', displayName: 'Lan' })]);
    expect(await s.client.rest.acceptInvite('ABCD-EFGH')).toEqual({ friend: { displayName: 'Lan' } });
  });

  it('mã mời của mình: đang có thì dùng lại, chưa có mới tạo', async () => {
    const s = setup();
    expect((await s.client.rest.myInvite()).code).toBe('MOI1-MOI1');
    const rest = { listFriends: async () => ({ invite: { code: 'DANG-DUNG' } }), createInvite: vi.fn() };
    const mine = adaptSocialClient({ outbox: s.outbox, rest: rest as unknown as AdapterDeps['rest'], realtime: {} as AdapterDeps['realtime'], baseUrl: () => '' });
    expect((await mine.rest.myInvite()).code).toBe('DANG-DUNG');
    expect(rest.createInvite).not.toHaveBeenCalled();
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

  it('tra đúng cuộc trò chuyện với tín hiệu hủy từ màn gọi, không đọc cả hộp thư', async () => {
    const s = setup();
    const { signal } = new AbortController();
    await s.client.rest.getConversation('c1', signal);
    expect(s.calls).toEqual([['getConversation', 'c1', signal]]);
  });

  it('các hàm cùng tên chuyển thẳng', async () => {
    const s = setup();
    await s.client.rest.startCall({ conversationId: 'c', kind: 'voice' });
    await s.client.rest.leaveCall('x');
    expect(s.calls.map((c) => c[0])).toEqual(['startCall', 'leaveCall']);
  });

  it('gợi ý kết bạn: đổi đúng hình cho cài đặt, còn lại chuyển thẳng', async () => {
    const s = setup();
    await s.client.rest.listFriendSuggestions();
    await s.client.rest.inviteSuggestion('g1');
    await s.client.rest.dismissSuggestion('g2');
    expect(await s.client.rest.setSuggestible(false)).toBeUndefined();
    await s.client.rest.setDisplayName('An');
    expect(s.calls).toEqual([['listFriendSuggestions'], ['inviteSuggestion', 'g1'], ['dismissSuggestion', 'g2'], ['updateSettings', { suggestible: false }], ['setDisplayName', 'An']]);
  });

  it('màn chat dùng hàng đợi do Host cấp', () => {
    const s = setup();
    expect(s.client.outbox).toBe(s.outbox);
  });
});
