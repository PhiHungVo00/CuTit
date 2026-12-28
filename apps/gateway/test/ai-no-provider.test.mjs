import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ChatEventSchema } from '@vietlearning/contracts';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { InMemoryGlobalQuotaStore, InMemoryQuotaStore } from '../dist/pipeline/QuotaStore.js';
import { makeApp, guest, testDbProvider } from './helpers.mjs';
import { fixtureAiProvider, tutorFixtureReply } from './fixtures/ai.mjs';

const SID = '7d444840-9dc0-11d1-b245-5ffdce74fad2';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]).toString('base64');
const BAD_IMAGE = Buffer.from('not an image '.repeat(20)).toString('base64');
const root = mkdtempSync(join(tmpdir(), 'cutit-no-provider-'));
const db = testDbProvider();
after(async () => { await db.close(); rmSync(root, { recursive: true, force: true }); });

// Phân biệt "không giữ hạn mức" với "giữ rồi hoàn": ghi lại MỌI thao tác ghi.
class TrackedQuota extends InMemoryQuotaStore {
  writes = [];
  async tryConsume(...args) { this.writes.push('reserve'); return super.tryConsume(...args); }
  async add(...args) { this.writes.push('add'); return super.add(...args); }
  async refund(...args) { this.writes.push('refund'); return super.refund(...args); }
}
class TrackedGlobalQuota extends InMemoryGlobalQuotaStore {
  writes = [];
  async tryConsume(...args) { this.writes.push('reserve'); return super.tryConsume(...args); }
  async add(...args) { this.writes.push('add'); return super.add(...args); }
  async refund(...args) { this.writes.push('refund'); return super.refund(...args); }
}
const caps = ['turn', 'llm', 'vision'];
const zero = { user: { turn: 0, llm: 0, vision: 0 }, global: { turn: 0, llm: 0, vision: 0 } };
async function isolated(nodeEnv = 'test', opts = {}, limits = {}) {
  const quotaStore = new TrackedQuota();
  const globalQuotaStore = new TrackedGlobalQuota();
  // Chỉ cấu hình test cục bộ, gồm cả khóa giả dành riêng cho ca NODE_ENV=production.
  // Không lấy process.env hay khóa provider thực tế.
  const app = await makeApp({
    NODE_ENV: nodeEnv, AUTH_REQUIRED: 'true', PGLITE_DIR: 'memory://', BLOB_DIR: root,
    TTS_AUDIO_DIR: join(root, 'audio'), MEDIA_DIR: join(root, 'media'), CHAT_ENABLED: 'false', ADMIN_API_ENABLED: 'false',
    JWT_SECRET: 'j'.repeat(40), AUDIT_IP_SALT: 'a'.repeat(40), AUTH_OTP_PEPPER: 'o'.repeat(40),
    MAIL_PROVIDER: 'none', PUSH_PROVIDER: 'none', TURN_PROVIDER: 'none', TTS_PROVIDER: 'none',
    GUEST_QUOTA_FACTOR: '1', MAX_CHAT_TURNS_PER_DAY: '10', GLOBAL_MAX_TURNS_PER_DAY: '100',
    MAX_LLM_TOKENS_PER_DAY: '10000', GLOBAL_MAX_LLM_TOKENS_PER_DAY: '100000', GLOBAL_MAX_VISION_PER_DAY: '100', ...limits
  }, { db, quotaStore, globalQuotaStore, logger: false, stt: null, sttConsent4: null, tts: null, ...opts });
  const g = await guest(app);
  return { app, headers: g.headers, id: g.body.userId, quotaStore, globalQuotaStore };
}
const turn = (ctx, { stream = true, image, payload = {}, headers = ctx.headers } = {}) => ctx.app.inject({
  method: 'POST', url: '/v1/chat/turn', headers: { ...headers, accept: stream ? 'text/event-stream' : 'application/json' },
  payload: { sessionId: SID, userText: 'xin chào', ...(image ? { imageBase64: image } : {}), ...payload }
});
const label = (ctx, image = JPEG, headers = ctx.headers) => ctx.app.inject({
  method: 'POST', url: '/v1/vision/label', headers, payload: { imageBase64: image }
});
const events = response => response.body.split('\n\n').filter(Boolean).map(chunk => ChatEventSchema.parse(JSON.parse(chunk.replace(/^data: /, ''))));
async function usage(ctx) {
  const user = {}; const global = {};
  for (const cap of caps) {
    user[cap] = await ctx.quotaStore.get(ctx.id, cap);
    global[cap] = await ctx.globalQuotaStore.get(cap);
  }
  return { user, global };
}
const noWrites = ctx => {
  assert.deepEqual(ctx.quotaStore.writes, [], 'không giữ/hoàn/cộng hạn mức cá nhân');
  assert.deepEqual(ctx.globalQuotaStore.writes, [], 'không giữ/hoàn/cộng trần chung');
};
function unavailable(response) {
  assert.equal(response.statusCode, 503, response.body);
  assert.match(response.headers['content-type'], /application\/json/);
  const body = response.json();
  assert.equal(body.error, 'llm_busy');
  assert.equal(response.headers['x-ai-provider'], undefined);
  for (const field of ['reply', 'transcript', 'correctedText', 'correction', 'uiBlocks', 'items', 'mock', 'turnId', 'remaining']) {
    assert.equal(body[field], undefined, `không có kết quả giả: ${field}`);
  }
  assert.doesNotMatch(response.body, /data: |"type":"token"|"type":"done"/);
}

