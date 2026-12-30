import test from 'node:test';
import assert from 'node:assert/strict';
import { configureGateway, GatewayRequestError } from '../dist/index.js';
import { AUTH_STORAGE_KEY, createAuthSession } from '../dist/session.js';
import { createSocialRest } from '../dist/social/rest.js';
import { CID, U1, U2, msg, page, mid, cmid } from './social-helpers.mjs';

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
  configureGateway({ getToken: undefined, onUnauthorized: undefined });
});
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const noContent = () => new Response(null, { status: 204 });

function boot(handler) {
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), init });
    return handler(seen.length - 1, String(url), init);
  };
  configureGateway({ baseUrl: 'http://gw.test', timeoutMs: 500, getToken: async () => 'tok-abc' });
  return { seen, rest: createSocialRest() };
}

test('listMessages: query afterSeq/limit, Bearer qua phiên hiện có, kết quả qua Zod', async () => {
  const { seen, rest } = boot(() => json(page([msg(6), msg(7)])));
  const p = await rest.listMessages(CID, { afterSeq: 5, limit: 50 });
  assert.equal(seen[0].url, `http://gw.test/v1/chat/conversations/${CID}/messages?afterSeq=5&limit=50`);
  assert.equal(seen[0].init.headers.Authorization, 'Bearer tok-abc');
  assert.deepEqual(p.messages.map((m) => m.seq), [6, 7]);
});

test('listMessages: cả beforeSeq và afterSeq => từ chối trước khi gọi mạng', async () => {
  const { seen, rest } = boot(() => json(page([])));
  await assert.rejects(rest.listMessages(CID, { beforeSeq: 9, afterSeq: 5 }), (e) => e instanceof GatewayRequestError && e.kind === 'invalid-request');
  assert.equal(seen.length, 0);
});

test('phản hồi sai schema bị từ chối (kind contract), không đưa dữ liệu lệch lên giao diện', async () => {
  const { rest } = boot(() => json({ messages: [{ id: 'x', seq: 'một' }], hasMore: false }));
  await assert.rejects(rest.listMessages(CID, {}), (e) => e instanceof GatewayRequestError && e.kind === 'contract');
});

test('401 giữa phiên: làm mới rồi gửi lại ĐÚNG một lần', async () => {
  let n = 0;
  const { seen, rest } = boot(() => (++n === 1 ? json({ error: 'unauthorized' }, 401) : json(page([msg(1)]))));
  let refreshed = 0;
  configureGateway({
    onUnauthorized: async () => {
      refreshed++;
      return true;
    }
  });
  const p = await rest.listMessages(CID, {});
  assert.equal(refreshed, 1);
  assert.equal(seen.length, 2);
  assert.equal(p.messages.length, 1);
});

test('401 hai lần liên tiếp => lỗi unauthorized, không lặp vô hạn', async () => {
  const { seen, rest } = boot(() => json({ error: 'unauthorized' }, 401));
  configureGateway({ onUnauthorized: async () => true });
  await assert.rejects(rest.listMessages(CID, {}), (e) => e.kind === 'unauthorized');
  assert.equal(seen.length, 2);
});

test('đổi tài khoản trong lúc lấy token: request đã hủy không gửi với token mới', async () => {
  const { seen, rest } = boot(() => json({ id: mid(1), seq: 1, createdAt: '2026-11-26T01:00:00.000Z' }));
  const controller = new AbortController();
  configureGateway({ getToken: async () => {
    controller.abort();
    return 'token-tai-khoan-khac';
  } });
  await assert.rejects(rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: 'a' }, controller.signal), { name: 'AbortError' });
  assert.equal(seen.length, 0);
});

test('request cũ đã hủy nhận 401: không làm mới token của phiên mới', async () => {
  const controller = new AbortController();
  const { seen, rest } = boot(() => {
    controller.abort();
    return json({ error: 'unauthorized' }, 401);
  });
  let refreshed = 0;
  configureGateway({ onUnauthorized: async () => { refreshed++; return true; } });
  await assert.rejects(rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: 'a' }, controller.signal), { name: 'AbortError' });
  assert.equal(refreshed, 0);
  assert.equal(seen.length, 1);
});

const textMessage = { clientMsgId: cmid(1), kind: 'text', body: 'xin chào' };
const sentMessage = { id: mid(1), seq: 1, createdAt: '2026-11-26T01:00:00.000Z' };

