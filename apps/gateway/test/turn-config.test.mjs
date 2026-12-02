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
