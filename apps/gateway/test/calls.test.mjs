import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { CallStartResponseSchema } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { act, callApp, dm, framesOf, group, person, rowsOf, startCall, sysMsgs } from './call-helpers.mjs';

/** Dự án 4 Task 13 — cuộc gọi: mời, từ chối, nhỡ 45 giây, bận, đầy, quyền, giới hạn tốc độ, kết thúc */
let t;
before(async () => {
  t = await callApp();
});
after(() => t.close());

test('Mời 1-1: trả join mesh hợp lệ; người đang nối nhận call.invite; người không nối nhận push ưu tiên cao', async () => {
  const a = await person(t, 'a1');
  const b = await person(t, 'b1');
  const cid = await dm(t, a, b);
  const db = await t.dbp.get();
  await db.insert(schema.pushTokens).values({ userId: b.userId, token: `tok-${b.userId}`, platform: 'android', appBuild: 1, locale: 'vi' });
  const r = await startCall(t, a, cid, 'video');
  assert.equal(r.statusCode, 200, r.body);
  const body = CallStartResponseSchema.parse(r.json());
  assert.equal(body.join.mode, 'mesh');
  assert.equal(body.join.maxParticipants, 6);
  assert.ok(body.join.iceServers.length >= 1, 'luôn có STUN');
  const inv = framesOf(t, b, 'call.invite');
  assert.equal(inv.length, 1);
  assert.equal(inv[0].callId, body.callId);
  assert.equal(inv[0].cid, cid);
  assert.equal(inv[0].from.id, a.userId);
  assert.equal(framesOf(t, a, 'call.invite').length, 0, 'người gọi không tự nhận lời mời');
  await new Promise((res) => setTimeout(res, 50));
  const p = t.pushed.find((x) => x.tokens.includes(`tok-${b.userId}`));
  assert.ok(p, 'người không nối nhận push');
  assert.equal(p.msg.priority, 'high');
  assert.equal(p.msg.data.type, 'call');
  assert.equal(p.msg.data.callId, body.callId);
  const { ps } = await rowsOf(t, body.callId);
  assert.equal(ps.length, 2);
  assert.ok(ps.find((x) => x.userId === a.userId).joinedAt, 'người gọi vào cuộc ngay');
  await act(t, a, body.callId, 'leave');
});

test('Người đang nối WS nền trước không bị push chuông', async () => {
  const a = await person(t, 'a2');
  const b = await person(t, 'b2');
  const cid = await dm(t, a, b);
  const db = await t.dbp.get();
  await db.insert(schema.pushTokens).values({ userId: b.userId, token: `tok-${b.userId}`, platform: 'android', appBuild: 1, locale: 'en' });
  t.bus.setOnline(b.userId, true);
  t.pushed.length = 0;
  const r = await startCall(t, a, cid);
  await new Promise((res) => setTimeout(res, 50));
  assert.equal(t.pushed.filter((x) => x.tokens.includes(`tok-${b.userId}`)).length, 0);
  t.bus.setOnline(b.userId, false);
  await act(t, a, r.json().callId, 'leave');
});

test('Từ chối: 1-1 → declined, call.end, tin hệ thống cuộc gọi nhỡ', async () => {
  const a = await person(t, 'a3');
  const b = await person(t, 'b3');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  const d = await act(t, b, callId, 'decline');
  assert.equal(d.statusCode, 204, d.body);
  const { c } = await rowsOf(t, callId);
  assert.equal(c.endReason, 'declined');
  assert.ok(c.endedAt);
  assert.ok(framesOf(t, a, 'call.end').some((f) => f.callId === callId && f.reason === 'declined'));
  assert.ok((await sysMsgs(t, cid)).some((e) => e.type === 'call_missed' && e.callId === callId));
});

test('45 giây không ai nhấc → no_answer + cuộc gọi nhỡ (đồng hồ giả); chưa đủ 45 giây thì chưa kết thúc', async () => {
  const a = await person(t, 'a4');
  const b = await person(t, 'b4');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  t.advance(44_000);
  await t.app.calls.sweep();
  assert.equal((await rowsOf(t, callId)).c.endedAt, null);
  t.advance(2_000);
  await t.app.calls.sweep();
  const { c } = await rowsOf(t, callId);
  assert.equal(c.endReason, 'no_answer');
  assert.ok(framesOf(t, b, 'call.end').some((f) => f.callId === callId && f.reason === 'no_answer'));
  assert.ok((await sysMsgs(t, cid)).some((e) => e.type === 'call_missed' && e.callId === callId));
  const j = await act(t, b, callId, 'join');
  assert.equal(j.statusCode, 404, 'cuộc gọi đã kết thúc');
  assert.equal(j.json().error, 'call_not_found');
});

