import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { CallJoinInfoSchema, IceServersResponseSchema } from '@vietlearning/contracts/api';
import { schema } from '../dist/db/client.js';
import { act, callApp, dm, iceReq, inCall, person, startCall } from './call-helpers.mjs';

/** Dự án 4 Task 13 — TurnProvider (none/static/cloudflare), ngân sách TURN, CallBackend thay được */
const SECRET = 'cf-secret-token-ZZZ-9f8e7d';
const KEY_ID = 'cf-key-id-123';
const hasTurn = (servers) => servers.some((s) => [].concat(s.urls).some((x) => /^turns?:/.test(x)));

function logSink() {
  const lines = [];
  const stream = new Writable({ write: (c, _e, cb) => (lines.push(c.toString()), cb()) });
  return { lines, opts: { level: 'trace', stream } };
}

test('none: chỉ STUN, relayAvailable=false', async () => {
  const t = await callApp({ TURN_PROVIDER: 'none' });
  try {
    const a = await person(t, 'n1');
    const { callId } = await inCall(t, a, 'n1p');
    const r = await iceReq(t, a, callId);
    assert.equal(r.statusCode, 200);
    const body = IceServersResponseSchema.parse(r.json());
    assert.equal(body.relayAvailable, false);
    assert.ok(body.iceServers.length >= 1);
    assert.equal(hasTurn(body.iceServers), false);
    assert.ok(body.iceServers.every((s) => !s.username && !s.credential));
  } finally {
    await t.close();
  }
});

test('static: trả cấu hình thử (turn:/turns:, tài khoản thử) cộng STUN', async () => {
  const t = await callApp({ TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:127.0.0.1:3478?transport=udp,turns:127.0.0.1:443', TURN_STATIC_USER: 'u', TURN_STATIC_CREDENTIAL: 'p' });
  try {
    const a = await person(t, 's1');
    const { callId } = await inCall(t, a, 's1p');
    const body = IceServersResponseSchema.parse((await iceReq(t, a, callId)).json());
    assert.equal(body.relayAvailable, true);
    const turn = body.iceServers.find((s) => [].concat(s.urls).some((x) => x.startsWith('turn')));
    assert.deepEqual([].concat(turn.urls), ['turn:127.0.0.1:3478?transport=udp', 'turns:127.0.0.1:443']);
    assert.equal(turn.username, 'u');
    assert.equal(turn.credential, 'p');
    assert.ok(body.iceServers.some((s) => [].concat(s.urls).some((x) => x.startsWith('stun:'))));
  } finally {
    await t.close();
  }
});

test('cloudflare (fetch giả): gọi API phía server bằng khóa, TTL 1 giờ; khóa KHÔNG lọt vào phản hồi/log; lỗi cũng không lộ khóa', async () => {
  const calls = [];
  let mode = 'ok';
  const fakeFetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (mode === 'fail') throw new Error(`boom authorization ${init.headers.authorization} ${SECRET}`);
    return new Response(
      JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478', 'turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'tmpuser', credential: 'tmpcred' }] }),
      { status: 201, headers: { 'content-type': 'application/json' } }
    );
  };
  const sink = logSink();
  const t = await callApp({ TURN_PROVIDER: 'cloudflare', CF_TURN_KEY_ID: KEY_ID, CF_TURN_API_TOKEN: SECRET }, { logger: sink.opts, calls: { fetch: fakeFetch } });
  try {
    const a = await person(t, 'c1');
    const { callId } = await inCall(t, a, 'c1p');
    calls.length = 0; // bỏ lần gọi lúc start (join info) để đếm riêng lần /ice
    const r = await iceReq(t, a, callId);
    assert.equal(r.statusCode, 200, r.body);
    const body = IceServersResponseSchema.parse(r.json());
    assert.equal(body.ttlSec, 3600);
    assert.equal(body.relayAvailable, true);
    assert.ok(hasTurn(body.iceServers));
    assert.equal(calls.length, 1);
    assert.ok(calls[0].url.includes(KEY_ID), 'gọi theo ID khóa');
    assert.equal(calls[0].init.headers.authorization, `Bearer ${SECRET}`);
    assert.equal(JSON.parse(calls[0].init.body).ttl, 3600);
    assert.ok(!r.body.includes(SECRET) && !r.body.includes(KEY_ID));
    // lỗi: ném kèm khóa trong thông điệp → bắt, lùi về STUN-only, không lộ khóa ở phản hồi/log
    mode = 'fail';
    const b = await person(t, 'c2');
    const { callId: callB } = await inCall(t, b, 'c2p');
    const r2 = await iceReq(t, b, callB);
    assert.equal(r2.statusCode, 200);
    const body2 = IceServersResponseSchema.parse(r2.json());
    assert.equal(body2.relayAvailable, false);
    assert.equal(hasTurn(body2.iceServers), false);
    assert.ok(!r2.body.includes(SECRET));
    await t.app.close();
    t.closed = true;
    const all = sink.lines.join('\n');
    assert.ok(!all.includes(SECRET), 'khóa không có trong log');
    assert.ok(!all.includes('tmpcred'), 'thông tin tạm không có trong log');
  } finally {
    if (!t.closed) await t.close();
    else await t.dbp.close();
  }
});

