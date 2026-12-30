import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeWav } from '@vietlearning/audio-dsp';
import { ttsCacheKey } from '../dist/cache/TTSCacheProxy.js';
import { FileAudioStore } from '../dist/services/tts/audioStore.js';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { makeApp } from './helpers.mjs';
import { PW, codeFor, createAdmin, enrollFully, fakeMail, login, makeAdminApp, post as adminPost, registerUser } from './admin-helpers.mjs';

const LOOPBACK = '127.0.0.1';
const CLIENT_IP = '198.51.100.7';
const FORWARDED_CHAIN = `203.0.113.9, ${CLIENT_IP}`;

async function boot(t, env = {}) {
  const ips = [];
  const fixture = () => randomBytes(32).toString('hex');
  const app = await makeApp({
    NODE_ENV: 'production',
    HOST: LOOPBACK,
    PGLITE_DIR: 'memory://',
    JWT_SECRET: fixture(),
    AUDIT_IP_SALT: fixture(),
    AUTH_OTP_PEPPER: fixture(),
    ...env
  }, {
    logger: { level: 'info', stream: { write(line) {
      const { req } = JSON.parse(line);
      if (req) ips.push(req.remoteAddress);
    } } }
  });
  t.after(() => app.close());

  async function loggedIp(remoteAddress, forwardedFor) {
    const res = await app.inject({ url: '/healthz', remoteAddress, headers: { 'x-forwarded-for': forwardedFor } });
    assert.equal(res.statusCode, 200);
    return ips.pop();
  }

  return { app, loggedIp };
}

test('production loopback ghi IP client từ chuỗi chuyển tiếp', async (t) => {
  const { loggedIp } = await boot(t);
  for (const forwardedFor of [FORWARDED_CHAIN, CLIENT_IP, `${LOOPBACK}, ${CLIENT_IP}`]) {
    await t.test(forwardedFor, async () => {
      assert.equal(await loggedIp(LOOPBACK, forwardedFor), CLIENT_IP);
    });
  }
});

test('production loopback dùng IP socket của kết nối ngoài loopback', async (t) => {
  const { loggedIp } = await boot(t);
  assert.equal(await loggedIp('192.0.2.10', CLIENT_IP), '192.0.2.10');
});

test('giới hạn theo IP client sau proxy loopback giữ bộ đếm riêng', async (t) => {
  const { app } = await boot(t, { APP_VERSION_RATE_LIMIT_PER_MINUTE: '2' });
  const version = async (forwardedFor) => (await app.inject({
    url: '/v1/app/version?channel=web&build=1',
    remoteAddress: LOOPBACK,
    headers: { 'x-forwarded-for': forwardedFor }
  })).statusCode;

  assert.equal(await version(FORWARDED_CHAIN), 200);
  assert.equal(await version(`203.0.113.10, ${CLIENT_IP}`), 200);
  assert.equal(await version(`203.0.113.11, ${CLIENT_IP}`), 429);
  assert.equal(await version('198.51.100.8'), 200);
});

test('production HOST 0.0.0.0 dùng IP socket khi danh sách proxy trống', async (t) => {
  const { loggedIp } = await boot(t, { HOST: '0.0.0.0' });
  assert.equal(await loggedIp('192.0.2.10', CLIENT_IP), '192.0.2.10');
});

test('production áp trần chặng cho mạng proxy đã cấu hình', async (t) => {
  const { loggedIp } = await boot(t, { HOST: '0.0.0.0', TRUST_PROXY_CIDRS: '192.0.2.0/24' });
  assert.equal(await loggedIp('::ffff:192.0.2.10', `${CLIENT_IP}, 192.0.2.11`), '192.0.2.11');
});

test('production cho phép tắt số chặng proxy', async (t) => {
  const { loggedIp } = await boot(t, { HOST: '0.0.0.0', TRUST_PROXY_CIDRS: '192.0.2.10', TRUST_PROXY_HOPS: '0' });
  assert.equal(await loggedIp('192.0.2.10', CLIENT_IP), '192.0.2.10');
});

