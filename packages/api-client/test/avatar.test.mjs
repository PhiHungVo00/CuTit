import test from 'node:test';
import assert from 'node:assert/strict';
import { configureGateway } from '../dist/index.js';
import { avatarUrl, forgetAvatars } from '../dist/avatar.js';
import { AUTH_STORAGE_KEY, getAuthSession, resetAuthSessionForTest } from '../dist/session.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

test('avatar URLs and missing results are cached per signed-in viewer', async (t) => {
  const first = id(1);
  const second = id(2);
  const friend = id(3);
  const saved = new Map();
  const refreshFor = (userId) => `test-refresh-${userId}`;
  const accessFor = (userId) => `test-access-${userId}`;
  const signIn = (userId) => saved.set(AUTH_STORAGE_KEY, JSON.stringify({ userId, kind: 'account', refreshToken: refreshFor(userId) }));
  const session = getAuthSession();
  configureGateway({
    getToken: () => session.getToken(),
    storage: {
      get: async (key) => saved.get(key) ?? null,
      set: async (key, value) => void saved.set(key, value),
      remove: async (key) => void saved.delete(key)
    }
  });
  t.after(() => {
    forgetAvatars();
    resetAuthSessionForTest();
  });

  let reads = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/v1/auth/refresh')) {
      const { refreshToken } = JSON.parse(init.body);
      const userId = refreshToken === refreshFor(first) ? first : second;
      return Response.json({ userId, accessToken: accessFor(userId), refreshToken, expiresIn: 900 });
    }
    reads++;
    return init.headers.Authorization === `Bearer ${accessFor(first)}`
      ? new Response('image', { headers: { 'content-type': 'image/jpeg' } })
      : Response.json({ error: 'not_found' }, { status: 404 });
  });

  signIn(first);
  const url = await avatarUrl(friend);
  assert.match(url, /^blob:/);
  assert.equal(await avatarUrl(friend), url);
  signIn(second);
  assert.equal(await avatarUrl(friend), null);
  assert.equal(await avatarUrl(friend), null);
  signIn(first);
  assert.equal(await avatarUrl(friend), url);
  assert.equal(reads, 2);
});
