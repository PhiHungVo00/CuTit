import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boot, befriend, member } from './social-helpers.mjs';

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

test('bỏ kết bạn thì không còn xem được ảnh', async () => {
  const a = await member(ctx, 'Hoa');
  const b = await member(ctx, 'Minh');
  const fid = await befriend(ctx, a, b);
  await put(a, JPEG);
  assert.equal((await get(b, a.userId)).statusCode, 200);
  assert.equal((await ctx.call(a, 'DELETE', `/v1/friends/${fid}`)).statusCode, 200);
  assert.equal((await get(b, a.userId)).statusCode, 404);
});