for (const nodeEnv of ['development', 'production', 'test']) {
  test(`${nodeEnv}: mặc định không có AI => 503 JSON trước SSE/legacy/ảnh, không phát sinh thao tác hạn mức`, async () => {
    // Không truyền llm/vision: kiểm chính đường registry không có cấu hình, không phải mock của test.
    const ctx = await isolated(nodeEnv, {}, { MAX_CHAT_TURNS_PER_DAY: '1', GLOBAL_MAX_TURNS_PER_DAY: '1', GLOBAL_MAX_VISION_PER_DAY: '1' });
    try {
      unavailable(await turn(ctx)); unavailable(await turn(ctx, { stream: false }));
      unavailable(await turn(ctx, { image: JPEG })); unavailable(await turn(ctx, { image: JPEG, stream: false }));
      unavailable(await label(ctx));
      assert.deepEqual(await usage(ctx), zero); noWrites(ctx);

      assert.equal((await turn(ctx, { headers: {} })).statusCode, 401);
      assert.equal((await label(ctx, JPEG, {})).statusCode, 401);
      assert.equal((await turn(ctx, { payload: { sessionId: 'invalid' } })).statusCode, 400);
      assert.equal((await turn(ctx, { payload: { scenarioId: 'unknown-scenario' } })).statusCode, 404);
      assert.equal((await turn(ctx, { image: BAD_IMAGE })).statusCode, 415);
      assert.equal((await label(ctx, BAD_IMAGE)).statusCode, 415);
      assert.equal((await label(ctx, 'data:image/jpeg;base64,' + JPEG)).statusCode, 400);
      noWrites(ctx);

      // Hết trần cũng không được gọi reserve rồi trả 429 thay vì thiếu provider.
      await ctx.quotaStore.tryConsume(ctx.id, 'turn', 1, 1);
      await ctx.globalQuotaStore.tryConsume('turn', 1, 1);
      await ctx.globalQuotaStore.tryConsume('vision', 1, 1);
      const before = await usage(ctx);
      ctx.quotaStore.writes.length = 0; ctx.globalQuotaStore.writes.length = 0;
      unavailable(await turn(ctx, { image: JPEG })); unavailable(await label(ctx));
      assert.deepEqual(await usage(ctx), before); noWrites(ctx);
    } finally { await ctx.app.close(); }
  });
}

