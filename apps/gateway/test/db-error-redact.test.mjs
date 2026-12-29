import test from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { loadConfig } from '../dist/config.js';
import { buildApp } from '../dist/app.js';
import { createDbProvider, schema } from '../dist/db/client.js';
import { dbErrorCode, redactDbError, redactDbErrorText } from '../dist/lib/dbErrorRedact.js';
import { uniqueViolation } from '../dist/services/auth/accounts.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';
import { createErrorReporter } from '../dist/services/monitoring/errorReporter.js';

const DSN = 'https://khoa@sentry.example/1';
const NOW = new Date('2026-12-25T10:00:00Z');
const SECRET = 'bi-mat-otp-987654-lan@example.com';

/** Sentry giả: giữ nguyên thân envelope để soi từng byte */
function fakeSentry() {
  const sent = [];
  const fetch = async (_url, init) => {
    sent.push(typeof init.body === 'string' ? init.body : new TextDecoder().decode(init.body));
    return new Response('{}', { status: 200 });
  };
  return { sent, fetch };
}

function makeLogCapture() {
  const chunks = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      chunks.push(chunk.toString());
      cb();
    }
  });
  return { stream, text: () => chunks.join('') };
}

/** Tạo lỗi DrizzleQueryError thật trên PGlite (vi phạm unique với giá trị ràng buộc bí mật) */
async function triggerRealDbError(dbp) {
  const db = await dbp.get();
  const until = new Date(NOW.getTime() + 86_400_000);
  await db.insert(schema.reservedUsernames).values({ username: SECRET, until });
  try {
    await db.insert(schema.reservedUsernames).values({ username: SECRET, until });
  } catch (err) {
    return err;
  }
  throw new Error('Mong đợi truy vấn trùng khóa bị lỗi');
}

