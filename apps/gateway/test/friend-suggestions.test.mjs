import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { clearChatEligibilityCache } from '../dist/services/social/eligibility.js';
import { befriend, boot, member } from './social-helpers.mjs';

/** Gợi ý kết bạn: chỉ người có đường nối thật; tôn trọng chặn, quyền riêng tư, lời mời cũ; không lộ id hay tên cầu nối */
let ctx;
before(async () => {
  ctx = await boot();
});
after(() => ctx.close());

const list = async (u) => {
  const r = await ctx.call(u, 'GET', '/v1/friends/suggestions');
  assert.equal(r.statusCode, 200, r.body);
  return r.json().suggestions;
};
const names = async (u) => (await list(u)).map((s) => s.displayName);
const invite = (u, id) => ctx.call(u, 'POST', `/v1/friends/suggestions/${id}/invite`);
const dismiss = (u, id) => ctx.call(u, 'DELETE', `/v1/friends/suggestions/${id}`);
const incoming = async (u) => (await ctx.call(u, 'GET', '/v1/friends/requests')).json().requests;

/** Tạo nhóm thẳng trong DB: ai cũng được vào, không cần là bạn (test này không kiểm luật nhóm) */
async function group(title, members) {
  const d = await ctx.db();
  const [c] = await d.insert(schema.conversations).values({ kind: 'group', title, createdBy: members[0].userId }).returning();
  await d.insert(schema.conversationMembers).values(members.map((m) => ({ conversationId: c.id, userId: m.userId })));
  return c.id;
}
/** me — cầu — đích: `đích` là bạn của bạn */
async function chain(prefix) {
  const me = await member(ctx, `${prefix}Toi`);
  const mid = await member(ctx, `${prefix}Cau`);
  const far = await member(ctx, `${prefix}Dich`);
  await befriend(ctx, me, mid);
  await befriend(ctx, mid, far);
  return { me, mid, far };
}

test('bạn của bạn: có số bạn chung, không lộ id người dùng, tên bạn bè hay tên cầu nối; người lạ không hiện', async () => {
  const { me, mid, far } = await chain('A');
  const stranger = await member(ctx, 'ALa');
  const s = await list(me);
  assert.deepEqual(s.map(({ id, ...x }) => x), [{ displayName: 'ADich', mutualFriends: 1, sharedGroup: null }]);
  const body = JSON.stringify(s);
  for (const secret of [far.userId, far.handle, mid.userId, mid.name, stranger.name]) assert.ok(!body.includes(secret), secret);
  assert.deepEqual(await list(stranger), [], 'chưa quen ai thì không có gợi ý');
});

test('cùng nhóm học: nêu tên nhóm; rời nhóm thì hết; nhiều bạn chung đứng trước', async () => {
  const { me, far } = await chain('B');
  const mid2 = await member(ctx, 'BCau2');
  await befriend(ctx, me, mid2);
  await befriend(ctx, mid2, far);
  const mate = await member(ctx, 'BNhom');
  const cid = await group('Nhóm sáu thanh', [me, mate]);
  assert.deepEqual((await list(me)).map(({ id, ...x }) => x), [
    { displayName: 'BDich', mutualFriends: 2, sharedGroup: null },
    { displayName: 'BNhom', mutualFriends: 0, sharedGroup: 'Nhóm sáu thanh' }
  ]);
  const d = await ctx.db();
  await d.update(schema.conversationMembers).set({ leftAt: new Date() }).where(and(eq(schema.conversationMembers.conversationId, cid), eq(schema.conversationMembers.userId, mate.userId)));
  assert.deepEqual(await names(me), ['BDich']);
});

test('một lần bấm: gửi lời mời, người kia nhận được, gợi ý biến mất ở cả hai bên; mã của người khác không dùng được', async () => {
  const { me, mid, far } = await chain('C');
  const [s] = await list(me);
  assert.equal((await invite(mid, s.id)).json().error, 'suggestion_gone', 'mã gắn với người xem');
  const r = await invite(me, s.id);
  assert.equal(r.statusCode, 200, r.body);
  assert.deepEqual(r.json(), { status: 'pending' });
  assert.deepEqual((await incoming(far)).map((x) => x.from.displayName), ['CToi']);
  assert.deepEqual(await names(me), []);
  assert.deepEqual(await names(far), []);
  const again = await invite(me, s.id);
  assert.deepEqual([again.statusCode, again.json().error], [404, 'suggestion_gone']);
  // bị từ chối: không gợi ý lại
  await ctx.call(far, 'POST', `/v1/friends/requests/${(await incoming(far))[0].id}/decline`);
  assert.deepEqual(await names(me), []);
  assert.deepEqual(await names(far), []);
});