function bootAccounts(handler) {
  const tokens = (userId, n) => ({
    userId,
    accessToken: `access-${userId}-${n}`,
    refreshToken: `refresh-${userId}-${n}`,
    expiresIn: 900
  });
  const store = new Map();
  function switchAccount(userId) {
    store.set(AUTH_STORAGE_KEY, JSON.stringify({ userId, kind: 'account', refreshToken: tokens(userId, 0).refreshToken }));
  }
  switchAccount(U1);
  const session = createAuthSession({ locks: null, storage: {
    get: async (key) => store.get(key) ?? null,
    set: async (key, value) => void store.set(key, value),
    remove: async (key) => void store.delete(key)
  } });
  const { seen } = boot((_, url, init) => handler({ tokens, switchAccount, session }, new URL(url).pathname, init));
  configureGateway({ getToken: () => session.getToken(), onUnauthorized: () => session.handleUnauthorized() });
  const scoped = (userId) => createSocialRest((rejectedToken) => session.getAccountToken(userId, rejectedToken));
  return { seen, scoped, session, switchAccount, tokens, stored: () => JSON.parse(store.get(AUTH_STORAGE_KEY)) };
}

test('hàng đợi của tài khoản mới không dùng token cũ trong RAM của tab', async () => {
  const { seen, scoped, session, switchAccount, tokens } = bootAccounts(({ tokens }, path, init) => {
    if (path === '/v1/auth/refresh') {
      const { refreshToken } = JSON.parse(init.body);
      return json(tokens(refreshToken === tokens(U1, 0).refreshToken ? U1 : U2, 1));
    }
    return json(path === '/v1/chat/attachments' ? { attachmentId: mid(5) } : sentMessage);
  });
  assert.equal(await session.getToken(), tokens(U1, 1).accessToken);
  switchAccount(U2);
  assert.equal((await session.info()).userId, U2);

  await scoped(U2).sendMessage(CID, textMessage);
  await scoped(U2).uploadAttachment(CID, new Blob(['x']), 'image');

  assert.deepEqual(seen.filter(({ url }) => url.includes('/v1/chat/')).map(({ init }) => init.headers.Authorization), [
    `Bearer ${tokens(U2, 1).accessToken}`,
    `Bearer ${tokens(U2, 1).accessToken}`
  ]);
});

test('401 của hàng đợi cũ sau khi đổi tài khoản không làm mới token hoặc gửi lại tin', async () => {
  let sends = 0;
  const { seen, scoped, session, stored, tokens } = bootAccounts(({ tokens, switchAccount }, path, init) => {
    if (path === '/v1/auth/refresh') {
      const { refreshToken } = JSON.parse(init.body);
      return json(tokens(refreshToken === tokens(U1, 0).refreshToken ? U1 : U2, 1));
    }
    if (++sends > 1) return json(sentMessage);
    switchAccount(U2);
    return json({ error: 'unauthorized' }, 401);
  });
  assert.equal(await session.getToken(), tokens(U1, 1).accessToken);
  await assert.rejects(scoped(U1).sendMessage(CID, textMessage), (e) => e.kind === 'unauthorized');
  assert.equal(sends, 1);
  assert.equal(seen.length, 2);
  assert.equal(stored().refreshToken, tokens(U2, 0).refreshToken);
});

test('401 của hàng đợi đang dùng: làm mới token cùng tài khoản và giữ mã tin khi thử lại', async () => {
  let refreshes = 0;
  let sends = 0;
  const { seen, scoped, tokens } = bootAccounts(({ tokens }, path) => {
    if (path === '/v1/auth/refresh') return json(tokens(U1, ++refreshes));
    return ++sends === 1 ? json({ error: 'unauthorized' }, 401) : json(sentMessage);
  });

  assert.deepEqual(await scoped(U1).sendMessage(CID, textMessage), sentMessage);
  assert.equal(refreshes, 2);
  const requests = seen.filter(({ url }) => url.includes('/v1/chat/'));
  assert.deepEqual(requests.map(({ init }) => init.headers.Authorization), [
    `Bearer ${tokens(U1, 1).accessToken}`,
    `Bearer ${tokens(U1, 2).accessToken}`
  ]);
  assert.deepEqual(requests.map(({ init }) => JSON.parse(init.body)), [textMessage, textMessage]);
});