test('chỉ có Vision: chữ lỗi không giữ hạn mức, chat ảnh SSE/JSON và nhãn gọi đúng adapter đã tiêm', async () => {
  const answer = { ...tutorFixtureReply('Đây là quả cam.'), correction: { original: 'xin chào', corrected: 'Xin chào ạ', explanation: 'Lời sửa test' } };
  const fixture = fixtureAiProvider(req => req.schema.properties.items ? { items: [{ vi: 'quả cam', en: 'orange' }] } : answer, 'test-vision-only');
  const ctx = await isolated('test', { llm: null, vision: fixture.provider });
  try {
    unavailable(await turn(ctx)); assert.equal(fixture.calls.length, 0); noWrites(ctx);
    const photo = await turn(ctx, { image: JPEG });
    assert.equal(photo.statusCode, 200);
    const ev = events(photo);
    assert.equal(ev.at(-1).type, 'done'); assert.equal(ev.at(-1).mock, false);
    assert.equal(ev.at(-1).reply, answer.reply);
    assert.deepEqual(fixture.calls[0].turns.at(-1).parts[0].inline, { mimeType: 'image/jpeg', base64: JPEG });
    const legacy = await turn(ctx, { image: JPEG, stream: false });
    assert.equal(legacy.statusCode, 200);
    assert.equal(legacy.headers['x-ai-provider'], 'test-vision-only');
    assert.equal(legacy.json().correctedText, 'Xin chào ạ');
    const labeled = await label(ctx);
    assert.equal(labeled.statusCode, 200);
    assert.equal(labeled.json().mock, false);
    assert.deepEqual(labeled.json().items, [{ vi: 'quả cam', en: 'orange' }]);
    assert.equal(labeled.headers['x-ai-provider'], 'test-vision-only');
    assert.equal(fixture.calls.length, 3);
    assert.equal((await usage(ctx)).user.turn, 2);
    assert.equal((await usage(ctx)).user.vision, 3);
  } finally { await ctx.app.close(); }
});

test('chỉ có LLM: không dùng chuỗi chữ thay cho Vision, chữ vẫn hoạt động', async () => {
  const fixture = fixtureAiProvider(tutorFixtureReply('Chào bạn!'), 'test-llm-only');
  const ctx = await isolated('test', { llm: fixture.provider, vision: null });
  try {
    unavailable(await turn(ctx, { image: JPEG })); unavailable(await label(ctx));
    assert.equal(fixture.calls.length, 0); noWrites(ctx);
    const response = await turn(ctx);
    assert.equal(response.statusCode, 200);
    assert.equal(events(response).at(-1).mock, false);
    assert.equal(events(response).at(-1).reply, 'Chào bạn!');
    assert.equal(fixture.calls.length, 1);
  } finally { await ctx.app.close(); }
});

for (const providerCalls of [0, 1]) {
  test(`chuỗi đã cấu hình lỗi (${providerCalls} lần gọi nguồn): SSE/JSON lỗi thật, hoàn cá nhân và trần chung theo chính sách`, async () => {
    const error = Object.assign(new GatewayError(503, 'llm_busy', 'Hết chuỗi test'), { providerCalls });
    const fixture = fixtureAiProvider(error, 'test-dead-chain');
    const ctx = await isolated('test', { llm: fixture.provider, vision: fixture.provider });
    try {
      const photo = await turn(ctx, { image: JPEG });
      assert.equal(photo.statusCode, 200, 'chuỗi đã cấu hình: gửi transcript trước, lỗi SSE sau');
      assert.deepEqual(events(photo).map(e => e.type), ['transcript', 'error']);
      assert.equal(events(photo).at(-1).code, 'llm_busy');
      const legacy = await turn(ctx, { stream: false }); assert.equal(legacy.statusCode, 503); assert.equal(legacy.json().error, 'llm_busy');
      const vision = await label(ctx); assert.equal(vision.statusCode, 503); assert.equal(vision.json().error, 'llm_busy');
      assert.equal(fixture.calls.length, 3);
      const used = await usage(ctx);
      assert.deepEqual(used.user, zero.user);
      assert.ok(ctx.quotaStore.writes.includes('reserve') && ctx.quotaStore.writes.includes('refund'));
      if (providerCalls === 0) assert.deepEqual(used.global, zero.global);
      else {
        assert.equal(used.global.turn, 2); assert.equal(used.global.vision, 2); assert.ok(used.global.llm > 0);
      }
    } finally { await ctx.app.close(); }
  });
}


