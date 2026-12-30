import test from 'node:test';
import assert from 'node:assert/strict';
import { configureGateway } from '../dist/index.js';
import { avatarUrl, forgetAvatars, friendAvatarUrl, removeAvatar, uploadAvatar } from '../dist/avatar.js';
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

test('chibi lưu cùng ảnh, ảnh tệp không kèm công thức, không gửi lại 401 dưới chủ mới', async t => {
  const owner = id(11);
  let account = owner;
  const body = new Blob([new Uint8Array(30)], { type: 'image/jpeg' });
  const writes = [];
  configureGateway({
    storage: {
      get: async key => key === AUTH_STORAGE_KEY ? JSON.stringify({ userId: account, kind: 'account', refreshToken: 'test-refresh-' + account }) : null,
      set: async () => {}, remove: async () => {}
    }
  });
  t.after(() => { forgetAvatars(); resetAuthSessionForTest(); });
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/v1/auth/refresh')) {
      return Response.json({ userId: account, accessToken: 'token-' + account, refreshToken: 'test-refresh-' + account, expiresIn: 900 });
    }
    assert(url.endsWith('/v1/me/avatar'));
    assert.equal(init.headers.Authorization, 'Bearer token-' + owner);
    writes.push({ method: init.method, data: init.body && JSON.parse(init.body) });
    if (writes.length === 3) {
      account = id(12);
      return Response.json({ error: 'expired' }, { status: 401 });
    }
    return new Response(null, { status: 204 });
  });
  await uploadAvatar(body, { userId: owner, chibi: '51421101' });
  assert.deepEqual(Object.keys(writes[0].data).sort(), ['chibi', 'image']);
  assert.equal(writes[0].data.chibi, '51421101');
  await uploadAvatar(body, { userId: owner });
  assert.deepEqual(Object.keys(writes[1].data), ['image']);
  await assert.rejects(uploadAvatar(body, { userId: owner, chibi: 'https://example.org' }));
  await assert.rejects(uploadAvatar(body, { userId: owner, chibi: '51421101' }));
  await assert.rejects(removeAvatar(owner));
  assert.equal(writes.length, 3);
});

test('ảnh cạnh lời mời và gợi ý: đọc theo mã trong danh sách, mã sai dạng không gọi mạng', async t => {
  const me = id(21);
  configureGateway({
    storage: {
      get: async key => key === AUTH_STORAGE_KEY ? JSON.stringify({ userId: me, kind: 'account', refreshToken: 'test-refresh-' + me }) : null,
      set: async () => {}, remove: async () => {}
    }
  });
  t.after(() => resetAuthSessionForTest());
  const paths = [];
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/v1/auth/refresh')) return Response.json({ userId: me, accessToken: 'token-' + me, refreshToken: 'test-refresh-' + me, expiresIn: 900 });
    paths.push(url.slice(url.indexOf('/v1/')));
    return new Response('image', { headers: { 'content-type': 'image/webp' } });
  });
  const { signal } = new AbortController();
  const suggestion = 'a'.repeat(32);
  assert.match(await friendAvatarUrl({ kind: 'request', id: id(5) }, signal), /^blob:/);
  assert.match(await friendAvatarUrl({ kind: 'suggestion', id: suggestion }, signal), /^blob:/);
  await assert.rejects(friendAvatarUrl({ kind: 'suggestion', id: '../../me' }, signal));
  assert.deepEqual(paths, [`/v1/friends/requests/${id(5)}/avatar`, `/v1/friends/suggestions/${suggestion}/avatar`]);
});
