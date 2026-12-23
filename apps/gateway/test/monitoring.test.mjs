import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Writable } from 'node:stream';
import { loadConfig } from '../dist/config.js';
import { buildApp } from '../dist/app.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { schema } from '../dist/db/client.js';
import { quotaDay } from '../dist/pipeline/QuotaStore.js';
import { createErrorReporter, NO_REPORTER } from '../dist/services/monitoring/errorReporter.js';
import { QuotaWatch } from '../dist/services/monitoring/quotaWatch.js';

const DSN = 'https://khoa@sentry.example/1';
const NOW = new Date('2026-12-23T05:00:00Z');

/** Sentry giả: giữ nguyên thân đã gửi để soi từng byte */
function fakeSentry(status = 200) {
  const sent = [];
  const fetch = async (_url, init) => {
    sent.push(typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body));
    return new Response('{}', { status });
  };
  const events = () => sent.map((b) => JSON.parse(b.split('\n')[2]));
  return { sent, events, fetch };
}
const reporterOf = (s, now) => createErrorReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'test' }, { fetch: s.fetch, now });
const quiet = { level: 'info', stream: new Writable({ write: (_c, _e, cb) => cb() }) };
const appWith = (reporter, env = {}, opts = {}) =>
  buildApp(loadConfig({ NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000', ...env }), { logger: quiet, reporter, clock: () => NOW, ...opts });

test('không đặt SENTRY_DSN: không gửi gì', () => {
  assert.equal(createErrorReporter({ SENTRY_ENVIRONMENT: 'test' }), NO_REPORTER);
});

test('lỗi 500 được gửi một lần, không kèm dữ liệu của yêu cầu', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const app = await appWith(reporter);
  app.post('/thu/:ma', async () => {
    throw new Error('hỏng khi đọc "tin nhắn riêng của Lan" của lan@x.vn');
  });
  try {
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({
        method: 'POST', url: '/thu/ma-bi-mat?q=tim-kiem-rieng', remoteAddress: '113.161.20.5',
        headers: { authorization: 'Bearer tok-rieng', cookie: 'phien=abc-rieng', 'user-agent': 'may-rieng' }, payload: { chat: 'noi-dung-rieng' }
      });
      assert.equal(r.statusCode, 500);
    }
    await reporter.flush();
    assert.equal(s.sent.length, 1, 'cùng một lỗi chỉ gửi một lần');
    for (const leak of ['Lan', 'lan@', 'rieng', 'ma-bi-mat', '113.161', 'tok-']) assert.ok(!s.sent[0].includes(leak), `lộ ${leak}: ${s.sent[0]}`);
    const [e] = s.events();
    assert.equal(e.tags.where, '/thu/:ma');
    assert.equal(e.tags.method, 'POST');
    assert.equal(e.exception.values[0].type, 'Error');
    assert.ok(e.exception.values[0].stacktrace.frames.some((f) => /monitoring\.test\.mjs$/.test(f.filename)));
    assert.equal(e.sdk.settings.infer_ip, 'never');
    for (const k of ['user', 'request', 'breadcrumbs', 'extra', 'contexts', 'server_name', 'modules']) assert.equal(e[k], undefined, k);
  } finally {
    await app.close();
  }
});

test('lỗi có chủ đích (4xx, 503 có mã) không gửi; việc nền hỏng thì gửi', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const app = await appWith(reporter);
  app.get('/a', async () => { throw new GatewayError(429, 'quota_exceeded'); });
  app.get('/b', async () => { throw new GatewayError(503, 'provider_unavailable'); });
  try {
    await app.inject('/a');
    await app.inject('/b');
    app.log.warn({ err: new GatewayError(503, 'llm_busy') }, 'AI bận');
    app.log.warn({ err: 'chỉ là chữ' }, 'không có đối tượng lỗi');
    await reporter.flush();
    assert.equal(s.sent.length, 0);
    app.log.warn({ err: new Error('mất kết nối'), userId: 'nguoi-dung-1' }, 'account purge failed');
    await reporter.flush();
    assert.equal(s.sent.length, 1);
    assert.equal(s.events()[0].tags.where, 'account purge failed');
    assert.ok(!s.sent[0].includes('nguoi-dung-1'));
  } finally {
    await app.close();
  }
});