test('runner E2E từ chối DB/host không cô lập, đường dẫn ngoài scratch và symlink/hardlink trước import/reset', () => {
  const sandbox = mkdtempSync(join(root, 'runner-'));
  const outside = join(root, 'outside');
  mkdirSync(outside);
  const canary = join(outside, 'canary.json');
  writeFileSync(canary, 'không thay đổi');
  const port = '43971';
  const version = join(sandbox, `becutit-e2e-app-versions-${port}.json`);
  const runner = new URL('../scripts/start-e2e-gateway.mjs', import.meta.url);
  const baseline = {
    NODE_ENV: 'test', HOST: '127.0.0.1', PORT: port, PGLITE_DIR: 'memory://',
    TMPDIR: sandbox, TEMP: sandbox, TMP: sandbox,
    ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {})
  };
  const rejects = (extra, message) => {
    const child = spawnSync(process.execPath, [fileURLToPath(runner)], {
      env: { ...baseline, ...extra }, encoding: 'utf8', timeout: 20_000
    });
    assert.ifError(child.error);
    assert.equal(child.status, 1, child.stderr);
    assert.match(child.stderr, message);
    assert.equal(readFileSync(canary, 'utf8'), 'không thay đổi');
  };
  rejects({ NODE_ENV: 'development' }, /NODE_ENV=test/);
  rejects({ HOST: '0.0.0.0' }, /loopback/);
  rejects({ DATABASE_URL: 'postgres://invalid.test/khong-dung' }, /DATABASE_URL/);
  rejects({ PGLITE_DIR: outside }, /PGlite RAM/);
  rejects({ BLOB_DIR: outside }, /kho blob riêng/);
  rejects({ MEDIA_DIR: outside }, /MEDIA_DIR/);
  rejects({ CHAT_ENABLED: 'yes' }, /CHAT_ENABLED.*true.*false/);
  rejects({ DILIGENCE_ENABLED: '1' }, /DILIGENCE_ENABLED.*true.*false/);
  rejects({ E2E_VERIFIED_XP_SEED_CONTENT: 'yes' }, /E2E_VERIFIED_XP_SEED_CONTENT.*true.*false/);
  rejects({ E2E_VERIFIED_XP_SEED_CONTENT: 'true' }, /chỉ hợp lệ khi cả hai cờ được bật/);
  rejects({ E2E_VERIFIED_XP_SEED_CONTENT: 'true', CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'false' }, /chỉ hợp lệ khi cả hai cờ được bật/);
  rejects({ FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '0' }, /FRIEND_INVITE_RATE_LIMIT_PER_MINUTE.*số nguyên dương/);
  rejects({ FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '9007199254740992' }, /FRIEND_INVITE_RATE_LIMIT_PER_MINUTE.*số nguyên dương/);
  rejects({ TTS_AUDIO_DIR: outside }, /thư mục tạm/);
  rejects({ APP_VERSIONS_FILE: canary }, /thư mục tạm/);
  rejects({ APP_VERSIONS_FILE: join(sandbox, 'tệp-khác.json') }, /theo đúng cổng/);

  const audio = join(sandbox, 'audio'); mkdirSync(audio);
  const linked = join(sandbox, 'linked'); symlinkSync(outside, linked, 'junction');
  rejects({ TTS_AUDIO_DIR: linked }, /symlink/);
  const nested = join(audio, 'packs'); symlinkSync(outside, nested, 'junction');
  rejects({ TTS_AUDIO_DIR: audio }, /symlink/);
  rmSync(nested);
  const hardlinked = join(audio, 'manifest.json'); linkSync(canary, hardlinked);
  rejects({ TTS_AUDIO_DIR: audio }, /hardlink/);
  unlinkSync(hardlinked);
  rejects({ TTS_AUDIO_DIR: audio, MEDIA_DIR: outside }, /thư mục tạm/);

  linkSync(canary, version);
  rejects({ APP_VERSIONS_FILE: version }, /hardlink/);
  unlinkSync(version);
  // Windows không cấp quyền symlink tệp cho mọi tài khoản; junction ở trên
  // vẫn kiểm tra đúng đường thoát qua link, và hardlink kiểm trường hợp tệp reset.
  if (process.platform !== 'win32') {
    symlinkSync(canary, version);
    rejects({ APP_VERSIONS_FILE: version }, /symlink/);
  }
});