test('đổi tài khoản trong lúc hàng đợi làm mới token: phản hồi cũ không ghi đè phiên mới', async () => {
  const { seen, scoped, stored, tokens } = bootAccounts(({ tokens, switchAccount }, path) => {
    assert.equal(path, '/v1/auth/refresh');
    switchAccount(U2);
    return json(tokens(U1, 1));
  });

  await assert.rejects(scoped(U1).sendMessage(CID, textMessage), (e) => e.kind === 'unauthorized');
  assert.equal(seen.length, 1);
  assert.equal(stored().refreshToken, tokens(U2, 0).refreshToken);
});

test('lỗi Gateway chuẩn hóa: mã máy đọc được trong .code (vd. not_a_member 403, chat_rate 429)', async () => {
  const { rest } = boot(() => json({ error: 'not_a_member' }, 403));
  await assert.rejects(rest.listMessages(CID, {}), (e) => e.code === 'not_a_member' && e.status === 403);
  globalThis.fetch = async () => json({ error: 'chat_rate' }, 429);
  await assert.rejects(rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: 'a' }), (e) => e.kind === 'quota' && e.code === 'chat_rate');
});

test('mất mạng => lỗi offline', async () => {
  const { rest } = boot(() => {
    throw new TypeError('fetch failed');
  });
  await assert.rejects(rest.listConversations(), (e) => e.kind === 'offline');
});

test('sendMessage: kiểm thân theo contract trước khi gửi; trả duplicate khi gửi lại', async () => {
  const { seen, rest } = boot(() => json({ id: mid(1), seq: 3, createdAt: '2026-11-26T01:00:00.000Z', duplicate: true }));
  await assert.rejects(rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: '  ' }), (e) => e.kind === 'invalid-request');
  await assert.rejects(rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: 'a', attachmentId: cmid(2) }), (e) => e.kind === 'invalid-request');
  assert.equal(seen.length, 0);
  const r = await rest.sendMessage(CID, { clientMsgId: cmid(1), kind: 'text', body: 'xin chào' });
  assert.equal(r.duplicate, true);
  assert.equal(seen[0].init.method, 'POST');
  assert.deepEqual(JSON.parse(seen[0].init.body), { clientMsgId: cmid(1), kind: 'text', body: 'xin chào' });
});

test('declareAge: PUT /v1/me/age; năm sinh sai bị chặn, thông báo lỗi KHÔNG phản chiếu giá trị', async () => {
  const { seen, rest } = boot(() => json({ isAdult: true, lockedUntil: null }));
  const bad = await rest.declareAge(1850).catch((e) => e);
  assert.ok(bad instanceof GatewayRequestError);
  assert.equal(bad.kind, 'invalid-request');
  assert.ok(!String(bad.message).includes('1850'));
  assert.equal(seen.length, 0);
  const r = await rest.declareAge(1990);
  assert.equal(r.isAdult, true);
  assert.equal(seen[0].init.method, 'PUT');
  assert.ok(seen[0].url.endsWith('/v1/me/age'));
});

const quest = {
  id: mid(2), displayName: 'Mai', since: '2026-12-29T09:00:00.000Z',
  quest: { weekStart: '2026-12-28', weekEnd: '2027-01-03', goalMinutes: 60, totalMinutes: 0, completed: false, streakWeeks: 0,
    members: [{ displayName: 'An', minutes: 0, me: true }, { displayName: 'Mai', minutes: 0, me: false }] }
};

test('mã mời: tạo bằng POST không thân', async () => {
  const invite = { code: 'ABCD-EF23', expiresAt: '2026-12-31T09:00:00.000Z' };
  const { seen, rest } = boot(() => json(invite));
  assert.deepEqual(await rest.createInvite(), invite);
  assert.equal(`${seen[0].init.method} ${seen[0].url.replace('http://gw.test', '')}`, 'POST /v1/friends/invite');
});