test('Sentry hỏng hoặc mất mạng không làm hỏng Gateway', async () => {
  const reporter = createErrorReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'test' }, { fetch: async () => { throw new TypeError('fetch failed'); } });
  reporter.capture(new Error('x'));
  reporter.capture(undefined);
  reporter.alert('y', ['z']);
  assert.equal(await reporter.alert('hạn mức', ['quota', 'm', '1', '80']), false, 'báo cho nơi gọi biết là chưa gửi được');
  await reporter.flush();
});

test('Sentry từ chối (429) thì cảnh báo hạn mức cũng tính là chưa gửi', async () => {
  assert.equal(await reporterOf(fakeSentry(429)).alert('x', ['quota']), false);
  const s = fakeSentry();
  assert.equal(await reporterOf(s).alert('x', ['quota']), true);
  assert.equal(s.sent.length, 1);
});

test('tiến trình sập liên tục: lỗi dừng máy chủ và cảnh báo không gửi lại sau mỗi lần khởi động', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'becutit-sentry-'));
  const s = fakeSentry();
  let t = NOW.getTime();
  try {
    const boot = async () => {
      const r = createErrorReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'test', BLOB_DIR: join(dir, 'blobs') }, { fetch: s.fetch, now: () => t });
      r.capture(new Error('cổng đang bận của "Lan"'), { where: 'startup' });
      await r.alert('ổ đĩa', ['quota', 'disk', '2026-12', '80']);
      await r.flush();
    };
    for (let i = 0; i < 5; i++) await boot();
    assert.equal(s.sent.length, 2);
    assert.ok(!(await readFile(join(dir, 'sentry-state.json'), 'utf8')).includes('cổng'), 'tệp trạng thái chỉ có mã băm');
    t += 3600_000;
    await boot();
    assert.equal(s.sent.length, 4, 'sau một giờ thì báo lại');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('lỗi mạng: có nguyên nhân đã lọc, hai việc khác nhau không che nhau', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const fail = (code, message) => new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) });
  const make = [['ECONNREFUSED', 'connect ECONNREFUSED 10.1.2.3:443', 'a'], ['ENOTFOUND', 'getaddrinfo ENOTFOUND api.x.vn', 'a'], ['ECONNREFUSED', 'connect ECONNREFUSED 10.1.2.3:443', 'b']];
  for (const [c, m, where] of make) reporter.capture(fail(c, m), { where });
  await reporter.flush();
  assert.equal(s.sent.length, 3);
  assert.equal(s.events()[0].tags.cause, 'ECONNREFUSED connect ECONNREFUSED [ip]:443');
});

test('việc nền không ghi đối tượng lỗi (thư) vẫn được báo bằng câu mô tả và mã', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const app = await appWith(reporter);
  try {
    app.log.warn({ mail: 'gmail-smtp', code: 'EAUTH', report: true, to: 'lan@x.vn' }, 'gửi mã đặt lại mật khẩu thất bại');
    app.log.warn({ mail: 'x' }, 'không có dấu report');
    await reporter.flush();
    assert.equal(s.sent.length, 1);
    assert.equal(s.events()[0].exception.values[0].value, 'gửi mã đặt lại mật khẩu thất bại');
    assert.equal(s.events()[0].tags.code, 'EAUTH');
    assert.ok(!s.sent[0].includes('lan@'));
  } finally {
    await app.close();
  }
});

// ---- Hạn mức ----

function watchOf({ over = {}, fetch, statfs, db, ok = () => true, now = () => NOW } = {}) {
  const alerts = [];
  const logs = [];
  const base = loadConfig({ NODE_ENV: 'test', MAIL_PROVIDER: 'gmail-smtp', MAIL_SMTP_USER: 'a@b.vn', MAIL_SMTP_PASS: 'x'.repeat(16) });
  const watch = new QuotaWatch({
    config: { ...base, diskPaths: ['/'], ...over },
    db: db ?? { get: async () => { throw new Error('DB đang nghỉ'); } },
    reporter: { ...NO_REPORTER, alert: async (message, fingerprint, tags) => { alerts.push({ message, fingerprint, tags }); return ok(); } },
    log: { info: () => undefined, warn: (o, m) => logs.push([m, o]) },
    now,
    fetch,
    statfs: statfs ?? (async () => ({ blocks: 100, bavail: 90, bsize: 4096 }))
  });
  return { watch, alerts, logs };
}