test('Ngân sách: 70% cảnh báo, 100% ngừng cấp TURN (relayAvailable=false, không gọi nhà cung cấp)', async () => {
  let fetches = 0;
  const fakeFetch = async () => (
    fetches++,
    new Response(JSON.stringify({ iceServers: [{ urls: ['turn:t.example:3478'], username: 'u', credential: 'c' }] }), { status: 201 })
  );
  // 0,01 GB = 10 MB; gọi video ≈ 0,125 MB mỗi giây relay ⇒ 56 s = 70%
  const t = await callApp({ TURN_PROVIDER: 'cloudflare', CF_TURN_KEY_ID: KEY_ID, CF_TURN_API_TOKEN: SECRET, TURN_MONTHLY_BUDGET_GB: '0.01' }, { calls: { fetch: fakeFetch } });
  try {
    const a = await person(t, 'b1');
    const b = await person(t, 'b2');
    const cid = await dm(t, a, b);
    const { callId } = (await startCall(t, a, cid, 'video')).json();
    assert.equal(t.app.calls.budget.warnings.length, 0);
    const db = await t.dbp.get();
    assert.equal((await act(t, b, callId, 'join')).statusCode, 200);
    const { and, eq } = await import('drizzle-orm');
    const onlyA = (n) => db.update(schema.callParticipants).set({ relaySeconds: n }).where(and(eq(schema.callParticipants.callId, callId), eq(schema.callParticipants.userId, a.userId)));
    await onlyA(60); // 7,5 MB = 75% (kết quả ngân sách được nhớ 60 giây)
    t.advance(61_000);
    const r1 = IceServersResponseSchema.parse((await iceReq(t, b, callId)).json());
    assert.equal(r1.relayAvailable, true, 'còn dưới 100%');
    assert.ok(t.app.calls.budget.warnings.some((w) => w.pct >= 70 && w.pct < 100), 'đã cảnh báo ở 70%');
    const before = fetches;
    await onlyA(100); // 12,5 MB ≥ 100%
    t.advance(61_000);
    const r2 = IceServersResponseSchema.parse((await iceReq(t, b, callId)).json());
    assert.equal(r2.relayAvailable, false);
    assert.equal(hasTurn(r2.iceServers), false);
    assert.ok(r2.iceServers.length >= 1, 'vẫn có STUN');
    assert.equal(fetches, before, 'hết ngân sách thì không gọi Cloudflare (không phát sinh hóa đơn)');
    assert.ok(t.app.calls.budget.warnings.some((w) => w.pct >= 100));
    // vào cuộc gọi khi hết ngân sách: join info không có TURN
    const j = await act(t, b, callId, 'join');
    assert.equal(hasTurn(j.json().join.iceServers), false);
    // sang tháng mới: tính lại từ 0
    t.advance(32 * 86_400_000);
    const r3 = IceServersResponseSchema.parse((await iceReq(t, b, callId)).json());
    assert.equal(r3.relayAvailable, true);
  } finally {
    await t.close();
  }
});