test('giới hạn theo IP gom các địa chỉ IPv6 cùng mạng /64', async (t) => {
  const { app } = await boot(t, { APP_VERSION_RATE_LIMIT_PER_MINUTE: '1' });
  const version = async (remoteAddress) => (await app.inject({
    url: '/v1/app/version?channel=web&build=1',
    remoteAddress
  })).statusCode;
  assert.equal(await version('2001:db8:0:1::a'), 200);
  assert.equal(await version('2001:0db8:0000:0001:0000:0000:0000:000b'), 429);
  assert.equal(await version('2001:db8:0:2::a'), 200);
});

test('ngoài production chỉ ghi IP socket', async (t) => {
  const { loggedIp } = await boot(t, { NODE_ENV: 'test' });
  assert.equal(await loggedIp(LOOPBACK, CLIENT_IP), LOOPBACK);
});

const V6_A = '2001:db8:0:1::a';
const V6_B = '2001:0db8:0000:0001:0000:0000:0000:000b';
const V6_C = '2001:db8:0:1::c';
const V6_OTHER = '2001:db8:0:2::a';

test('đăng nhập mật khẩu gom bộ đếm theo /64 và tách khác /64', async (t) => {
  const ctx = await makeAdminApp();
  t.after(() => ctx.close());
  await registerUser(ctx, 'user.v6');
  const loginFrom = (remoteAddress, username, password) =>
    ctx.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress, payload: { username, password } });

  // Cặp (IP, tên): 5 lần sai từ V6_A khóa luôn V6_B cùng /64, V6_OTHER vẫn vào được
  for (let i = 0; i < 5; i++) assert.equal((await loginFrom(V6_A, 'user.v6', 'sai-mat-khau-1')).statusCode, 401);
  assert.equal((await loginFrom(V6_B, 'user.v6', PW)).statusCode, 429);
  assert.equal((await loginFrom(V6_OTHER, 'user.v6', PW)).statusCode, 200);

  // Đăng nhập đúng từ cùng /64 xóa bộ đếm cặp và trả lại lượt IP đã đếm trước
  const V6_D = '2001:db8:0:3::a';
  const V6_E = '2001:0db8:0000:0003::b';
  const V6_F = '2001:db8:0:3::c';
  for (let i = 0; i < 4; i++) assert.equal((await loginFrom(V6_D, 'user.v6', 'sai-mat-khau-1')).statusCode, 401);
  assert.equal((await loginFrom(V6_E, 'user.v6', PW)).statusCode, 200);
  // Nếu clear() không chuẩn hóa thì lượt sai thứ 2 từ V6_F sẽ vượt ngưỡng 5 và trả 429
  for (let i = 0; i < 2; i++) assert.equal((await loginFrom(V6_F, 'user.v6', 'sai-mat-khau-1')).statusCode, 401);
});

test('trần IP đăng nhập và sai mã đặt lại mật khẩu gom theo /64', async (t) => {
  const ctx = await makeAdminApp();
  t.after(() => ctx.close());
  const loginFrom = (remoteAddress, username) =>
    ctx.app.inject({ method: 'POST', url: '/v1/auth/login', remoteAddress, payload: { username, password: 'sai-mat-khau-1' } });

  // 30 lần sai từ nhiều tên khác nhau trên hai địa chỉ cùng /64
  for (let i = 0; i < 15; i++) assert.equal((await loginFrom(V6_A, `u.a.${i}`)).statusCode, 401);
  for (let i = 0; i < 15; i++) assert.equal((await loginFrom(V6_B, `u.b.${i}`)).statusCode, 401);
  assert.equal((await loginFrom(V6_C, 'u.c.0')).statusCode, 429);
  assert.equal((await loginFrom(V6_OTHER, 'u.d.0')).statusCode, 401);

  // Sai mã đặt lại mật khẩu: 10 lần trên cùng /64 => otp_locked, khác /64 => otp_invalid
  const resetFrom = (remoteAddress) =>
    ctx.app.inject({
      method: 'POST',
      url: '/v1/auth/password/reset-email',
      remoteAddress,
      payload: { usernameOrEmail: 'khong.co@example.com', code: '123456', newPassword: PW }
    });
  for (let i = 0; i < 5; i++) assert.equal((await resetFrom(V6_A)).json().error, 'otp_invalid');
  for (let i = 0; i < 5; i++) assert.equal((await resetFrom(V6_B)).json().error, 'otp_invalid');
  assert.equal((await resetFrom(V6_C)).json().error, 'otp_locked');
  assert.equal((await resetFrom(V6_OTHER)).json().error, 'otp_invalid');
});