test('hạn mức: báo ở 80% và 100%, mỗi mốc một lần mỗi kỳ', () => {
  const { watch, alerts } = watchOf();
  const at = (used, period = '2026-12') => watch.note({ metric: 'm', label: 'thử', used, limit: 100, period });
  at(79.9);
  assert.equal(alerts.length, 0);
  at(80); at(85);
  assert.equal(alerts.length, 1);
  at(100); at(130);
  assert.equal(alerts.length, 2);
  at(80, '2027-01');
  assert.deepEqual(alerts.map((a) => a.fingerprint.join(':')), ['quota:m:2026-12:80', 'quota:m:2026-12:100', 'quota:m:2027-01:80']);
  watch.note({ metric: 'tat', label: 'tắt', used: 5, limit: 0, period: 'x' });
  assert.equal(alerts.length, 3, 'trần 0 = tắt');
});

test('hạn mức: hạ ngưỡng thì có cảnh báo (điều kiện xong của S1.2)', async () => {
  const { watch, alerts } = watchOf({ over: { QUOTA_ALERT_PCT: 5 } });
  await watch.check();
  assert.equal(alerts[0].tags.metric, 'disk');
  assert.equal(alerts[0].tags.used_pct, 10);
});

test('hạn mức: gửi hỏng thì báo lại ở lượt giờ sau, gửi được rồi thì thôi', async () => {
  let t = NOW.getTime();
  let ok = false;
  const { watch, alerts } = watchOf({ ok: () => ok, now: () => new Date(t) });
  const at = async () => { watch.note({ metric: 'neon_compute', label: 'thử', used: 85, limit: 100, period: '2026-12' }); await new Promise(setImmediate); };
  await at(); await at();
  assert.equal(alerts.length, 1, 'không thử lại dồn dập');
  t += 3600_000; ok = true;
  await at();
  t += 3600_000;
  await at();
  assert.equal(alerts.length, 2);
});

test('trần AI chung từ chối một lượt: báo đã hết dù tổng dừng dưới 100%', async () => {
  const { watch, alerts } = watchOf();
  const store = watch.watchStore({ tryConsume: async (_c, u, limit) => ({ ok: 3_999_000 + u <= limit, used: 3_999_000 }) });
  assert.equal((await store.tryConsume('llm', 500, 4_000_000, '2026-12-23')).ok, true);
  assert.equal(alerts.length, 0);
  assert.equal((await store.tryConsume('llm', 2000, 4_000_000, '2026-12-23')).ok, false);
  assert.deepEqual(alerts[0].fingerprint, ['quota', 'daily_llm', '2026-12-23', '100']);
});

test('Groq: tên model còn nguyên khi tới Sentry, hai model là hai mục', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const watch = new QuotaWatch({ config: { QUOTA_ALERT_PCT: 80, diskPaths: [] }, reporter, log: { info() {}, warn() {} }, now: () => NOW });
  const f = watch.watchFetch(async () => new Response('{}', { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '15' } }));
  for (const model of ['whisper-large-v3-turbo', 'whisper-large-v3-turbo-2']) await f('https://api.groq.com/x', { method: 'POST', body: JSON.stringify({ model }) });
  await reporter.flush();
  const [a, b] = s.events();
  assert.equal(a.tags.metric, 'groq_whisper-large-v3-turbo');
  assert.equal(a.message, 'Hạn mức Groq mỗi ngày (whisper large v3 turbo) đã qua 80% (kỳ 2026-12-23)');
  assert.notDeepEqual(a.fingerprint, b.fingerprint);
});