test('lỗi DB thật từ PGlite bị lọc khỏi bản sao lỗi, log pino, HTTP 500 và Sentry; uniqueViolation vẫn hoạt động', async () => {
  const dbp = createDbProvider({ PGLITE_DIR: 'memory://' });
  const logs = makeLogCapture();
  const sentry = fakeSentry();
  const reporter = createErrorReporter({ SENTRY_DSN: DSN, SENTRY_ENVIRONMENT: 'test' }, { fetch: sentry.fetch, now: () => NOW });
  const app = await buildApp(
    loadConfig({ NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000' }),
    { db: dbp, logger: { level: 'info', stream: logs.stream }, reporter, clock: () => NOW }
  );

  try {
    const err = await triggerRealDbError(dbp);
    // Đảm bảo lỗi gốc thực sự chứa giá trị bí mật để phép kiểm không vô nghĩa
    assert.ok(String(err?.message ?? '').includes(SECRET), 'lỗi drizzle gốc phải chứa giá trị ràng buộc');
    const origMessage = err.message;
    const origParams = 'params' in err ? err.params : undefined;

    // (c) Bản sao an toàn: bỏ bí mật và trường driver nhạy cảm, giữ name/SQL placeholder/code/constraint/stack
    const safe = redactDbError(err);
    assert.ok(safe instanceof Error);
    assert.notEqual(safe, err);
    assert.equal(safe.name, err.name);
    assert.ok(!safe.message.includes(SECRET), `safe.message lộ bí mật: ${safe.message}`);
    assert.ok(!/\bparams:(?!:)/i.test(safe.message), `safe.message còn params: ${safe.message}`);
    assert.equal(safe.message, 'database error (23505)');
    assert.equal(safe.query, err.query);
    assert.ok(safe.query.includes('$1'), `safe.query mất placeholder SQL: ${safe.query}`);
    assert.ok(!String(safe.stack ?? '').includes(SECRET), `safe.stack lộ bí mật: ${safe.stack}`);
    assert.ok(String(safe.stack ?? '').includes('at '), 'safe.stack mất khung stack');
    assert.ok(!JSON.stringify(safe).includes(SECRET), 'JSON của bản sao lỗi lộ bí mật');
    for (const k of ['params', 'parameters', 'args', 'detail', 'where']) {
      assert.equal(k in safe, false, `bản sao lỗi còn trường ${k}`);
      if (safe.cause && typeof safe.cause === 'object') {
        assert.equal(k in safe.cause, false, `cause còn trường ${k}`);
      }
    }
    // Không sửa lỗi gốc
    assert.equal(err.message, origMessage);
    if (origParams !== undefined) assert.equal(err.params, origParams);

    // Kiểm phát hiện unique violation vẫn chạy đúng cả trên lỗi gốc và bản sao đã lọc
    assert.equal(dbErrorCode(err), '23505');
    assert.equal(dbErrorCode(safe), '23505');
    assert.equal(uniqueViolation(err)?.constraint, 'reserved_usernames_pkey');
    assert.equal(uniqueViolation(safe)?.constraint, 'reserved_usernames_pkey');

    // (a) Pino log của app logger + HTTP 500 ngoài production
    app.get('/thu-loi-db', async () => {
      throw err;
    });
    app.log.error({ err }, 'db error object');
    app.log.error(err, 'db error direct');
    app.log.warn({ err: redactDbErrorText(err) }, 'db error text');
    const res = await app.inject({ method: 'GET', url: '/thu-loi-db' });
    assert.equal(res.statusCode, 500);
    assert.ok(!res.body.includes(SECRET), `HTTP 500 lộ bí mật: ${res.body}`);
    assert.ok(!/\bparams:(?!:)/i.test(res.body), `HTTP 500 còn params: ${res.body}`);

    const logText = logs.text();
    assert.ok(logText.length > 0, 'log pino không được rỗng');
    assert.ok(!logText.includes(SECRET), `log pino lộ bí mật: ${logText}`);
    assert.ok(logText.includes('23505'), 'log pino phải giữ mã lỗi Postgres 23505');

    // (b) Sentry envelope
    await reporter.flush();
    assert.ok(sentry.sent.length >= 1, 'Sentry phải nhận ít nhất một sự kiện');
    for (const body of sentry.sent) {
      assert.ok(!body.includes(SECRET), `Sentry envelope lộ bí mật: ${body}`);
      assert.ok(!/\bparams:(?!:)/i.test(body), `Sentry envelope còn params: ${body}`);
    }
  } finally {
    await app.close();
    await dbp.close();
  }
});

test('redactDbError lọc đệ quy cause, AggregateError, lỗi cú pháp đầu vào và giữ nguyên cast params::jsonb', () => {
  const driverErr = Object.assign(new Error('invalid input syntax for type uuid: "tok-bi-mat-123"'), {
    code: '22P02',
    detail: 'Key (email)=(nguoi-dung@example.com) already exists.',
    parameters: ['nguoi-dung@example.com'],
    args: ['tok-bi-mat-123'],
    where: 'PL/pgSQL function foo()',
    constraint: 'users_pkey'
  });
  const queryErr = Object.assign(
    new Error('Failed query: select params::jsonb from "logs" where id = $1\nparams: tok-bi-mat-123,nguoi-dung@example.com'),
    {
      name: 'DrizzleQueryError',
      query: 'select params::jsonb from "logs" where id = $1',
      params: ['tok-bi-mat-123', 'nguoi-dung@example.com'],
      cause: driverErr
    }
  );
  const agg = new AggregateError([queryErr], 'nhiều lỗi DB');
  const safe = redactDbError(agg);

  assert.ok(safe instanceof AggregateError);
  const inner = safe.errors[0];
  assert.equal(inner.name, 'DrizzleQueryError');
  assert.equal(inner.message, 'database error (22P02)');
  assert.ok(inner.query.includes('params::jsonb'), 'không được cắt nhầm cast params::jsonb');
  assert.ok(inner.query.includes('$1'), 'phải giữ placeholder $1');
  assert.ok(!inner.message.includes('tok-bi-mat-123'));
  assert.ok(!inner.message.includes('nguoi-dung@example.com'));
  assert.ok(!inner.stack.includes('tok-bi-mat-123'));
  assert.ok(inner.stack.includes('at '));
  assert.equal(inner.cause.code, '22P02');
  assert.equal(inner.cause.constraint, 'users_pkey');
  assert.equal(inner.cause.message, 'database error (22P02)');
  assert.ok(!inner.cause.message.includes('tok-bi-mat-123'));
  for (const k of ['detail', 'parameters', 'args', 'where']) {
    assert.equal(k in inner.cause, false, `cause còn ${k}`);
  }
  assert.ok(!JSON.stringify(safe).includes('tok-bi-mat-123'));
  assert.ok(!JSON.stringify(safe).includes('nguoi-dung@example.com'));
  // Lỗi gốc không bị sửa
  assert.ok(queryErr.message.includes('tok-bi-mat-123'));
  assert.equal(driverErr.detail, 'Key (email)=(nguoi-dung@example.com) already exists.');
});

test('lỗi đầu vào có ngoặc kép và ngày ngoài phạm vi không lộ giá trị qua HTTP, message, stack hoặc JSON Pino', async () => {
  const logs = makeLogCapture();
  const app = await buildApp(loadConfig({ NODE_ENV: 'test', CORS_ORIGIN: 'http://localhost:3000' }), {
    logger: { level: 'info', stream: logs.stream }
  });
  const cases = [
    ['22P02', 'invalid input syntax for type uuid: "abc"phan-bi-mat"', 'phan-bi-mat'],
    ['22008', 'date/time field value out of range: "98765-13-40"', '98765-13-40']
  ];
  try {
    app.get('/thu-loi-driver/:code', async (request) => {
      const [code, message] = cases.find(([code]) => code === request.params.code);
      throw { code, message };
    });

    for (const [code, message, secret] of cases) {
      const frames = '    at runQuery (db.js:12:3)';
      const err = Object.assign(new Error(message), { code, stack: `Error: ${message}\n${frames}` });
      const wrapped = new AggregateError([new Error(`wrapper: ${message}`, { cause: err })], message);
      const safeMessage = `database error (${code})`;
      const safe = redactDbError(wrapped);
      assert.equal(safe.message, safeMessage);
      assert.equal(safe.errors[0].message, safeMessage);
      assert.equal(safe.errors[0].cause.message, safeMessage);
      assert.equal(safe.errors[0].cause.stack, frames);
      assert.ok(!safe.stack.includes(secret));
      assert.ok(!safe.errors[0].stack.includes(secret));
      assert.equal(redactDbErrorText(wrapped), safeMessage);

      const response = await app.inject(`/thu-loi-driver/${code}`);
      assert.equal(response.statusCode, 500);
      assert.equal(response.json().message, safeMessage);

      app.log.error({ err: wrapped }, `driver ${code}`);
      const log = logs.text().trim().split('\n').map((line) => JSON.parse(line)).find(({ msg }) => msg === `driver ${code}`);
      assert.equal(log.err.message, safeMessage);
      assert.equal(log.err.errors[0].cause.message, safeMessage);
      assert.equal(log.err.errors[0].cause.stack, frames);
      assert.ok(!logs.text().includes(secret));
    }
  } finally {
    await app.close();
  }
});

test('giữ thông báo nghiệp vụ GatewayError khi cause là lỗi DB', () => {
  const message = 'AI đang bận, thử lại sau';
  const err = new GatewayError(503, 'llm_busy', message);
  err.cause = Object.assign(new Error('giá trị bí mật'), { severity: 'ERROR', routine: 'date_in' });
  const safe = redactDbError(err);
  assert.equal(safe.message, message);
  assert.equal(safe.code, 'llm_busy');
  assert.equal(safe.statusCode, 503);
  assert.equal(safe.cause.message, 'database error');
  assert.equal(safe.cause.routine, 'date_in');
  assert.equal('severity' in safe.cause, false);
});
