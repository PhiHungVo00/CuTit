import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { clearChatEligibilityCache } from '../dist/services/social/eligibility.js';
import { befriend, boot, member } from './social-helpers.mjs';

/** Một ô tìm bạn: người lạ chỉ hiện khi tự bật; tôn trọng chặn, quyền riêng tư; không lộ id hay @tên */
let ctx;
before(async () => {
  ctx = await boot();
});
after(() => ctx.close());

const search = async (u, q) => {
  const r = await ctx.call(u, 'POST', '/v1/friends/search', { q });
  assert.equal(r.statusCode, 200, r.body);
  return r.json().results;
};
const names = async (u, q) => (await search(u, q)).map((s) => s.displayName);
const findable = (u, on = true) => ctx.call(u, 'PUT', '/v1/friends/search-setting', { findableByName: on });
const profile = async (u, set) => {
  await (await ctx.db()).update(schema.socialProfiles).set(set).where(eq(schema.socialProfiles.userId, u.userId));
  clearChatEligibilityCache();
};

test('người lạ chỉ hiện khi tự bật tìm theo tên; gõ không dấu, chữ nào trong tên cũng được', async () => {
  const me = await member(ctx, 'Tôi Tìm');
  const hung = await member(ctx, 'Võ Phi Hùng');
  const duc = await member(ctx, 'Đỗ Đức');
  assert.deepEqual(await names(me, 'hung'), [], 'mặc định tắt');
  assert.equal((await findable(hung)).statusCode, 200);
  await findable(duc);
  for (const q of ['hung', 'Hùng', 'PHI HU', 'vo phi', 'võ phi']) assert.deepEqual(await names(me, q), ['Võ Phi Hùng'], q);
  assert.deepEqual(await names(me, 'duc'), ['Đỗ Đức']);
  assert.deepEqual(await names(me, 'ung'), [], 'không khớp giữa chữ');
  assert.deepEqual(await names(me, '%%'), [], '% là chữ thường, không phải ký tự đại diện');
  assert.deepEqual(await names(hung, 'hung'), [], 'không tìm ra chính mình');
  const body = JSON.stringify(await search(me, 'hung'));
  for (const secret of [hung.userId, hung.handle]) assert.ok(!body.includes(secret), secret);
});

test('@tên người lạ không tra được ở đây (đường mời có đếm lượt sai); bạn bè thì ra', async () => {
  const me = await member(ctx, 'HToi');
  const far = await member(ctx, 'HXa');
  assert.deepEqual(await names(me, far.handle), []);
  assert.deepEqual(await names(me, '@' + far.handle), []);
  await befriend(ctx, me, far);
  assert.deepEqual(await names(me, '@' + far.handle.toUpperCase()), ['HXa']);
});

test('tên có dấu ngoài tiếng Việt vẫn ra', async () => {
  const me = await member(ctx, 'NToi');
  for (const name of ['Müller Anh', 'François Lê', '민수 Kim']) {
    await findable(await member(ctx, name));
    assert.deepEqual(await names(me, name), [name], name);
  }
});

test('người đang bị khóa chat không mời được bằng mã cũ; người đã hủy kết bạn không tìm lại qua bạn chung', async () => {
  const me = await member(ctx, 'KToi');
  const mid = await member(ctx, 'Kim Cau');
  const far = await member(ctx, 'Kim Dich');
  await befriend(ctx, me, mid);
  await befriend(ctx, mid, far);
  const hit = (await search(me, 'kim dich'))[0];
  const d = await ctx.db();
  await d.insert(schema.friendSuggestionDismissals).values({ userId: far.userId, dismissedId: me.userId });
  assert.deepEqual(await names(me, 'kim dich'), []);
  await d.delete(schema.friendSuggestionDismissals);
  await d.insert(schema.chatRestrictions).values({ userId: me.userId, kind: 'chat_ban', reason: 'test' });
  clearChatEligibilityCache();
  const r = await ctx.call(me, 'POST', `/v1/friends/search/${hit.id}/invite`, { q: 'kim dich' });
  assert.equal(r.statusCode, 403, r.body);
});

test('bạn bè và bạn của bạn luôn tìm được, có trạng thái; chặn và tắt tìm thấy thì biến mất', async () => {
  const me = await member(ctx, 'MToi');
  const mid = await member(ctx, 'Lan Cau');
  const far = await member(ctx, 'Lan Dich');
  await befriend(ctx, me, mid);
  await befriend(ctx, mid, far);
  const found = await search(me, 'lan');
  assert.deepEqual(found.map((r) => [r.displayName, r.relation, r.mutualFriends]), [['Lan Cau', 'friend', 0], ['Lan Dich', 'none', 1]]);
  assert.ok(found[0].refId);

  await profile(far, { suggestible: false });
  assert.deepEqual(await names(me, 'lan'), ['Lan Cau'], 'tắt gợi ý thì không lộ qua bạn chung');
  await profile(far, { suggestible: true, discoverable: false });
  assert.deepEqual(await names(me, 'lan'), ['Lan Cau']);
  await profile(far, { discoverable: true });
  await (await ctx.db()).insert(schema.userBlocks).values({ blockerId: far.userId, blockedId: me.userId });
  assert.deepEqual(await names(me, 'lan'), ['Lan Cau']);
});

test('mời từ kết quả: gửi được, hiện "đã mời"; mã của người khác hay người vừa tắt thì không dùng được', async () => {
  const me = await member(ctx, 'ITôi');
  const other = await member(ctx, 'IKhác');
  const bao = await member(ctx, 'Bảo Ngọc');
  await findable(bao);
  const [r] = await search(me, 'bao');
  const invite = (u, id) => ctx.call(u, 'POST', `/v1/friends/search/${id}/invite`, { q: 'bao' });
  assert.equal((await invite(other, r.id)).statusCode, 404);
  const sent = await invite(me, r.id);
  assert.equal(sent.statusCode, 200, sent.body);
  assert.equal(sent.json().status, 'pending');
  assert.equal((await search(me, 'bao'))[0].relation, 'sent');
  await findable(bao, false);
  assert.equal((await invite(other, (await search(other, 'bao'))[0]?.id ?? r.id)).statusCode, 404);
});

test('chủ app tắt tìm theo tên: 404, cài đặt riêng tư vẫn đổi được', async () => {
  const off = await boot();
  try {
    await (await off.db()).insert(schema.adminRuntimeSettings).values({ id: 1, overrides: { friendSearch: false } });
    const me = await member(off, 'Tắt');
    const r = await off.call(me, 'POST', '/v1/friends/search', { q: 'ab' });
    assert.equal(r.statusCode, 404, r.body);
    assert.equal(r.json().error, 'search_disabled');
    assert.equal((await off.call(me, 'PUT', '/v1/friends/search-setting', { findableByName: true })).statusCode, 200);
  } finally {
    await (await off.db()).delete(schema.adminRuntimeSettings); // CI Postgres dùng chung CSDL giữa các tệp test
    await off.close();
  }
});