// Mỗi lượt là một tiến trình Gateway thật, PGlite RAM và cổng loopback riêng.
// Kiểm đăng ký route bằng payload sai (400) hoặc route vắng (404), không
// cần ghi tiến độ hay dùng bất kỳ tài khoản/dịch vụ thật nào.
async function runnerWithFlags(flags, expected, attempts = 1, expectedManifest = 404) {
  const socket = createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  const port = socket.address().port;
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  const sandbox = mkdtempSync(join(root, 'runner-flags-'));
  const base = `http://127.0.0.1:${port}`;
  const runner = new URL('../scripts/start-e2e-gateway.mjs', import.meta.url);
  const child = spawn(process.execPath, [fileURLToPath(runner)], {
    env: {
      NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), PGLITE_DIR: 'memory://',
      TMPDIR: sandbox, TEMP: sandbox, TMP: sandbox,
      ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      ...flags
    },
    stdio: 'ignore'
  });
  const closed = once(child, 'close');
  // Tránh rejection chưa xử lý nếu không khởi tạo được tiến trình.
  closed.catch(() => undefined);
  const stopping = () => child.exitCode !== null || child.signalCode !== null;
  try {
    const until = Date.now() + 30_000;
    let ready = false;
    while (Date.now() < until) {
      assert.ok(child.pid && !stopping(), 'runner dừng trước healthz');
      try {
        if ((await fetch(base + '/healthz', { signal: AbortSignal.timeout(1000) })).ok) { ready = true; break; }
      } catch { /* chờ chính tiến trình test sẵn sàng */ }
      await delay(250);
    }
    assert.ok(ready, 'runner chưa sẵn sàng');
    const manifest = await fetch(base + '/v1/content/manifest', { signal: AbortSignal.timeout(10_000) });
    assert.equal(manifest.status, expectedManifest, 'chỉ phát hành nội dung đã duyệt khi test XP yêu cầu');
    const g = await fetch(base + '/v1/auth/guest', { method: 'POST', signal: AbortSignal.timeout(10_000) });
    assert.equal(g.status, 200);
    const { accessToken } = await g.json();
    assert.ok(accessToken, 'phiên khách thử');
    for (let i = 0; i < attempts; i++) {
      const r = await fetch(base + '/v1/diligence/xp/start', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + accessToken, 'content-type': 'application/json' },
        body: '{}', signal: AbortSignal.timeout(10_000)
      });
      assert.equal(r.status, expected, `trạng thái route thử lần ${i + 1}`);
    }
  } finally {
    if (child.pid && !stopping()) {
      child.kill('SIGTERM');
      await Promise.race([closed.catch(() => undefined), delay(8000, undefined, { ref: false })]);
      if (!stopping()) child.kill('SIGKILL');
    }
    await closed.catch(() => undefined);
    rmSync(sandbox, { recursive: true, force: true });
  }
}

test('runner E2E giữ cờ test Chăm chỉ bật/tắt và giới hạn lời mời đã khai báo', { timeout: 150_000 }, async () => {
  await runnerWithFlags({}, 404);
  await runnerWithFlags({ CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'false' }, 404);
  await runnerWithFlags({ CHAT_ENABLED: 'false', DILIGENCE_ENABLED: 'true' }, 404);
  // Workflow bật cả hai cờ; 6 lượt payload sai vẫn đi tới handler (400),
  // vượt mức mặc định 5/phút nhờ giới hạn test 120 đã được truyền.
  await runnerWithFlags({ CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true', FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '120' }, 400, 6);
});

test('runner E2E chỉ nạp bản phát hành thật cho Chăm chỉ ON khi được bật riêng', { timeout: 150_000 }, async () => {
  await runnerWithFlags({ CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true', E2E_VERIFIED_XP_SEED_CONTENT: 'true' }, 400, 1, 200);
});
