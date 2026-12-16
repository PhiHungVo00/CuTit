import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { schema } from '../dist/db/client.js';
import { act, callApp, dm, framesOf, group, iceReq, inCall, person, rowsOf, startCall } from './call-helpers.mjs';
import { call } from './chat-helpers.mjs';

/** Dự án 4 Task 13 — các điểm từ review Codex trên PR #73 */
let t;
before(async () => {
  t = await callApp();
});
after(() => t.close());

test('Vào lại cuộc gọi (join lặp / call.join) dùng chung hạn 30 lần cấp ICE/giờ', async () => {
  const a = await person(t, 'rj-a');
  const { callId } = await inCall(t, a, 'rj-b');
  for (let i = 0; i < 29; i++) assert.equal((await iceReq(t, a, callId)).statusCode, 200);
  assert.equal((await act(t, a, callId, 'join')).statusCode, 200, 'lần thứ 30');
  const r = await act(t, a, callId, 'join');
  assert.equal(r.statusCode, 429);
  await t.app.calls.handleFrame(a.userId, { t: 'call.join', callId });
  assert.ok(framesOf(t, a, 'error').some((e) => e.code === 'call_rate' && e.ref === callId));
});

test('Rời rồi vào lại: relay_seconds của các lượt cộng dồn (không bị kẹp theo lượt mới)', async () => {
  // gọi nhóm: 1-1 kết thúc ngay khi một bên rời nên không vào lại được
  const { owner: a, ms: [peer], cid } = await group(t, 'rs', 1);
  const { callId } = (await startCall(t, a, cid)).json();
  await act(t, peer, callId, 'join');
  t.advance(60_000);
  assert.equal((await act(t, peer, callId, 'stats', { relaySeconds: 60 })).statusCode, 204);
  await act(t, peer, callId, 'leave');
  assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
  t.advance(60_000);
  assert.equal((await act(t, peer, callId, 'stats', { relaySeconds: 120 })).statusCode, 204);
  const { ps } = await rowsOf(t, callId);
  assert.equal(ps.find((p) => p.userId === peer.userId).relaySeconds, 120);
});

test('Thành viên bị xóa khỏi nhóm giữa cuộc gọi: không nhận/gửi call.signal và không được cấp ICE', async () => {
  const { owner, ms, cid } = await group(t, 'rm', 2);
  const [x, y] = ms;
  const { callId } = (await startCall(t, owner, cid, 'voice', [x.userId, y.userId])).json();
  await act(t, x, callId, 'join');
  await act(t, y, callId, 'join');
  const sig = (to) => ({ t: 'call.signal', callId, to, data: { sdp: 's' } });
  await t.app.calls.handleFrame(x.userId, sig(y.userId));
  assert.equal(framesOf(t, y, 'call.signal').length, 1, 'trước khi bị xóa: chuyển được');
  const del = await call(t, owner, 'DELETE', `/v1/chat/groups/${cid}/members/${x.userId}`);
  assert.equal(del.statusCode, 204, del.body);
  await t.app.calls.handleFrame(x.userId, sig(y.userId));
  await t.app.calls.handleFrame(y.userId, sig(x.userId));
  assert.equal(framesOf(t, y, 'call.signal').length, 1, 'người bị xóa không gửi được nữa');
  assert.equal(framesOf(t, x, 'call.signal').length, 0, 'người bị xóa không nhận được');
  assert.equal((await iceReq(t, x, callId)).statusCode, 403);
  assert.equal((await iceReq(t, y, callId)).statusCode, 200);
});

test('Push cuộc gọi không thử lại cho cuộc gọi đã kết thúc', async () => {
  let sends = 0; // chỉ đếm tin "đang gọi"; tin hủy (call_end) là việc khác
  const provider = {
    name: 'fake',
    send: async (_tokens, msg) => {
      if (msg.data.type === 'call') sends++;
      throw new Error('temporary');
    }
  };
  const t2 = await callApp({}, { push: { provider, delayMs: 5, retryDelaysMs: [250] } });
  try {
    const a = await person(t2, 'pc-a');
    const b = await person(t2, 'pc-b');
    const cid = await dm(t2, a, b);
    const db = await t2.dbp.get();
    await db.insert(schema.pushTokens).values({ userId: b.userId, consentId: crypto.randomUUID(), token: `tok-${b.userId}`, platform: 'android', appBuild: 1, locale: 'vi', callActions: true });
    const { callId } = (await startCall(t2, a, cid)).json();
    await new Promise((r) => setTimeout(r, 60));
    assert.equal(sends, 1);
    await act(t2, a, callId, 'leave'); // cúp máy trước khi lần thử lại tới
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(sends, 1, 'không đẩy "đang gọi" cho cuộc gọi đã kết thúc');
  } finally {
    await t2.close();
  }
});

test('hf: ttlSec trả về là thời gian CÒN LẠI của credential đã cache', async () => {
  const body = JSON.stringify({ iceServers: [{ urls: ['stun:s.example:3478'] }, { urls: ['turn:t.example:3478'], username: 'u', credential: 'c' }] });
  const t2 = await callApp({ TURN_PROVIDER: 'hf', HF_TOKEN: 'tok-xxx' }, { calls: { fetch: async () => new Response(body, { status: 200 }) } });
  try {
    const a = await person(t2, 'ttl-a');
    const { callId } = await inCall(t2, a, 'ttl-b');
    assert.equal((await iceReq(t2, a, callId)).json().ttlSec, 600);
    t2.advance(470_000);
    const left = (await iceReq(t2, a, callId)).json().ttlSec;
    assert.ok(left >= 125 && left <= 135, `ttlSec còn lại = ${left}`);
  } finally {
    await t2.close();
  }
});

test('Hạn relay/ngày tính cả cuộc gọi bắt đầu trước nửa đêm UTC và kéo sang ngày mới', async () => {
  const t2 = await callApp({ TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:127.0.0.1:3478', TURN_STATIC_USER: 'u', TURN_STATIC_CREDENTIAL: 'p' });
  try {
    t2.advance(15 * 3600_000 + 59 * 60_000); // 23:59 UTC
    const a = await person(t2, 'mid-a');
    const { callId } = await inCall(t2, a, 'mid-b');
    t2.advance(2 * 60_000); // 00:01 ngày mới, cuộc gọi vẫn mở
    await (await t2.dbp.get()).update(schema.callParticipants).set({ relaySeconds: 3 * 3600 });
    assert.equal((await iceReq(t2, a, callId)).json().relayAvailable, false);
  } finally {
    await t2.close();
  }
});

test('/stats đồng thời không làm giảm tổng relay_seconds', async () => {
  const a = await person(t, 'st-a');
  const { callId } = await inCall(t, a, 'st-b');
  t.advance(200_000);
  await Promise.all([60, 120, 90, 30].map((s) => act(t, a, callId, 'stats', { relaySeconds: s })));
  const { ps } = await rowsOf(t, callId);
  assert.equal(ps.find((p) => p.userId === a.userId).relaySeconds, 120);
});