test('handle / chặn / lời mời: đường dẫn và phương thức đúng; 204 không cần thân', async () => {
  const { seen, rest } = boot((i) => (i === 0 ? json({ handle: 'be.cu' }) : i === 3 ? json({ status: 'pending', requestId: mid(1) }) : i === 4 ? json(quest) : noContent()));
  assert.deepEqual(await rest.setHandle('Be.Cu'), { handle: 'be.cu' });
  assert.deepEqual(JSON.parse(seen[0].init.body), { handle: 'be.cu' });
  await rest.blockUser(U1);
  await rest.unblockUser(U1);
  assert.deepEqual(await rest.sendFriendRequest('be.cu'), { status: 'pending', requestId: mid(1) });
  assert.equal((await rest.acceptFriendRequest(mid(1))).id, mid(2));
  await rest.declineFriendRequest(mid(1));
  await rest.cancelFriendRequest(mid(1));
  assert.deepEqual(
    seen.slice(1).map((s) => `${s.init.method} ${s.url.replace('http://gw.test', '')}`),
    [
      `PUT /v1/chat/blocks/${U1}`,
      `DELETE /v1/chat/blocks/${U1}`,
      'POST /v1/friends/requests',
      `POST /v1/friends/requests/${mid(1)}/accept`,
      `POST /v1/friends/requests/${mid(1)}/decline`,
      `DELETE /v1/friends/requests/${mid(1)}`
    ]
  );
});

test('gợi ý kết bạn: đường dẫn và phương thức đúng, thân lạ bị chặn', async () => {
  const id = 'a'.repeat(32);
  const suggestions = [{ id, displayName: 'Mai', mutualFriends: 2, sharedGroup: null }];
  const { seen, rest } = boot((i) => [json({ suggestions }), json({ status: 'accepted' }), json({ dismissed: true }), noContent(), json({ suggestions: [{ id: 'khong-dung-dang' }] })][i]);
  assert.deepEqual(await rest.listFriendSuggestions(), { suggestions });
  assert.deepEqual(await rest.inviteSuggestion(id), { status: 'accepted' });
  await rest.dismissSuggestion(id);
  await rest.setDisplayName('An');
  await assert.rejects(rest.listFriendSuggestions());
  assert.deepEqual(
    seen.slice(0, 4).map((s) => `${s.init.method} ${s.url.replace('http://gw.test', '')}`),
    ['GET /v1/friends/suggestions', `POST /v1/friends/suggestions/${id}/invite`, `DELETE /v1/friends/suggestions/${id}`, 'PUT /v1/friends/profile']
  );
  assert.deepEqual(JSON.parse(seen[3].init.body), { displayName: 'An' });
});

test('handle_not_found: mọi lỗi cùng một dạng, client không phân biệt', async () => {
  const { rest } = boot(() => json({ error: 'handle_not_found' }, 404));
  const e = await rest.sendFriendRequest('ai.do').catch((x) => x);
  assert.equal(e.code, 'handle_not_found');
});

test('getConversation: một GET xác thực theo mã hội thoại; không đọc trang danh sách', async () => {
  const item = { id: CID, kind: 'dm', title: null, lastSeq: 9, unread: 2, muted: false };
  const { rest, seen } = boot(() => json(item));
  assert.deepEqual(await rest.getConversation(CID), item);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, 'http://gw.test/v1/chat/conversations/' + CID);
  assert.equal(seen[0].init.method, 'GET');
  assert.equal(seen[0].init.headers.Authorization, 'Bearer tok-abc');
});

test('getConversation: không gửi mã sai hoặc yêu cầu đã hủy; 403 không đọc thêm dữ liệu', async () => {
  const { rest, seen } = boot(() => json({ error: 'not_a_member' }, 403));
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(rest.getConversation('..'), e => e.kind === 'invalid-request');
  await assert.rejects(rest.getConversation(CID, controller.signal), { name: 'AbortError' });
  assert.equal(seen.length, 0);
  await assert.rejects(rest.getConversation(CID), e => e.status === 403);
  assert.equal(seen.length, 1);
});

test('listConversations + markRead + recall/restore + mute + hide', async () => {
  const conv = { id: CID, kind: 'dm', title: null, lastSeq: 9, unread: 2, muted: false };
  const { seen, rest } = boot((i) => (i === 0 ? json({ conversations: [conv], nextCursor: null }) : noContent()));
  const list = await rest.listConversations({ cursor: 'c1', limit: 20 });
  assert.equal(list.conversations[0].lastSeq, 9);
  assert.ok(seen[0].url.endsWith('/v1/chat/conversations?cursor=c1&limit=20'));
  await rest.markRead(CID, 9);
  await rest.recallMessage(mid(1));
  await rest.restoreMessage(mid(1));
  await rest.hideConversation(CID);
  await rest.muteConversation(CID, null);
  assert.deepEqual(
    seen.slice(1).map((s) => `${s.init.method} ${s.url.replace('http://gw.test', '')}`),
    [
      `POST /v1/chat/conversations/${CID}/read`,
      `POST /v1/chat/messages/${mid(1)}/recall`,
      `POST /v1/chat/messages/${mid(1)}/restore`,
      `POST /v1/chat/conversations/${CID}/hide`,
      `PUT /v1/chat/conversations/${CID}/mute`
    ]
  );
});

