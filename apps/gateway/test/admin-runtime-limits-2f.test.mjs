import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './chat-admin-helpers.mjs';

const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(150)]);
const ogg = Buffer.concat([Buffer.from('OggS'), Buffer.alloc(150)]);

function multipart(world, user, url, meta, file) {
  const boundary = 'test-runtime-limits';
  const chunks = [
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="meta"\r\n\r\n${JSON.stringify(meta)}\r\n`)
  ];
  if (file) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="sample"\r\nContent-Type: application/octet-stream\r\n\r\n`), file, Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return world.app.inject({
    method: 'POST', url, payload: Buffer.concat(chunks),
    headers: { ...user.headers, 'content-type': `multipart/form-data; boundary=${boundary}` }
  });
}

async function expectStatus(response, status, code) {
  const result = await response;
  assert.equal(result.statusCode, status, result.body);
  const body = result.json();
  if (code) assert.equal(body.error, code);
  return body;
}

async function configure(world, payload) {
  return expectStatus(world.app.inject({ method: 'PUT', url: '/admin/v1/settings', headers: world.h, payload }), 200);
}

test('2F áp dụng hạn mức nhóm, báo cáo, gửi tin và phân trang trực tiếp ở API', async (t) => {
  const world = await setup();
  t.after(() => world.close());
  const an = await world.user('An');
  const binh = await world.user('Binh');
  const cam = await world.user('Cam');
  const id = await world.group(an, [binh, cam], 'Nhóm đầu');
  const changeTitle = (title) => world.api(an, 'PUT', `/v1/chat/groups/${id}/title`, { title });
  const send = (user, body) => world.api(user, 'POST', `/v1/chat/conversations/${id}/messages`, {
    clientMsgId: randomUUID(), kind: 'text', body
  });

  await configure(world, {
    CHAT_BODY_MAX: 5, CHAT_GROUP_TITLE_MAX: 5, CHAT_GROUPS_PER_DAY: 1, CHAT_PAGE_MAX: 1,
    CHAT_REPORT_NOTE_MAX: 3, CHAT_REPORTS_PER_DAY: 1, CHAT_PER_CONV_PER_10S: 1
  });
  await expectStatus(changeTitle('Tên nhóm dài'), 400, 'invalid_request');
  assert.equal((await changeTitle('Bạn')).statusCode, 204);
  await expectStatus(world.api(an, 'POST', '/v1/chat/conversations', { title: 'Bạn', memberIds: [binh.userId] }), 429, 'chat_rate');
  await expectStatus(send(binh, 'dài hơn năm ký tự'), 400, 'invalid_request');
  const target = await expectStatus(send(binh, 'một'), 200);
  await expectStatus(send(binh, 'hai'), 429, 'chat_rate');

  const page = await expectStatus(world.api(an, 'GET', `/v1/chat/conversations/${id}/messages?limit=99`), 200);
  assert.equal(page.messages.length, 1);
  assert.equal(page.hasMore, true);
  const members = await expectStatus(world.api(an, 'GET', `/v1/chat/groups/${id}/members?limit=99`), 200);
  assert.equal(members.members.length, 1);
  assert.ok(members.nextCursor);
  const report = { conversationId: id, messageId: target.id, reportedUserId: binh.userId, reason: 'spam' };
  await expectStatus(world.report(an, { ...report, note: 'ghi chú dài' }), 400, 'invalid_request');
  await expectStatus(world.report(an, { ...report, note: 'abc' }), 200);
  await expectStatus(world.report(an, report), 429, 'report_limit');

  // Chuyển trần mà không khởi động lại, giữ các lượt đã gửi trong cửa sổ đang áp dụng.
  await configure(world, { CHAT_PER_CONV_PER_10S: null, CHAT_PER_USER_PER_MIN: 1 });
  await expectStatus(send(binh, 'hai'), 429, 'chat_rate');
  await configure(world, { CHAT_PER_USER_PER_MIN: null, CHAT_PER_USER_PER_DAY: 1 });
  await expectStatus(send(binh, 'hai'), 429, 'chat_rate');
  await configure(world, { CHAT_PER_USER_PER_DAY: null });
  await expectStatus(send(binh, 'hai'), 200);
});

