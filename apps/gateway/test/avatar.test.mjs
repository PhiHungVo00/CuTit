import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boot, befriend, member } from './social-helpers.mjs';
import { issueTokens } from '../dist/services/auth/tokens.js';

/** Ảnh đại diện: chỉ JPEG/WebP theo nội dung, ≤ 40 KB, chỉ chính chủ và bạn bè xem được, xóa theo yêu cầu */
let ctx;
let dir;
before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'cutit-avatar-'));
  ctx = await boot({ BLOB_DIR: dir });
});
after(async () => {
  await ctx?.close();
  if (dir) await rm(dir, { recursive: true, force: true });
});

const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(600, 7)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP'), Buffer.alloc(300, 1)]);
const put = (u, buf) => ctx.call(u, 'PUT', '/v1/me/avatar', { image: buf.toString('base64') });
const get = (viewer, id) => ctx.call(viewer, 'GET', `/v1/users/${id}/avatar`);

test('chủ ảnh và bạn bè xem được; người lạ và người chưa có ảnh cùng 404', async () => {
  const lan = await member(ctx, 'Lan');
  const tom = await member(ctx, 'Tom');
  const ai = await member(ctx, 'Stranger');
  await befriend(ctx, lan, tom);
  assert.equal((await get(lan, lan.userId)).statusCode, 404, 'chưa có ảnh');
  assert.equal((await put(lan, JPEG)).statusCode, 204);
  const own = await get(lan, lan.userId);
  assert.equal(own.statusCode, 200);
  assert.equal(own.headers['content-type'], 'image/jpeg');
  assert.equal(own.headers['cache-control'], 'private, no-store');
  assert.equal(own.headers['x-content-type-options'], 'nosniff');
  assert.deepEqual(own.rawPayload, JPEG);
  assert.equal((await get(tom, lan.userId)).statusCode, 200, 'bạn bè xem được');
  assert.equal((await get(ai, lan.userId)).statusCode, 404, 'người lạ không thấy');
});

test('đổi sang WebP thay ảnh cũ; xóa thì hết; ảnh sai nội dung/quá lớn bị từ chối', async () => {
  const u = await member(ctx, 'Nam');
  assert.equal((await put(u, JPEG)).statusCode, 204);
  assert.equal((await put(u, WEBP)).statusCode, 204);
  const r = await get(u, u.userId);
  assert.equal(r.headers['content-type'], 'image/webp');
  assert.equal((await ctx.call(u, 'DELETE', '/v1/me/avatar')).statusCode, 204);
  assert.equal((await get(u, u.userId)).statusCode, 404);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100)]);
  assert.equal((await put(u, png)).statusCode, 400);
  assert.equal((await put(u, Buffer.concat([JPEG, Buffer.alloc(40 * 1024 - JPEG.length + 1)]))).statusCode, 413, 'vừa quá trần');
  assert.equal((await put(u, Buffer.concat([JPEG, Buffer.alloc(200 * 1024)]))).statusCode, 400, 'quá xa trần: bị chặn từ lược đồ');
  assert.equal((await ctx.call(u, 'PUT', '/v1/me/avatar', { image: '***' })).statusCode, 400);
});

test('ảnh cạnh gợi ý và lời mời: chỉ người đang thấy họ trong danh sách xem được, hết hiện thì hết xem', async () => {
  const me = await member(ctx, 'GoiYToi');
  const mid = await member(ctx, 'GoiYCau');
  const far = await member(ctx, 'GoiYDich');
  const stranger = await member(ctx, 'GoiYLa');
  await befriend(ctx, me, mid);
  await befriend(ctx, mid, far);
  await put(me, WEBP);
  await put(far, JPEG);
  const photo = (u, path) => ctx.call(u, 'GET', `/v1/friends/${path}/avatar`);
  const [s] = (await ctx.call(me, 'GET', '/v1/friends/suggestions')).json().suggestions;
  const seen = await photo(me, `suggestions/${s.id}`);
  assert.equal(seen.statusCode, 200, seen.body);
  assert.deepEqual(seen.rawPayload, JPEG);
  assert.equal(seen.headers['cache-control'], 'private, no-store');
  assert.equal((await photo(mid, `suggestions/${s.id}`)).statusCode, 404, 'mã gắn với người xem');
  assert.equal((await photo(me, 'suggestions/khong-phai-ma')).statusCode, 400);

  const { requestId } = (await ctx.call(me, 'POST', `/v1/friends/suggestions/${s.id}/invite`)).json();
  assert.equal((await photo(me, `suggestions/${s.id}`)).statusCode, 404, 'đã mời thì hết là gợi ý');
  assert.deepEqual((await photo(far, `requests/${requestId}`)).rawPayload, WEBP, 'người nhận thấy ảnh người mời');
  assert.equal((await photo(me, `requests/${requestId}`)).statusCode, 404, 'lời mời gửi đi không cho xem ảnh người nhận');
  assert.equal((await photo(stranger, `requests/${requestId}`)).statusCode, 404);
  await ctx.call(far, 'POST', `/v1/friends/requests/${requestId}/decline`);
  assert.equal((await photo(far, `requests/${requestId}`)).statusCode, 404, 'đã xóa lời mời');
});

test('bỏ kết bạn thì không còn xem được ảnh', async () => {
  const a = await member(ctx, 'Hoa');
  const b = await member(ctx, 'Minh');
  const fid = await befriend(ctx, a, b);
  await put(a, JPEG);
  assert.equal((await get(b, a.userId)).statusCode, 200);
  assert.equal((await ctx.call(a, 'DELETE', `/v1/friends/${fid}`)).statusCode, 200);
  assert.equal((await get(b, a.userId)).statusCode, 404);
});

for (const by of ['quan hệ', 'tài khoản']) {
  test(`ảnh theo mã ${by}: ẩn khi chủ chờ xóa và hiện lại sau khi khôi phục`, async () => {
    const owner = await member(ctx, 'Mai');
    const friend = await member(ctx, 'Mận', { handle: by === 'quan hệ' ? 'qaavatarmai' : 'qaavatarmoc' });
    const id = await befriend(ctx, owner, friend);
    const read = () => by === 'quan hệ'
      ? ctx.call(friend, 'GET', `/v1/friends/${id}/avatar`)
      : get(friend, owner.userId);

    const missing = await read();
    assert.equal(missing.statusCode, 404);
    assert.equal((await put(owner, JPEG)).statusCode, 204);
    const active = await read();
    assert.deepEqual(active.rawPayload, JPEG);

    const scheduled = await ctx.call(owner, 'DELETE', '/v1/me', { mode: 'grace' });
    assert.equal(scheduled.statusCode, 200, scheduled.body);
    const hidden = await read();
    assert.equal(hidden.statusCode, missing.statusCode);
    assert.equal(hidden.body, missing.body);
    assert.equal(hidden.headers['cache-control'], missing.headers['cache-control']);

    const { accessToken } = await issueTokens(ctx.app, await ctx.db(), owner.userId);
    const recovery = { headers: { authorization: `Bearer ${accessToken}` } };
    const restored = await ctx.call(recovery, 'POST', '/v1/me/restore');
    assert.equal(restored.statusCode, 200, restored.body);
    assert.deepEqual((await get(recovery, owner.userId)).rawPayload, JPEG);
    assert.deepEqual((await read()).rawPayload, JPEG);
  });
}
