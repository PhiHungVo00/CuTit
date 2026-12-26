import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { CallStartResponseSchema } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { act, callApp, dm, framesOf, group, iceReq, inCall, person, rowsOf, startCall, sysMsgs } from './call-helpers.mjs';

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
  await db.insert(schema.pushTokens).values({ userId: b.userId, consentId: crypto.randomUUID(), token: `tok-${b.userId}`, platform: 'android', appBuild: 1, locale: 'vi', callActions: true });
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
  await t.app.push.flush();
  const p = t.pushed.find((x) => x.tokens.includes(`tok-${b.userId}`));
  assert.ok(p, 'người không nối nhận push');
  assert.equal(p.msg.priority, 'high');
  assert.equal(p.msg.data.type, 'call');
  assert.equal(p.msg.data.callId, body.callId);
  assert.equal(p.msg.data.callKind, 'video', 'chạm thông báo mở đúng loại cuộc gọi');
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
  await db.insert(schema.pushTokens).values({ userId: b.userId, consentId: crypto.randomUUID(), token: `tok-${b.userId}`, platform: 'android', appBuild: 1, locale: 'en' });
  t.bus.setOnline(b.userId, true);
  t.pushed.length = 0;
  const r = await startCall(t, a, cid);
  await t.app.push.flush();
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

test('Không đủ điều kiện: chờ xóa / khách / khóa chat / bạn bị chặn → từ chối, không tạo cuộc gọi', async () => {
  const db = await t.dbp.get();
  const before = (await db.select().from(schema.calls)).length;
  const a = await person(t, 'a8');
  const b = await person(t, 'b8');
  const cid = await dm(t, a, b);
  t.gate.set(a.userId, 'pending_deletion');
  assert.equal((await startCall(t, a, cid)).json().error, 'account_pending_deletion');
  t.gate.set(a.userId, 'guest');
  assert.equal((await startCall(t, a, cid)).statusCode, 403);
  t.gate.set(a.userId, 'restricted');
  assert.equal((await startCall(t, a, cid)).json().error, 'chat_restricted');
  t.gate.set(a.userId, undefined);
  t.gate.set(b.userId, 'guest');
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
  t.gate.set(b.userId, 'guest');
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
  const { callId } = await inCall(t, a, 'a10p');
  for (let i = 0; i < 30; i++) {
    const r = await iceReq(t, a, callId);
    assert.equal(r.statusCode, 200, r.body);
  }
  const r = await iceReq(t, a, callId);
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
    const r = await iceReq(off, a, '00000000-0000-4000-8000-000000000000');
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().error, 'chat_disabled');
  } finally {
    await off.close();
  }
});

test('ICE/TURN chỉ cấp cho người ĐANG Ở TRONG cuộc gọi: người ngoài, người mới được mời, người đã rời, cuộc gọi đã kết thúc đều bị từ chối; phản hồi no-store', async () => {
  // gọi nhóm: để có "người đã rời" trong khi cuộc gọi còn mở
  const { owner: a, ms: [peer], cid } = await group(t, 'ice', 1);
  const { callId } = (await startCall(t, a, cid)).json();
  const out = await person(t, 'ice-out');
  const ok = await iceReq(t, a, callId);
  assert.equal(ok.statusCode, 200, ok.body);
  assert.match(String(ok.headers['cache-control']), /no-store/);
  const started = await startCall(t, out, await dm(t, out, await person(t, 'ice-o2')));
  assert.match(String(started.headers['cache-control']), /no-store/, 'start cũng có credential');
  const r1 = await iceReq(t, out, callId);
  assert.equal(r1.statusCode, 403);
  assert.equal(r1.json().error, 'not_a_member');
  assert.equal((await iceReq(t, peer, callId)).statusCode, 403, 'mới được mời, chưa vào');
  assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
  assert.equal((await iceReq(t, peer, callId)).statusCode, 200);
  await act(t, peer, callId, 'leave');
  assert.equal((await iceReq(t, peer, callId)).statusCode, 403, 'đã rời');
  await act(t, a, callId, 'leave');
  const ended = await iceReq(t, a, callId);
  assert.equal(ended.statusCode, 404);
  assert.equal(ended.json().error, 'call_not_found');
  assert.equal((await iceReq(t, a, '00000000-0000-4000-8000-000000000000')).statusCode, 404);
  assert.equal((await t.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: a.headers })).statusCode, 404, 'đường cũ không còn');
  await act(t, out, started.json().callId, 'leave');
});