test('gửi mã xác minh email (/v1/me/email/start) gom giới hạn IP theo /64', async (t) => {
  const mail = fakeMail(true);
  const ctx = await makeAdminApp({ MAIL_DAILY_CAP: '100', MAIL_USER_DAILY_CAP: '100' }, { mail });
  t.after(() => ctx.close());
  const u1 = await registerUser(ctx, 'user.mail.1');
  const u2 = await registerUser(ctx, 'user.mail.2');
  const startFrom = (user, remoteAddress, n) =>
    ctx.app.inject({
      method: 'POST',
      url: '/v1/me/email/start',
      remoteAddress,
      headers: { authorization: `Bearer ${user.appAccessToken}` },
      payload: { email: `m${n}@example.com`, currentPassword: PW }
    });
  // Tách 2 tài khoản để không chạm trần 10 lần/phút theo người dùng; chỉ kiểm trần IP 10/giờ
  for (let i = 0; i < 5; i++) assert.equal((await startFrom(u1, V6_A, i)).statusCode, 202);
  for (let i = 5; i < 10; i++) assert.equal((await startFrom(u2, V6_B, i)).statusCode, 202);
  const blocked = await startFrom(u2, V6_C, 10);
  assert.equal(blocked.statusCode, 429);
  assert.equal(blocked.json().error, 'rate_limited');
  assert.equal((await startFrom(u2, V6_OTHER, 11)).statusCode, 202);
});

test('đăng nhập quản trị và TOTP gom giới hạn IP theo /64 nhưng nhật ký audit giữ IP đầy đủ', async (t) => {
  const ctx = await makeAdminApp();
  t.after(() => ctx.close());
  await createAdmin(ctx, 'adm.one', 'owner');
  await createAdmin(ctx, 'adm.two', 'owner');
  // 5 lần sai (trộn hai tài khoản để không chạm ngưỡng theo tên) trên cùng /64
  for (let i = 0; i < 3; i++) assert.equal((await login(ctx, 'adm.one', 'sai-mat-khau-1', { remoteAddress: V6_A })).statusCode, 401);
  for (let i = 0; i < 2; i++) assert.equal((await login(ctx, 'adm.two', 'sai-mat-khau-1', { remoteAddress: V6_B })).statusCode, 401);
  assert.equal((await login(ctx, 'adm.two', PW, { remoteAddress: V6_C })).statusCode, 429);
  assert.equal((await login(ctx, 'adm.two', PW, { remoteAddress: V6_OTHER })).statusCode, 200);

  // Nhật ký audit giữ IP đầy đủ: hai địa chỉ cùng /64 cho ra hai ipHash khác nhau
  await ctx.app.adminAlerts.flush();
  const d = await ctx.db();
  const logs = await d.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'auth.failed'));
  const hashes = new Set(logs.map((r) => r.ipHash).filter(Boolean));
  assert.ok(hashes.has(ctx.app.audit.hashIp(V6_A)));
  assert.ok(hashes.has(ctx.app.audit.hashIp(V6_B)));
  assert.notEqual(ctx.app.audit.hashIp(V6_A), ctx.app.audit.hashIp(V6_B));

  // TOTP: trộn hai tài khoản để không chạm ngưỡng theo người dùng; cùng /64 dùng chung bộ đếm, khác /64 tách riêng
  const V6_T1 = '2001:db8:0:4::a';
  const V6_T2 = '2001:0db8:0000:0004::b';
  const V6_T3 = '2001:db8:0:4::c';
  const V6_T_OTHER = '2001:db8:0:5::a';
  await enrollFully(ctx, 'adm.one', { remoteAddress: V6_T_OTHER });
  const enrolledTwo = await enrollFully(ctx, 'adm.two', { remoteAddress: V6_T_OTHER });
  ctx.advance(31_000);
  const ticketOneRes = await login(ctx, 'adm.one', PW, { remoteAddress: V6_T_OTHER });
  const ticketTwoRes = await login(ctx, 'adm.two', PW, { remoteAddress: V6_T_OTHER });
  assert.equal(ticketOneRes.statusCode, 200);
  assert.equal(ticketTwoRes.statusCode, 200);
  const ticketOne = ticketOneRes.json().ticket;
  const ticketTwo = ticketTwoRes.json().ticket;
  for (let i = 0; i < 3; i++) {
    assert.equal((await adminPost(ctx, '/admin/v1/auth/totp', { ticket: ticketOne, code: '000000' }, { remoteAddress: V6_T1 })).statusCode, 401);
  }
  for (let i = 0; i < 2; i++) {
    assert.equal((await adminPost(ctx, '/admin/v1/auth/totp', { ticket: ticketTwo, code: '000000' }, { remoteAddress: V6_T2 })).statusCode, 401);
  }
  assert.equal((await adminPost(ctx, '/admin/v1/auth/totp', { ticket: ticketTwo, code: codeFor(enrolledTwo.secret, ctx.state.now) }, { remoteAddress: V6_T3 })).statusCode, 429);
  assert.equal((await adminPost(ctx, '/admin/v1/auth/totp', { ticket: ticketTwo, code: codeFor(enrolledTwo.secret, ctx.state.now) }, { remoteAddress: V6_T_OTHER })).statusCode, 200);
});

