import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { clearChatEligibilityCache } from '../dist/services/social/eligibility.js';
import { guest } from './helpers.mjs';
import { boot, member, RUN } from './social-helpers.mjs';

/**
 * Kết bạn bằng mã mời không cần tên bạn bè (handle), còn nhắn tin thì cần CẢ HAI có. Tệp này tách từng điều kiện để biết
 * chắc điều gì làm "Nhắn tin" bị từ chối, và người bấm nhận được gì. Đồng hồ thật: cổng chat nhớ kết quả theo giờ thật.
 */
let ctx;
before(async () => {
  ctx = await boot({}, { clock: () => new Date() });
});
after(() => ctx.close());

/** Kết bạn đúng đường của app: một người tạo mã, người kia nhập */
async function byCode(a, b) {
  const { code } = (await ctx.call(a, 'POST', '/v1/friends/invite')).json();
  const r = await ctx.call(b, 'POST', '/v1/friends/accept', { code });
  assert.equal(r.statusCode, 200, r.body);
  return r.json().id;
}
const open = (u, friendshipId) => ctx.call(u, 'POST', '/v1/chat/conversations', { peerFriendshipId: friendshipId });
const setHandle = (u, handle) => ctx.call(u, 'PUT', '/v1/chat/handle', { handle: `${handle}${RUN}${randomUUID().slice(0, 4)}` });
const reason = async (u) => (await ctx.call(u, 'GET', '/v1/chat/settings')).json().ineligible;

test('chỉ người gửi, chỉ người nhận, hoặc cả hai chưa đặt tên bạn bè', async () => {
  const named = await member(ctx, 'CoTen');
  const plain = await member(ctx, 'ChuaTen', { handle: null });
  const plain2 = await member(ctx, 'ChuaTen2', { handle: null });
  const one = await byCode(named, plain);
  const none = await byCode(plain, plain2);

  const fromPlain = await open(plain, one);
  assert.deepEqual([fromPlain.statusCode, fromPlain.json().error], [409, 'handle_required'], 'người gửi thiếu: máy chủ nói đúng việc cần làm');
  const toPlain = await open(named, one);
  assert.deepEqual([toPlain.statusCode, toPlain.json().error], [404, 'peer_unavailable'], 'người nhận thiếu');
  assert.equal((await open(plain, none)).json().error, 'handle_required', 'cả hai thiếu: người bấm được báo phần của mình trước');
  assert.equal((await setHandle(plain, 'vua.dat')).statusCode, 200);
  assert.equal((await open(plain, none)).json().error, 'peer_unavailable', 'xong phần mình thì tới lượt người kia');
});

test('người kia vừa đặt tên là nhắn được ngay, không phải chờ hết 60 giây nhớ tạm', async () => {
  const a = await member(ctx, 'Gui');
  const b = await member(ctx, 'Nhan', { handle: null });
  const id = await byCode(a, b);
  assert.equal((await open(a, id)).json().error, 'peer_unavailable'); // kết quả "chưa đủ" của b vừa được nhớ
  assert.equal((await setHandle(b, 'nhan')).statusCode, 200);
  const r = await open(a, id);
  assert.equal(r.statusCode, 200, r.body);
  const cid = r.json().id;
  const sent = await ctx.call(a, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'text', body: 'Chào bạn!' });
  assert.equal(sent.statusCode, 200, sent.body);
  assert.equal((await ctx.call(b, 'GET', `/v1/chat/conversations/${cid}/messages`)).json().messages[0].body, 'Chào bạn!');
});

test('mọi lý do ở phía người kia trả thân y hệt nhau: không lộ khách, bị khóa, chờ xóa hay đã chặn', async () => {
  const me = await member(ctx, 'Toi');
  const d = await ctx.db();
  const bodies = {};
  const check = async (label, peer, spoil) => {
    const id = await byCode(me, peer);
    await spoil?.();
    clearChatEligibilityCache();
    const r = await open(me, id);
    assert.equal(r.statusCode, 404, label);
    bodies[label] = r.body;
  };
  await check('chưa đặt tên', await member(ctx, 'P1', { handle: null }));
  await check('khách', await member(ctx, 'P2', { guest: true }));
  const locked = await member(ctx, 'P3');
  await check('bị khóa chat', locked, () => d.insert(schema.chatRestrictions).values({ userId: locked.userId, reason: 'x' }));
  const leaving = await member(ctx, 'P4');
  await check('chờ xóa', leaving, () => d.update(schema.users).set({ deleteAt: new Date(Date.now() + 86_400_000) }).where(eq(schema.users.id, leaving.userId)));
  const blocker = await member(ctx, 'P5');
  await check('đã chặn mình', blocker, () => ctx.call(blocker, 'PUT', `/v1/chat/blocks/${me.userId}`));
  assert.equal(new Set(Object.values(bodies)).size, 1, JSON.stringify(bodies));
});

test('khách mở Tin nhắn rồi tạo tài khoản: được mời đặt tên ngay, không còn bị coi là khách', async () => {
  const g = await guest(ctx.app);
  const u = { headers: g.headers, userId: g.body.userId };
  assert.equal(await reason(u), 'guest');
  const r = await ctx.app.inject({ method: 'POST', url: '/v1/auth/register', headers: u.headers, payload: { username: `moi.${randomUUID().slice(0, 8)}`, password: 'mat-khau-thu-nghiem-123' } });
  assert.equal(r.statusCode, 200, r.body);
  assert.equal(await reason({ headers: { authorization: `Bearer ${r.json().accessToken}` } }), 'no_handle');
});