test('Vào cuộc gọi nhóm: chặn hai chiều với bất kỳ ai đang trong cuộc → từ chối, không chuyển tín hiệu', async () => {
  const { owner, ms, cid } = await group(t, 'gb', 3);
  const db = await t.dbp.get();
  await db.insert(schema.userBlocks).values({ blockerId: ms[0].userId, blockedId: owner.userId }); // ms0 đã chặn chủ nhóm
  await db.insert(schema.userBlocks).values({ blockerId: owner.userId, blockedId: ms[2].userId }); // chủ nhóm đã chặn ms2
  const { callId } = (await startCall(t, owner, cid)).json();
  const j0 = await act(t, ms[0], callId, 'join');
  assert.equal(j0.statusCode, 403);
  assert.equal(j0.json().error, 'blocked');
  const j2 = await act(t, ms[2], callId, 'join');
  assert.equal(j2.statusCode, 404);
  assert.equal(j2.json().error, 'peer_unavailable');
  await t.app.calls.handleFrame(owner.userId, { t: 'call.signal', callId, to: ms[0].userId, data: { sdp: 'x' } });
  assert.equal(framesOf(t, ms[0], 'call.signal').length, 0);
  assert.equal((await act(t, ms[1], callId, 'join')).statusCode, 200, 'người không liên quan vẫn vào được');
  // chặn giữa hai người KHÔNG ở trong cuộc gọi không ngăn ai (ms1 ↔ ms0 không liên quan tới ms1 trong cuộc)
  await act(t, ms[1], callId, 'leave');
  await act(t, owner, callId, 'leave');
});

test('Vào cuộc gọi 1-1: chặn (cả hai chiều) hoặc hủy kết bạn trong lúc chuông → từ chối', async () => {
  const db = await t.dbp.get();
  const mk = async (n) => {
    const a = await person(t, `jb-a${n}`);
    const b = await person(t, `jb-b${n}`);
    const cid = await dm(t, a, b);
    return { a, b, callId: (await startCall(t, a, cid)).json().callId };
  };
  const one = await mk(1);
  await db.insert(schema.userBlocks).values({ blockerId: one.b.userId, blockedId: one.a.userId });
  const r1 = await act(t, one.b, one.callId, 'join');
  assert.equal(r1.statusCode, 403);
  assert.equal(r1.json().error, 'blocked');
  const two = await mk(2);
  await db.insert(schema.userBlocks).values({ blockerId: two.a.userId, blockedId: two.b.userId });
  const r2 = await act(t, two.b, two.callId, 'join');
  assert.equal(r2.statusCode, 404);
  assert.equal(r2.json().error, 'peer_unavailable');
  const three = await mk(3);
  await db.delete(schema.friendships);
  const r3 = await act(t, three.b, three.callId, 'join');
  assert.equal(r3.statusCode, 404);
  assert.equal(r3.json().error, 'peer_unavailable');
});

test('1-1 đã nhấc máy: một bên rời thì cuộc gọi kết thúc (bên kia không kẹt "đang đổ chuông")', async () => {
  const t = await callApp();
  const a = await person(t, 'roi-a');
  const { callId, peer } = await inCall(t, a, 'roi-b');
  assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
  t.bus.clear();
  assert.equal((await act(t, peer, callId, 'leave')).statusCode, 204);
  const { c, ps } = await rowsOf(t, callId);
  assert.equal(c.endReason, 'hangup');
  assert.ok(c.endedAt);
  assert.ok(ps.every((p) => p.leftAt), 'mọi người đều đã rời');
  assert.equal(framesOf(t, a, 'call.end')[0]?.reason, 'hangup');
  await t.close();
});

