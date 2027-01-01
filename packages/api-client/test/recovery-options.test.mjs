import test from 'node:test';
import assert from 'node:assert/strict';
import { configureGateway } from '../dist/config.js';
import { fetchEmailResetAvailable, fetchPasswordRegistrationOpen } from '../dist/session.js';

const url = 'https://gateway.test/v1/auth/recovery-options';
const regUrl = 'https://gateway.test/v1/auth/registration-options';
const json = (data, status = 200) => new Response(JSON.stringify(data), { status });

test.beforeEach(() => {
  configureGateway({ baseUrl: 'https://gateway.test', getToken: () => { throw new Error('must not create/read a session'); } });
});

test('GET capability đọc đúng contract, không token/cookie/cache/định danh', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (endpoint, init) => {
    calls++;
    assert.equal(endpoint, url);
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { Accept: 'application/json' });
    assert.equal(init.body, undefined);
    return json({ emailResetAvailable: true });
  });
  assert.equal(await fetchEmailResetAvailable(), true);
  assert.equal(calls, 1);
});

test('Gateway cũ, lỗi quota/server/mạng, contract sai hoặc không cấu hình: đều false', async (t) => {
  const cases = [
    () => json({ emailResetAvailable: false }),
    () => json({ error: 'not_found' }, 404),
    () => json({ error: 'rate_limited' }, 429),
    () => json({ error: 'unavailable' }, 503),
    () => json({}),
    () => json({ emailResetAvailable: 'true' }),
    () => json({ emailResetAvailable: true, provider: 'unexpected' }),
    () => new Response('not json'),
    () => { throw new Error('offline'); }
  ];
  t.mock.method(globalThis, 'fetch', async () => cases.shift()());
  for (let i = cases.length; i > 0; i--) assert.equal(await fetchEmailResetAvailable(), false);
});

function pendingFetch(_url, init) {
  return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
}

test('hủy màn trong lúc chờ hoặc signal đã hủy: không mở đường email', async (t) => {
  let calls = 0;
  t.mock.method(globalThis, 'fetch', (...args) => { calls++; return pendingFetch(...args); });
  const controller = new AbortController();
  const pending = fetchEmailResetAvailable(controller.signal);
  controller.abort();
  assert.equal(await pending, false);
  assert.equal(await fetchEmailResetAvailable(controller.signal), false);
  assert.equal(calls, 1);
});

test('quá hạn 4 giây: hủy GET và giữ mã dự phòng', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', pendingFetch);
  const pending = fetchEmailResetAvailable();
  t.mock.timers.tick(4000);
  assert.equal(await pending, false);
});

test('fetchPasswordRegistrationOpen: đọc đúng trạng thái, không token/cookie/cache', async (t) => {
  const answers = [{ passwordRegistrationOpen: false }, { passwordRegistrationOpen: true }];
  t.mock.method(globalThis, 'fetch', async (endpoint, init) => {
    assert.equal(endpoint, regUrl);
    assert.equal(init.method, 'GET');
    assert.equal(init.credentials, 'omit');
    assert.equal(init.cache, 'no-store');
    assert.equal(init.redirect, 'error');
    assert.deepEqual(init.headers, { Accept: 'application/json' });
    return json(answers.shift());
  });
  assert.equal(await fetchPasswordRegistrationOpen(), false);
  assert.equal(await fetchPasswordRegistrationOpen(), true);
});

test('fetchPasswordRegistrationOpen: Gateway cũ/lỗi/mất mạng/hủy => mặc định đang mở (true)', async (t) => {
  const cases = [
    () => json({ error: 'not_found' }, 404),
    () => json({ error: 'rate_limited' }, 429),
    () => json({ error: 'unavailable' }, 503),
    () => json({}),
    () => json({ passwordRegistrationOpen: 'false' }),
    () => new Response('not json'),
    () => { throw new Error('offline'); }
  ];
  t.mock.method(globalThis, 'fetch', async () => cases.shift()());
  for (let i = cases.length; i > 0; i--) assert.equal(await fetchPasswordRegistrationOpen(), true);
});

test('fetchPasswordRegistrationOpen: hủy hoặc quá hạn 4 giây => mặc định mở (true)', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.mock.method(globalThis, 'fetch', pendingFetch);
  const controller = new AbortController();
  const aborted = fetchPasswordRegistrationOpen(controller.signal);
  controller.abort();
  assert.equal(await aborted, true);
  assert.equal(await fetchPasswordRegistrationOpen(controller.signal), true);

  const timedOut = fetchPasswordRegistrationOpen();
  t.mock.timers.tick(4000);
  assert.equal(await timedOut, true);
});