test('Cuộc gọi mở quá 6 giờ bị đóng timeout', async () => {
  const a = await person(t, 'a5');
  const b = await person(t, 'b5');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await act(t, b, callId, 'join');
  t.advance(6 * 3600_000 + 1000);
  await t.app.calls.sweep();
  assert.equal((await rowsOf(t, callId)).c.endReason, 'timeout');
});

test('Bận: người đang trong cuộc khác → call_busy (cả người gọi lẫn người được gọi)', async () => {
  const a = await person(t, 'a6');
  const b = await person(t, 'b6');
  const c = await person(t, 'c6');
  const cidAb = await dm(t, a, b);
  const cidCa = await dm(t, c, a);
  const { callId } = (await startCall(t, a, cidAb)).json();
  const r1 = await startCall(t, c, cidCa);
  assert.equal(r1.statusCode, 409);
  assert.equal(r1.json().error, 'call_busy');
  const r2 = await startCall(t, a, cidCa);
  assert.equal(r2.statusCode, 409);
  assert.equal(r2.json().error, 'call_busy');
  await act(t, a, callId, 'leave');
});

test('Người thứ 7 vào cuộc nhóm → call_full; không phải thành viên → not_a_member', async () => {
  const { owner, ms, cid } = await group(t, 'g7', 6); // 7 người
  const { callId } = (await startCall(t, owner, cid, 'voice', ms.slice(0, 5).map((m) => m.userId))).json();
  for (const m of ms.slice(0, 5)) assert.equal((await act(t, m, callId, 'join')).statusCode, 200);
  const full = await act(t, ms[5], callId, 'join');
  assert.equal(full.statusCode, 409);
  assert.equal(full.json().error, 'call_full');
  const out = await person(t, 'ngoai');
  const r = await act(t, out, callId, 'join');
  assert.equal(r.statusCode, 403);
  assert.equal(r.json().error, 'not_a_member');
  assert.equal((await startCall(t, out, cid)).json().error, 'not_a_member');
  await act(t, ms[0], callId, 'leave');
  assert.equal((await act(t, ms[5], callId, 'join')).statusCode, 200);
});

test('Nhóm lớn: chỉ người được chọn nhận call.invite; ai trong nhóm cũng vào được', async () => {
  const { owner, ms, cid } = await group(t, 'g12', 11); // 12 người > 10 → mặc định không mời ai
  const none = (await startCall(t, owner, cid)).json();
  for (const m of ms) assert.equal(framesOf(t, m, 'call.invite').length, 0);
  await act(t, owner, none.callId, 'leave');
  const pick = (await startCall(t, owner, cid, 'voice', [ms[0].userId, ms[1].userId])).json();
  assert.equal(framesOf(t, ms[0], 'call.invite').length, 1);
  assert.equal(framesOf(t, ms[1], 'call.invite').length, 1);
  assert.equal(framesOf(t, ms[2], 'call.invite').length, 0);
  assert.equal((await act(t, ms[2], pick.callId, 'join')).statusCode, 200, 'thành viên khác vào được');
  const out = await person(t, 'ngoai2');
  await act(t, owner, pick.callId, 'leave');
  await act(t, ms[2], pick.callId, 'leave');
  const bad = await startCall(t, owner, cid, 'voice', [out.userId]);
  assert.equal(bad.statusCode, 404);
  assert.equal(bad.json().error, 'peer_unavailable');
});