test('bỏ qua: không hiện lại với mình, người kia vẫn thấy mình; hủy kết bạn thì hết gợi ý hai chiều', async () => {
  const { me, far } = await chain('D');
  const [s] = await list(me);
  assert.deepEqual((await dismiss(me, s.id)).json(), { dismissed: true });
  assert.deepEqual(await names(me), []);
  assert.deepEqual(await names(far), ['DToi']);

  const { me: x, mid: y } = await chain('E');
  const z = await member(ctx, 'EChung');
  await befriend(ctx, x, z);
  await befriend(ctx, z, y);
  const friends = (await ctx.call(x, 'GET', '/v1/friends?today=2026-11-26')).json().friends;
  assert.equal((await ctx.call(x, 'DELETE', `/v1/friends/${friends.find((f) => f.displayName === 'ECau').id}`)).statusCode, 200);
  assert.ok(!(await names(x)).includes('ECau'));
  assert.ok(!(await names(y)).includes('EToi'));
});

test('không gợi ý: chặn (cả hai chiều), tắt tìm thấy, tắt gợi ý, bị khóa, chờ xóa, khách; người tắt gợi ý không làm cầu nối', async () => {
  const d = await ctx.db();
  const spoil = {
    'mình chặn': ({ me, far }) => ctx.call(me, 'PUT', `/v1/chat/blocks/${far.userId}`),
    'bị chặn': ({ me, far }) => ctx.call(far, 'PUT', `/v1/chat/blocks/${me.userId}`),
    'tắt tìm thấy': ({ far }) => ctx.call(far, 'PUT', '/v1/chat/settings', { discoverable: false }),
    'tắt gợi ý': ({ far }) => ctx.call(far, 'PUT', '/v1/chat/settings', { suggestible: false }),
    'cầu nối tắt gợi ý': ({ mid }) => ctx.call(mid, 'PUT', '/v1/chat/settings', { suggestible: false }),
    'khóa chat': ({ far }) => d.insert(schema.chatRestrictions).values({ userId: far.userId, reason: 'x' }),
    'khóa tài khoản': ({ far }) => d.update(schema.users).set({ lockedAt: new Date() }).where(eq(schema.users.id, far.userId)),
    'chờ xóa': ({ far }) => d.update(schema.users).set({ deleteAt: new Date('2026-12-20T00:00:00Z') }).where(eq(schema.users.id, far.userId)),
    khách: ({ far }) => d.update(schema.users).set({ isGuest: true }).where(eq(schema.users.id, far.userId))
  };
  let n = 0;
  for (const [why, act] of Object.entries(spoil)) {
    const c = await chain(`F${n++}`);
    const [s] = await list(c.me);
    assert.ok(s, `${why}: trước đó phải có gợi ý`);
    await act(c);
    clearChatEligibilityCache();
    assert.deepEqual(await names(c.me), [], why);
    assert.equal((await invite(c.me, s.id)).json().error, 'suggestion_gone', `${why}: mã cũ cũng hết tác dụng`);
    assert.equal((await dismiss(c.me, s.id)).json().error, 'suggestion_gone', why);
  }
});

test('chính mình chưa đủ điều kiện: khách và người chưa đặt tên bạn bè bị từ chối như các lối bạn bè khác', async () => {
  const guest = await member(ctx, 'GKhach', { guest: true });
  const plain = await member(ctx, 'GChua', { handle: null });
  assert.equal((await ctx.call(guest, 'GET', '/v1/friends/suggestions')).json().error, 'forbidden');
  assert.equal((await ctx.call(plain, 'GET', '/v1/friends/suggestions')).json().error, 'handle_required');
  assert.equal((await ctx.call(plain, 'POST', '/v1/friends/suggestions/khong-phai-ma/invite')).statusCode, 400);
});

test('gợi ý dùng chung hạn mức 20 lời mời/ngày với lối nhập tên', async () => {
  const { me } = await chain('H');
  for (let i = 0; i < 20; i++) {
    const u = await member(ctx, `HNan${i}`);
    assert.equal((await ctx.call(me, 'POST', '/v1/friends/requests', { handle: u.handle })).statusCode, 200);
  }
  const [s] = await list(me);
  const r = await invite(me, s.id);
  assert.deepEqual([r.statusCode, r.json().error], [429, 'request_limit']);
});

test('chủ app tắt Gợi ý kết bạn ở trang quản trị: ba lối đều đóng, lời mời bằng tên vẫn chạy', async () => {
  const off = await boot();
  try {
    await (await off.db()).insert(schema.adminRuntimeSettings).values({ id: 1, overrides: { friendSuggestions: false } });
    const me = await member(off, 'Tat');
    const other = await member(off, 'Khac');
    const id = 'a'.repeat(32);
    for (const [method, url] of [['GET', '/v1/friends/suggestions'], ['POST', `/v1/friends/suggestions/${id}/invite`], ['DELETE', `/v1/friends/suggestions/${id}`]]) {
      const r = await off.call(me, method, url);
      assert.deepEqual([r.statusCode, r.json().error], [404, 'suggestions_disabled'], url);
    }
    assert.equal((await off.call(me, 'POST', '/v1/friends/requests', { handle: other.handle })).statusCode, 200);
  } finally {
    await off.close();
  }
});