const cancelsFor = (token, callId) => t.pushed.filter((x) => x.tokens.includes(token) && x.msg.data.type === 'call_end' && x.msg.data.callId === callId);
const ringer = async (name) => {
  const p = await person(t, name);
  const db = await t.dbp.get();
  await db.insert(schema.pushTokens).values({ userId: p.userId, consentId: crypto.randomUUID(), token: `tok-${p.userId}`, platform: 'android', appBuild: 1, locale: 'vi', callActions: true });
  return p;
};

test('Người gọi gác sớm: người đã được đẩy chuông nhận tin hủy chỉ-dữ-liệu (kể cả khi đã mở app)', async () => {
  const a = await person(t, 'ca1');
  const b = await ringer('cb1');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  // 200 chỉ xác nhận cuộc gọi đã tạo. Chờ đúng tín hiệu gửi xong, không đoán theo tốc độ DB.
  await t.app.push.flush();
  const token = `tok-${b.userId}`;
  const sent = () => t.pushed.filter((x) => x.tokens.includes(token) && x.msg.data.callId === callId).map((x) => x.msg.data.type);
  assert.deepEqual(sent(), ['call'], 'nhà cung cấp đã nhận đúng lời mời');
  t.bus.setOnline(b.userId, true); // mở app sau khi thông báo đã hiện
  await act(t, a, callId, 'leave');
  await t.app.push.flush();
  const [c] = cancelsFor(`tok-${b.userId}`, callId);
  assert.deepEqual(sent(), ['call', 'call_end'], 'đúng một lệnh hủy sau lời mời');
  assert.ok(c, 'có tin hủy');
  assert.deepEqual(c.msg.data, { type: 'call_end', callId });
  assert.equal(c.msg.channel, 'calls', "kênh calls ⇒ FCM chỉ-dữ-liệu");
  assert.equal(c.msg.collapseKey, `call:${callId}`);
  t.bus.setOnline(b.userId, false);
});

test('Gác trước khi kịp gửi chuông: không đẩy lời mời trễ, không đẩy cả lệnh hủy rỗng', async () => {
  const a = await person(t, 'ca-before');
  const b = await ringer('cb-before');
  const cid = await dm(t, a, b);
  let cancelled;
  // Phát hủy cùng lượt với lời mời, trước khi Promise gửi chuông chạy. DB vẫn mở để kiểm đúng chốt hủy.
  const off = t.bus.subscribe((users, frame) => {
    if (frame.t === 'call.invite' && users.includes(b.userId)) {
      cancelled = frame.callId;
      t.bus.publish(users, { t: 'call.end', callId: frame.callId, reason: 'hangup' });
    }
  });
  try {
    const { callId } = (await startCall(t, a, cid)).json();
    assert.ok(callId);
    assert.equal(cancelled, callId);
    await t.app.push.flush();
    assert.equal(t.pushed.some((x) => x.msg.data.callId === callId), false);
    await act(t, a, callId, 'leave');
    await t.app.push.flush();
    assert.equal(t.pushed.some((x) => x.msg.data.callId === callId), false);
  } finally {
    off();
  }
});

test('Hết 45 giây không ai nhấc cũng gửi tin hủy; người không được đẩy chuông thì không', async () => {
  const a = await person(t, 'ca2');
  const b = await ringer('cb2');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await t.app.push.flush();
  t.advance(46_000);
  await t.app.calls.sweep();
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${b.userId}`, callId).length, 1);

  const c = await ringer('cb3');
  const cid2 = await dm(t, a, c);
  t.bus.setOnline(c.userId, true);
  const second = (await startCall(t, a, cid2)).json().callId;
  await act(t, a, second, 'leave');
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${c.userId}`, second).length, 0);
  t.bus.setOnline(c.userId, false);
});