test('2F áp dụng hạn mức tệp chat, góp ý, lời mời và tìm bạn trực tiếp ở API', async (t) => {
  const world = await setup();
  t.after(() => world.close());
  const an = await world.user('An');
  const binh = await world.user('Binh');
  const cam = await world.user('Cam');
  const dung = await world.user('Dung');
  const id = await world.dm(an, binh);
  const upload = (file, meta = {}) => multipart(world, an, '/v1/chat/attachments', { cid: id, ...meta }, file);

  const patch = {
    CHAT_IMAGES_PER_DAY: 1, CHAT_VOICE_PER_DAY: 1, CHAT_IMAGE_BYTES: 100, CHAT_VOICE_BYTES: 100,
    CHAT_IMAGE_MAX_EDGE: 10, CHAT_VOICE_MS: 1000, CHAT_WAVEFORM_MAX: 1,
    MAX_FRIENDS: 1, INVITE_TTL_HOURS: 1, FEEDBACK_PER_DAY: 1, FRIEND_SEARCHES_PER_DAY: 1,
    CHAT_FRIEND_REQUESTS_PER_DAY: 1, CHAT_BAD_HANDLE_LOOKUPS_PER_HOUR: 1
  };
  const configured = await configure(world, patch);
  for (const [key, value] of Object.entries(patch)) assert.equal(configured.effective[key], value, key);
  await expectStatus(upload(png, { width: 11 }), 400, 'attachment_invalid');
  await expectStatus(upload(ogg, { durationMs: 1001 }), 400, 'attachment_invalid');
  await expectStatus(upload(ogg, { waveform: [1, 2] }), 400, 'attachment_invalid');
  await expectStatus(upload(png), 413, 'file_too_large');
  await expectStatus(upload(ogg), 413, 'file_too_large');
  await expectStatus(upload(png.subarray(0, 100), { width: 10 }), 200);
  await expectStatus(upload(ogg.subarray(0, 100), { durationMs: 1000, waveform: [1] }), 200);
  await expectStatus(upload(png.subarray(0, 100)), 429, 'chat_rate');
  await expectStatus(upload(ogg.subarray(0, 100)), 429, 'chat_rate');

  const feedback = { body: 'Nội dung góp ý thử nghiệm', kind: 'bug', context: { appVersion: '1.0.0', build: 'abc123', platform: 'web', osVersion: 'test', locale: 'vi', route: '/hoc', recentRoutes: [] } };
  await expectStatus(multipart(world, an, '/v1/feedback', feedback), 200);
  await expectStatus(multipart(world, an, '/v1/feedback', feedback), 429, 'feedback_limit');

  const invite = await expectStatus(world.api(cam, 'POST', '/v1/friends/invite'), 200);
  assert.equal(Date.parse(invite.expiresAt) - world.ctx.clock().getTime(), 3_600_000);
  const accepted = await expectStatus(world.api(an, 'POST', '/v1/friends/accept', { code: invite.code }), 200);
  assert.equal(accepted.questActive, false);
  const friends = await expectStatus(world.api(an, 'GET', '/v1/friends'), 200);
  assert.equal(friends.maxFriends, 1);
  await expectStatus(world.api(an, 'POST', `/v1/friends/${accepted.id}/quest-active`, { questActive: true }), 409, 'friend_limit');

  const search = () => world.api(binh, 'POST', '/v1/friends/search', { q: 'Cam' });
  await expectStatus(search(), 200);
  await expectStatus(search(), 429, 'request_limit');
  const send = (user, handle) => world.api(user, 'POST', '/v1/friends/requests', { handle });
  await expectStatus(send(an, 'khong.ton.tai'), 404, 'handle_not_found');
  await expectStatus(send(an, 'khong.ton.tai'), 429, 'request_limit');
  await expectStatus(send(binh, `cam_${cam.userId.slice(0, 6)}`), 200);
  await expectStatus(send(binh, `dung_${dung.userId.slice(0, 6)}`), 429, 'request_limit');

  const restored = await configure(world, { CHAT_IMAGES_PER_DAY: null, INVITE_TTL_HOURS: null });
  assert.equal(restored.effective.CHAT_IMAGES_PER_DAY, 30);
  assert.equal(restored.effective.INVITE_TTL_HOURS, 48);
});