test('uploadAttachment: multipart, trả attachmentId', async () => {
  const { seen, rest } = boot(() => json({ attachmentId: mid(5) }));
  const r = await rest.uploadAttachment(CID, new Blob(['x'], { type: 'image/webp' }), 'image');
  assert.equal(r.attachmentId, mid(5));
  assert.ok(seen[0].init.body instanceof FormData);
  assert.equal(seen[0].init.headers['Content-Type'], undefined, 'để trình duyệt tự đặt boundary');
  const keys = [...seen[0].init.body.keys()];
  assert.deepEqual(keys, ['meta', 'file'], '`meta` đi trước `file` (đúng khuôn Gateway)');
  assert.deepEqual(JSON.parse(seen[0].init.body.get('meta')), { cid: CID });
});

test('createGroup / createDm / báo cáo / push-token / cài đặt kiểm thân theo contract', async () => {
  const conv = { id: CID, kind: 'group', title: 'Lớp', lastSeq: 0, unread: 0, muted: false };
  const { seen, rest } = boot((i) => (i < 2 ? json(conv) : i === 2 ? json({ id: mid(9) }) : noContent()));
  await assert.rejects(rest.createGroup({ title: '', memberIds: [U1] }), (e) => e.kind === 'invalid-request');
  await rest.createGroup({ title: 'Lớp', memberIds: [U1] });
  await rest.createDm(mid(2));
  assert.deepEqual(await rest.report({ conversationId: CID, reportedUserId: U1, reason: 'spam' }), { id: mid(9) });
  await rest.registerPushToken({ optIn: true, consentId: CID, token: 't'.repeat(30), platform: 'android', appBuild: 1, locale: 'vi' });
  await rest.unregisterPushToken('t'.repeat(30));
  await rest.checkPushCapability();
  await rest.revokePushConsent(CID);
  assert.equal(seen.length, 7);
  assert.ok(seen[5].url.endsWith('/v1/chat/push-capability'));
  assert.equal(seen[6].init.method, 'DELETE');
  assert.ok(seen[6].url.endsWith('/v1/chat/push-consents/' + CID));
  assert.ok(seen[4].url.endsWith(`/v1/chat/push-tokens/${'t'.repeat(30)}`));
});

test('acceptInvite: POST /v1/friends/accept với mã', async () => {
  const { createSocialRest } = await import('../dist/social/index.js');
  const { configureGateway } = await import('../dist/index.js');
  const seen = [];
  const old = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    seen.push([String(url), init.method, init.body]);
    return new Response(JSON.stringify({ error: 'invite_invalid' }), { status: 404, headers: { 'content-type': 'application/json' } });
  };
  try {
    configureGateway({ baseUrl: 'http://gw.test' });
    await assert.rejects(createSocialRest().acceptInvite('ABCD-EFGH'), (e) => e.status === 404 && e.code === 'invite_invalid');
  } finally {
    globalThis.fetch = old;
  }
  assert.equal(seen[0][0], 'http://gw.test/v1/friends/accept');
  assert.equal(seen[0][1], 'POST');
  assert.deepEqual(JSON.parse(seen[0][2]), { code: 'ABCD-EFGH' });
});

test('listFriendRequests: client giữ tương thích Gateway cũ, con trỏ lời mời đã gửi là tùy chọn', async () => {
  const requestId=mid(71);
  const row={requestId,createdAt:'2026-11-26T01:00:00.000Z'};
  const {seen,rest}=boot(i=>json(i===0?{requests:[]}:{requests:[],outgoing:[row],outgoingNext:requestId}));
  assert.deepEqual(await rest.listFriendRequests(),{requests:[]});
  const signal=new AbortController().signal;
  assert.deepEqual(await rest.listFriendRequests(signal,requestId),{requests:[],outgoing:[row],outgoingNext:requestId});
  assert.equal(seen[0].url,'http://gw.test/v1/friends/requests');
  assert.equal(seen[1].url,'http://gw.test/v1/friends/requests?outgoingBefore='+requestId);
  assert.equal(seen[1].init.headers.Authorization,'Bearer tok-abc');
});
