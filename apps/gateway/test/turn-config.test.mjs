import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../dist/config.js';
import { IceServersResponseSchema } from '@vietlearning/contracts/api';
import { callApp, person } from './call-helpers.mjs';

/** Dự án 4 Task 13 — cấu hình TURN thật tạm (static, nhiều địa chỉ) và ngân sách thập phân (gói thử 0,5 GB/tháng) */
test('TURN_MONTHLY_BUDGET_GB nhận số thập phân (0.4); TURN_PROVIDER=static đọc đủ biến', () => {
  const cfg = loadConfig({ NODE_ENV: 'test', TURN_PROVIDER: 'static', TURN_STATIC_URLS: 'turn:a.example:80, turn:a.example:80?transport=tcp,turn:a.example:443,turns:a.example:443?transport=tcp', TURN_STATIC_USER: 'u', TURN_STATIC_CREDENTIAL: 'p', TURN_MONTHLY_BUDGET_GB: '0.4' });
  assert.equal(cfg.TURN_MONTHLY_BUDGET_GB, 0.4);
  assert.equal(cfg.TURN_PROVIDER, 'static');
  assert.throws(() => loadConfig({ NODE_ENV: 'test', TURN_MONTHLY_BUDGET_GB: '0' }));
  assert.throws(() => loadConfig({ NODE_ENV: 'test', TURN_PROVIDER: 'static' }), /TURN_STATIC_URLS/);
});

test('static với 4 địa chỉ (có khoảng trắng quanh dấu phẩy) + STUN_URLS riêng + ngân sách 0.4 chạy được', async () => {
  const t = await callApp({
    TURN_PROVIDER: 'static',
    STUN_URLS: 'stun:s1.example:3478, stun:s2.example:3478',
    TURN_STATIC_URLS: 'turn:a.example:80, turn:a.example:80?transport=tcp,turn:a.example:443,turns:a.example:443?transport=tcp',
    TURN_STATIC_USER: 'u',
    TURN_STATIC_CREDENTIAL: 'p',
    TURN_MONTHLY_BUDGET_GB: '0.4'
  });
  try {
    const a = await person(t, 'tc1');
    const body = IceServersResponseSchema.parse((await t.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: a.headers })).json());
    assert.equal(body.relayAvailable, true);
    const turn = body.iceServers.find((s) => [].concat(s.urls).some((x) => x.startsWith('turn')));
    assert.deepEqual([].concat(turn.urls), ['turn:a.example:80', 'turn:a.example:80?transport=tcp', 'turn:a.example:443', 'turns:a.example:443?transport=tcp']);
    assert.equal(turn.username, 'u');
    assert.equal(turn.credential, 'p');
    const stun = body.iceServers.find((s) => [].concat(s.urls).every((x) => x.startsWith('stun:')));
    assert.deepEqual([].concat(stun.urls), ['stun:s1.example:3478', 'stun:s2.example:3478']);
  } finally {
    await t.close();
  }
});

// ---- TURN_PROVIDER=hf (fetch giả, không gọi mạng) ----
const HF_SECRET = 'hf_secret_token_QQQ_123';
const hfBody = () => JSON.stringify({ iceServers: [{ urls: ['stun:stun.cloudflare.com:3478'] }, { urls: ['turn:t.example:3478', 'turns:t.example:443?transport=tcp'], username: 'hu', credential: 'hc' }] });
const hfEnv = { TURN_PROVIDER: 'hf', HF_TOKEN: HF_SECRET, TURN_MONTHLY_BUDGET_GB: '8' };
const iceReq = (t, u) => t.app.inject({ method: 'GET', url: '/v1/calls/ice', headers: u.headers });

test('hf: cần HF_TOKEN; gọi GET kèm Bearer + ttl; cache, chỉ gọi lại khi còn < 20% TTL', async () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'test', TURN_PROVIDER: 'hf' }), /HF_TOKEN/);
  const calls = [];
  const fakeFetch = async (url, init) => (calls.push({ url: String(url), init }), new Response(hfBody(), { status: 200 }));
  const t = await callApp(hfEnv, { calls: { fetch: fakeFetch } });
  try {
    const a = await person(t, 'hf1');
    const b = await person(t, 'hf2');
    const r = await iceReq(t, a);
    const body = IceServersResponseSchema.parse(r.json());
    assert.equal(body.relayAvailable, true);
    assert.equal(body.ttlSec, 600);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.method, 'GET');
    assert.ok(calls[0].url.endsWith('/credentials?ttl=600'));
    assert.equal(calls[0].init.headers.authorization, `Bearer ${HF_SECRET}`);
    assert.ok(!r.body.includes(HF_SECRET));
    await iceReq(t, b);
    assert.equal(calls.length, 1, 'dùng cache');
    t.advance(470_000); // còn 130 s = 21,7% → vẫn cache
    await iceReq(t, b);
    assert.equal(calls.length, 1);
    t.advance(20_000); // còn 110 s = 18% < 20% → gọi lại
    await iceReq(t, b);
    assert.equal(calls.length, 2);
  } finally {
    await t.close();
  }
});

test('hf: 401/429/lỗi mạng → rơi về STUN (200), log cảnh báo không lộ token; ngân sách 100% thì không gọi dịch vụ', async () => {
  let mode = 401;
  const fakeFetch = async (_u, init) => {
    if (mode === 'throw') throw new Error(`boom ${init.headers.authorization}`);
    return new Response('{}', { status: mode });
  };
  const lines = [];
  const { Writable } = await import('node:stream');
  const stream = new Writable({ write: (c, _e, cb) => (lines.push(c.toString()), cb()) });
  const t = await callApp(hfEnv, { calls: { fetch: fakeFetch }, logger: { level: 'trace', stream } });
  try {
    for (const m of [401, 429, 'throw']) {
      mode = m;
      const a = await person(t, `hfe-${m}`);
      const r = await iceReq(t, a);
      assert.equal(r.statusCode, 200);
      const body = IceServersResponseSchema.parse(r.json());
      assert.equal(body.relayAvailable, false);
      assert.ok(body.iceServers.length >= 1);
    }
    assert.ok(!lines.join('\n').includes(HF_SECRET), 'token không có trong log');
    assert.ok(lines.join('\n').includes('turn issue failed'), 'có log cảnh báo');
  } finally {
    await t.close();
  }
  const calls = [];
  const t2 = await callApp({ ...hfEnv, TURN_MONTHLY_BUDGET_GB: '0.001' }, { calls: { fetch: async (u) => (calls.push(u), new Response(hfBody(), { status: 200 })) } });
  try {
    const { schema } = await import('../dist/db/client.js');
    const { dm, startCall } = await import('./call-helpers.mjs');
    const a = await person(t2, 'hfb1');
    const b = await person(t2, 'hfb2');
    await startCall(t2, a, await dm(t2, a, b), 'video');
    const before = calls.length;
    await (await t2.dbp.get()).update(schema.callParticipants).set({ relaySeconds: 600 });
    const body = IceServersResponseSchema.parse((await iceReq(t2, b)).json());
    assert.equal(body.relayAvailable, false);
    assert.equal(calls.length, before);
  } finally {
    await t2.close();
  }
});
