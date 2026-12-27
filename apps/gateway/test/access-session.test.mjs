import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { createWsVerifier } from '../dist/services/realtime/auth.js';
import { guest, makeApp, testDbProvider } from './helpers.mjs';

const bearer = (token) => ({ authorization: `Bearer ${token}` });
const post = (app, url, payload, headers) => app.inject({ method: 'POST', url, payload, headers });
const preferences = (app, token) => app.inject({ url: '/v1/preferences', headers: bearer(token) });

function invalidSession(response) {
  assert.equal(response.statusCode, 401);
  assert.equal(response.json().error, 'invalid_token');
}

test('Gateway cập nhật trạng thái phiên trên từng thiết bị', async (t) => {
  const app = await makeApp();
  t.after(() => app.close());
  const { body: first } = await guest(app);
  const second = (await post(app, '/v1/auth/recover', { recoveryCode: first.recoveryCode })).json();
  const third = (await post(app, '/v1/auth/recover', { recoveryCode: first.recoveryCode })).json();
  for (const session of [first, second, third]) {
    assert.equal((await preferences(app, session.accessToken)).statusCode, 200);
  }

  assert.equal((await post(app, '/v1/auth/logout', { refreshToken: first.refreshToken })).statusCode, 204);
  invalidSession(await preferences(app, first.accessToken));
  assert.equal((await preferences(app, second.accessToken)).statusCode, 200);
  assert.equal((await post(app, '/v1/auth/logout', { refreshToken: second.refreshToken, everywhere: true })).statusCode, 204);
  for (const session of [second, third]) invalidSession(await preferences(app, session.accessToken));
});

test('Gateway kiểm tra phiên khách khi đăng ký', async (t) => {
  const app = await makeApp();
  t.after(() => app.close());
  const { body: session, headers } = await guest(app);
  assert.equal((await preferences(app, session.accessToken)).statusCode, 200);
  assert.equal((await post(app, '/v1/auth/logout', { refreshToken: session.refreshToken })).statusCode, 204);
  invalidSession(await post(app, '/v1/auth/register', { username: 'kiemtraphien', password: 'mat-khau-thu-nghiem-123' }, headers));
});

test('Gateway và realtime áp dụng hạn của phiên', async (t) => {
  const dbp = testDbProvider();
  t.after(() => dbp.close());
  let now = Date.now();
  const app = await makeApp({}, { db: dbp, clock: () => new Date(now) });
  t.after(() => app.close());
  const { body: session } = await guest(app);
  const db = await dbp.get();
  const { fam } = app.jwt.decode(session.accessToken);
  const expiresAt = new Date(now + 100);
  await db.update(schema.refreshTokens).set({ expiresAt }).where(eq(schema.refreshTokens.familyId, fam));
  await db.update(schema.users).set({ isGuest: false }).where(eq(schema.users.id, session.userId));
  await db.insert(schema.socialProfiles).values({ userId: session.userId, displayName: 'Bạn học', handle: 'banhoc' });
  const verify = createWsVerifier({ jwtVerify: (token) => app.jwt.verify(token), db: dbp, now: () => now });
  assert.equal((await preferences(app, session.accessToken)).statusCode, 200);
  assert.equal((await verify(session.accessToken)).ok, true);

  now = expiresAt.getTime();
  const realtime = await verify(session.accessToken);
  const http = await preferences(app, session.accessToken);
  assert.deepEqual([http.statusCode, realtime.ok], [401, false]);
  invalidSession(http);
  assert.equal(realtime.code, 4401);
});

test('Gateway duy trì phiên qua các lần làm mới', async (t) => {
  const app = await makeApp();
  t.after(() => app.close());
  const { body: session } = await guest(app);
  assert.equal((await preferences(app, session.accessToken)).statusCode, 200);
  const refresh = (refreshToken) => post(app, '/v1/auth/refresh', { refreshToken });
  const rotation = await refresh(session.refreshToken);
  assert.equal(rotation.statusCode, 200);
  const retry = await refresh(session.refreshToken);
  assert.equal(retry.statusCode, 200);
  const tokens = [session, rotation.json(), retry.json()];
  for (const { accessToken } of tokens) assert.equal((await preferences(app, accessToken)).statusCode, 200);
  assert.equal((await refresh(rotation.json().refreshToken)).statusCode, 401);
  for (const { accessToken } of tokens) invalidSession(await preferences(app, accessToken));
});