test('APK cũ không có bằng chứng đồng ý: không nhận chuông hoặc tin hủy', async () => {
  const a = await person(t, 'la1');
  const b = await person(t, 'lb1');
  const cid = await dm(t, a, b);
  const db = await t.dbp.get();
  await db.insert(schema.pushTokens).values({ userId: b.userId, token: `old-${b.userId}`, platform: 'android', appBuild: 1, locale: 'vi' });
  const { callId } = (await startCall(t, a, cid, 'voice')).json();
  await t.app.push.flush();
  const ring = t.pushed.find((x) => x.tokens.includes(`old-${b.userId}`) && x.msg.data.type === 'call');
  assert.equal(ring, undefined, 'không tự động bật push trên máy cũ');
  await act(t, a, callId, 'leave');
  await t.app.push.flush();
  assert.equal(cancelsFor(`old-${b.userId}`, callId).length, 0, 'APK cũ không hiểu call_end');
});

test('Chỉ gửi tin dữ liệu và tin hủy đến máy đã đồng ý, không lan sang máy khác cùng tài khoản', async () => {
  const a = await person(t, 'la2');
  const b = await ringer('lb2');
  const cid = await dm(t, a, b);
  const db = await t.dbp.get();
  await db.insert(schema.pushTokens).values({ userId: b.userId, token: `old-${b.userId}`, platform: 'android', appBuild: 1, locale: 'vi' });
  const { callId } = (await startCall(t, a, cid)).json();
  await t.app.push.flush();
  const rings = t.pushed.filter((x) => x.msg.data.type === 'call' && x.msg.data.callId === callId);
  const newer = rings.find((x) => x.tokens.includes(`tok-${b.userId}`));
  const older = rings.find((x) => x.tokens.includes(`old-${b.userId}`));
  assert.ok(newer);
  assert.equal(older, undefined);
  assert.ok(!newer.msg.displayed, 'máy mới tự vẽ nút Trả lời/Từ chối');
  assert.ok(!newer.tokens.includes(`old-${b.userId}`), 'không trộn hai loại trong một mẻ');
  await act(t, a, callId, 'leave');
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${b.userId}`, callId).length, 1);
  assert.equal(cancelsFor(`old-${b.userId}`, callId).length, 0);
});

test('Khi bạn nhấc máy: thu chuông ngay ở các máy khác cùng tài khoản, không gửi lại khi gác', async () => {
  const a = await person(t, 'ca-joined');
  const b = await ringer('cb-joined');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${b.userId}`, callId).length, 0);
  assert.equal((await act(t, b, callId, 'join')).statusCode, 200);
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${b.userId}`, callId).length, 1);
  await act(t, a, callId, 'leave');
  await t.app.push.flush();
  assert.equal(cancelsFor(`tok-${b.userId}`, callId).length, 1);
});

test('Tạm tắt friendCalls lúc chạy: chặn mở cuộc gọi mới nhưng vẫn nhận /stats của cuộc gọi đang mở', async () => {
  const paused = await callApp();
  try {
    const a = await person(paused, 'pause-a');
    const b = await person(paused, 'pause-b');
    const cid = await dm(paused, a, b);
    const { callId } = (await startCall(paused, a, cid)).json();
    paused.advance(30_000);
    const db = await paused.dbp.get();
    await db.insert(schema.adminRuntimeSettings).values({ id: 1, overrides: { friendCalls: false } })
      .onConflictDoUpdate({ target: schema.adminRuntimeSettings.id, set: { overrides: { friendCalls: false } } });
    // Cuộc gọi mới bị chặn
    assert.equal((await startCall(paused, b, cid)).statusCode, 404);
    // Cuộc gọi đang mở vẫn báo cáo relaySeconds được để không hụt đo đạc ngân sách TURN
    assert.equal((await act(paused, a, callId, 'stats', { relaySeconds: 20 })).statusCode, 204);
    const { ps } = await rowsOf(paused, callId);
    assert.equal(ps.find((p) => p.userId === a.userId)?.relaySeconds, 20);
  } finally {
    await paused.close();
  }
});