test('Không đủ điều kiện: dưới 18 / khách / khóa chat / bạn bị chặn → từ chối, không tạo cuộc gọi', async () => {
  const db = await t.dbp.get();
  const before = (await db.select().from(schema.calls)).length;
  const a = await person(t, 'a8');
  const b = await person(t, 'b8');
  const cid = await dm(t, a, b);
  t.gate.set(a.userId, 'minor');
  assert.equal((await startCall(t, a, cid)).json().error, 'adult_required');
  t.gate.set(a.userId, 'guest');
  assert.equal((await startCall(t, a, cid)).statusCode, 403);
  t.gate.set(a.userId, 'restricted');
  assert.equal((await startCall(t, a, cid)).json().error, 'chat_restricted');
  t.gate.set(a.userId, undefined);
  t.gate.set(b.userId, 'minor');
  const rb = await startCall(t, a, cid);
  assert.equal(rb.statusCode, 404);
  assert.equal(rb.json().error, 'peer_unavailable');
  t.gate.set(b.userId, undefined);
  await db.insert(schema.userBlocks).values({ blockerId: b.userId, blockedId: a.userId });
  assert.equal((await startCall(t, a, cid)).statusCode, 404);
  await db.delete(schema.userBlocks);
  await db.insert(schema.userBlocks).values({ blockerId: a.userId, blockedId: b.userId });
  assert.equal((await startCall(t, a, cid)).statusCode, 403);
  assert.equal((await db.select().from(schema.calls)).length, before);
  await db.delete(schema.userBlocks);
  const { callId } = (await startCall(t, a, cid)).json();
  t.gate.set(b.userId, 'minor');
  assert.equal((await act(t, b, callId, 'join')).statusCode, 403);
  t.gate.set(b.userId, undefined);
  await act(t, a, callId, 'leave');
});

test('Giới hạn: 11 cuộc/giờ/người → chat_rate (429); sang giờ sau lại được', async () => {
  const a = await person(t, 'a9');
  const b = await person(t, 'b9');
  const cid = await dm(t, a, b);
  for (let i = 0; i < 10; i++) {
    const r = await startCall(t, a, cid);
    assert.equal(r.statusCode, 200, `lần ${i + 1}: ${r.body}`);
    await act(t, a, r.json().callId, 'leave');
  }
  const r11 = await startCall(t, a, cid);
  assert.equal(r11.statusCode, 429);
  assert.equal(r11.json().error, 'chat_rate');
  t.advance(3600_000 + 1000);
  assert.equal((await startCall(t, a, cid)).statusCode, 200);
});

test('GET /v1/calls/ice: 31 lần/giờ/người → 429', async () => {
  const a = await person(t, 'a10');
  for (let i = 0; i < 30; i++) {
    const r = await t.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: a.headers });
    assert.equal(r.statusCode, 200, r.body);
  }
  const r = await t.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: a.headers });
  assert.equal(r.statusCode, 429);
});

test('Kết thúc: tin hệ thống ghi thời lượng; người cuối rời → ended_at', async () => {
  const a = await person(t, 'a11');
  const b = await person(t, 'b11');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid, 'video')).json();
  assert.equal((await act(t, b, callId, 'join')).statusCode, 200);
  t.advance(125_000);
  await act(t, a, callId, 'leave');
  assert.equal((await rowsOf(t, callId)).c.endedAt, null, 'còn một người');
  assert.ok(framesOf(t, b, 'call.state').length >= 1);
  await act(t, b, callId, 'leave');
  const { c, ps } = await rowsOf(t, callId);
  assert.equal(c.endReason, 'hangup');
  assert.ok(c.endedAt);
  assert.ok(ps.every((p) => p.leftAt));
  const ev = (await sysMsgs(t, cid)).find((e) => e.type === 'call_ended' && e.callId === callId);
  assert.ok(ev, 'có tin kết thúc');
  assert.ok(ev.durationSec >= 120 && ev.durationSec <= 130, `durationSec=${ev.durationSec}`);
  assert.equal(ev.kind, 'video');
  assert.equal((await act(t, b, callId, 'leave')).statusCode, 204);
});

test('Người gọi hủy trước khi ai nhấc → cuộc gọi nhỡ cho người kia', async () => {
  const a = await person(t, 'a12');
  const b = await person(t, 'b12');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await act(t, a, callId, 'leave');
  assert.ok((await sysMsgs(t, cid)).some((e) => e.type === 'call_missed' && e.callId === callId));
  assert.ok(framesOf(t, b, 'call.end').some((f) => f.callId === callId));
});

test('Cờ CHAT_ENABLED=false → /v1/calls trả 404', async () => {
  const off = await callApp({ CHAT_ENABLED: 'false' });
  try {
    const a = await person(off, 'off1');
    const r = await off.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: a.headers });
    assert.equal(r.statusCode, 404);
  } finally {
    await off.close();
  }
});