test('khách ẩn danh anon:<ip> (AUTH_REQUIRED=false) gom hạn mức theo /64', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'cutit-client-ip-tts-'));
  let app;
  t.after(async () => {
    try { await app?.close(); } finally { await rm(root, { recursive: true, force: true }); }
  });
  const audio = join(root, 'audio');
  const store = new FileAudioStore(audio);
  const wav = new Uint8Array(encodeWav(new Float32Array(1600).fill(0.1), 16000));
  // Tệp WAV kiểm thử có sẵn cho cả ba câu: không phụ thuộc nhà cung cấp hay tính phí khi 503.
  for (const text of ['aaaa', 'bb', 'cc']) {
    await store.write(ttsCacheKey({ text, voiceId: 'vi-VN-Standard-A', speed: 1, dialect: 'north' }), wav);
  }
  app = await makeApp({
    AUTH_REQUIRED: 'false', MAX_TTS_CHARS_PER_DAY: '5', PGLITE_DIR: 'memory://',
    TTS_PROVIDER: 'none', TTS_AUDIO_DIR: audio, BLOB_DIR: join(root, 'blob'), MEDIA_DIR: join(root, 'media')
  }, { tts: null });
  const synth = (remoteAddress, text) =>
    app.inject({ method: 'POST', url: '/v1/speech/synthesize', remoteAddress, payload: { text, dialect: 'north' } });
  const assertAudio = async (res) => {
    assert.equal(res.statusCode, 200);
    const file = await app.inject({ url: new URL(res.json().audioUrl).pathname });
    assert.equal(file.statusCode, 200);
    assert.deepEqual(file.rawPayload, Buffer.from(wav));
  };

  // 4 ký tự từ V6_A rồi 2 ký tự từ V6_B (cùng /64) => vượt hạn mức 5 => 429; V6_OTHER còn nguyên hạn mức
  const r1 = await synth(V6_A, 'aaaa');
  await assertAudio(r1);
  const r2 = await synth(V6_B, 'bb');
  assert.equal(r2.statusCode, 429);
  assert.equal(r2.json().error, 'quota_exceeded');
  const r3 = await synth(V6_OTHER, 'cc');
  await assertAudio(r3);
});