test('Hạn 3 giờ relay/ngày/người: người vượt chỉ còn STUN, người khác vẫn có TURN', async () => {
  const t = await callApp({ TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:127.0.0.1:3478', TURN_STATIC_USER: 'u', TURN_STATIC_CREDENTIAL: 'p' });
  try {
    const a = await person(t, 'd1');
    const b = await person(t, 'd2');
    const c = await person(t, 'd3');
    const cid = await dm(t, a, b);
    const { callId } = (await startCall(t, a, cid)).json();
    const { callId: callC } = await inCall(t, c, 'd3p');
    const db = await t.dbp.get();
    const { and, eq } = await import('drizzle-orm');
    await db.update(schema.callParticipants).set({ relaySeconds: 3 * 3600 }).where(and(eq(schema.callParticipants.callId, callId), eq(schema.callParticipants.userId, a.userId)));
    assert.equal(IceServersResponseSchema.parse((await iceReq(t, a, callId)).json()).relayAvailable, false);
    assert.equal(IceServersResponseSchema.parse((await iceReq(t, c, callC)).json()).relayAvailable, true);
  } finally {
    await t.close();
  }
});

test('POST /v1/calls/:id/stats: cộng relay_seconds nhưng kẹp theo thời gian thực đã ở trong cuộc; người ngoài bị từ chối', async () => {
  const t = await callApp({ TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:127.0.0.1:3478', TURN_STATIC_USER: 'u', TURN_STATIC_CREDENTIAL: 'p' });
  try {
    const a = await person(t, 'e1');
    const b = await person(t, 'e2');
    const out = await person(t, 'e3');
    const cid = await dm(t, a, b);
    const { callId } = (await startCall(t, a, cid)).json();
    t.advance(30_000);
    const stat = (u, relaySeconds) => act(t, u, callId, 'stats', { relaySeconds });
    assert.equal((await stat(a, 20)).statusCode, 204);
    const rows = async () => (await (await t.dbp.get()).select().from(schema.callParticipants)).filter((p) => p.callId === callId);
    assert.equal((await rows()).find((p) => p.userId === a.userId).relaySeconds, 20);
    assert.equal((await stat(a, 5000)).statusCode, 204);
    const v = (await rows()).find((p) => p.userId === a.userId).relaySeconds;
    assert.ok(v >= 20 && v <= 40, `kẹp theo thời gian thực: ${v}`);
    assert.equal((await stat(a, 10)).statusCode, 204);
    assert.equal((await rows()).find((p) => p.userId === a.userId).relaySeconds, v, 'không giảm');
    assert.equal((await stat(out, 10)).statusCode, 403);
    assert.equal((await act(t, a, callId, 'stats', { relaySeconds: -1 })).statusCode, 400);
  } finally {
    await t.close();
  }
});

test('Thay MeshBackend bằng FakeSfuBackend: các route vẫn chạy, hợp đồng đúng, không sửa mã ngoài CallBackend', async () => {
  const created = [];
  const sfu = {
    createRoom: async (c) => void created.push(c.id),
    joinInfo: async (c, userId) => ({ mode: 'sfu', url: 'wss://sfu.example/room', token: `tok-${userId}`, roomName: c.id })
  };
  const t = await callApp({}, { calls: { backend: sfu } });
  try {
    const a = await person(t, 'f1');
    const b = await person(t, 'f2');
    const cid = await dm(t, a, b);
    const r = await startCall(t, a, cid);
    assert.equal(r.statusCode, 200, r.body);
    const { callId, join } = r.json();
    CallJoinInfoSchema.parse(join);
    assert.equal(join.mode, 'sfu');
    assert.deepEqual(created, [callId]);
    const j = await act(t, b, callId, 'join');
    assert.equal(j.statusCode, 200);
    assert.equal(j.json().join.token, `tok-${b.userId}`);
    assert.equal(j.json().participants.length, 2);
    await act(t, a, callId, 'leave');
    await act(t, b, callId, 'leave');
    const { calls } = schema;
    const [row] = (await (await t.dbp.get()).select().from(calls)).filter((c) => c.id === callId);
    assert.ok(row.endedAt);
  } finally {
    await t.close();
  }
});