test('Neon: đọc qua API, không cần DB; DB hỏng không làm mất số đo khác', async () => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push([url, init.headers.authorization]);
    return Response.json({ project: { compute_time_seconds: 83 * 3600, data_transfer_bytes: 6e7, consumption_period_end: '2027-01-01T00:00:00Z' } });
  };
  const { watch, alerts, logs } = watchOf({ over: { NEON_API_KEY: 'khoa-neon', NEON_PROJECT_ID: 'du-an-1' }, fetch });
  await watch.check();
  assert.deepEqual(calls, [['https://console.neon.tech/api/v2/projects/du-an-1', 'Bearer khoa-neon']]);
  assert.deepEqual(alerts.map((a) => a.tags), [{ metric: 'neon_compute', mark: 80, used_pct: 83, period: '2027-01-01' }]);
  assert.ok(logs.some(([m]) => m === 'quota check failed'));
});

test('Neon: thiếu khóa thì không gọi; lỗi API không lộ khóa', async () => {
  let n = 0;
  const { watch } = watchOf({ fetch: async () => (n++, new Response('', { status: 200 })) });
  await watch.check();
  assert.equal(n, 0);
  const bad = watchOf({ over: { NEON_API_KEY: 'khoa-neon', NEON_PROJECT_ID: 'p' }, fetch: async () => new Response('khoa-neon', { status: 401 }) });
  await bad.watch.check();
  assert.ok(!JSON.stringify(bad.logs.map(([m, o]) => [m, String(o.err)])).includes('khoa-neon'));
});

test('Groq: đọc hạn mức thật từ header, không đụng câu trả lời', async () => {
  const { watch, alerts } = watchOf();
  const reply = () => new Response('{"text":"chào"}', { headers: { 'x-ratelimit-limit-requests': '100', 'x-ratelimit-remaining-requests': '15' } });
  const f = watch.watchFetch(async () => reply());
  const form = new FormData();
  form.append('model', 'whisper-large-v3-turbo');
  const res = await f('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', body: form });
  assert.deepEqual(await res.json(), { text: 'chào' });
  await f('https://api.groq.com/openai/v1/chat/completions', { method: 'POST', body: JSON.stringify({ model: 'openai/gpt-oss-120b', messages: [] }) });
  await f('https://khac.example/v1/chat/completions', { method: 'POST', body: '{}' });
  assert.deepEqual(alerts.map((a) => a.tags.metric), ['groq_whisper-large-v3-turbo', 'groq_openai/gpt-oss-120b']);
});

test('AI, thư và cỡ DB: một truy vấn trên DB thật, tính cả hôm qua', async () => {
  const s = fakeSentry();
  const reporter = reporterOf(s);
  const app = await appWith(reporter, { GLOBAL_MAX_TURNS_PER_DAY: '100', GLOBAL_MAX_VISION_PER_DAY: '0', MAIL_PROVIDER: 'gmail-smtp', MAIL_SMTP_USER: 'a@b.vn', MAIL_SMTP_PASS: 'x'.repeat(16), MAIL_DAILY_CAP: '10', DB_SIZE_LIMIT_MB: '1' });
  try {
    const d = await app.quotaWatch.deps.db.get();
    const today = quotaDay(NOW);
    assert.ok((await app.quotaWatch.check()).some((r) => r.metric === 'db_size' && r.used > 0), 'chưa có lượt AI nào vẫn đo cỡ DB');
    await d.insert(schema.aiGlobalUsage).values([
      { usageDay: today, capability: 'turn', units: 50 },
      { usageDay: '2026-12-22', capability: 'turn', units: 90 },
      { usageDay: '2026-12-20', capability: 'turn', units: 100 },
      { usageDay: today, capability: 'vision', units: 999 },
      { usageDay: today, capability: 'mail', units: 10 }
    ]);
    const readings = await app.quotaWatch.check();
    assert.equal(readings.filter((r) => r.metric === 'db_size').length, 1);
    await reporter.flush();
    const got = s.events().filter((e) => e.tags.metric !== 'disk').map((e) => `${e.tags.metric}:${e.tags.period}:${e.tags.mark}`).sort();
    assert.deepEqual(got, ['daily_mail:2026-12-23:100', 'daily_turn:2026-12-22:80', 'db_size:2026-12:100']);
    const mail = s.events().find((e) => e.tags.metric === 'daily_mail');
    assert.equal(mail.message, 'Hạn mức thư mỗi ngày đã hết (kỳ 2026-12-23)');
    assert.deepEqual(mail.fingerprint, ['quota', 'daily_mail', '2026-12-23', '100']);
  } finally {
    await app.close();
  }
});
