import test from 'node:test';
import assert from 'node:assert/strict';

const { createPush, parsePushOpen, registerPush, PUSH_CHANNELS } = await import('../dist/push.js');

const CID = '3f2c1b7e-5d4a-4f0e-9a1b-2c3d4e5f6a7b';
const CALL = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';

/** Plugin giả: ghi lại lời gọi, cho phép bắn sự kiện như native. */
function fakePlugin({ perm = 'prompt', afterRequest = 'granted', registerThrows = false } = {}) {
  const calls = [];
  const handlers = new Map();
  let state = perm;
  const raw = {
    checkPermissions: async () => (calls.push('check'), { receive: state }),
    requestPermissions: async () => (calls.push('request'), (state = afterRequest), { receive: state }),
    register: async () => {
      calls.push('register');
      if (registerThrows) throw new Error('Default FirebaseApp is not initialized');
    },
    unregister: async () => void calls.push('unregister'),
    addListener: async (name, cb) => {
      calls.push(`listen:${name}`);
      handlers.set(name, cb);
      return { remove: async () => void handlers.delete(name) };
    },
  };
  return { raw, calls, fire: (n, p) => handlers.get(n)?.(p), handlers };
}

const mk = (p, supported = true) => createPush({ plugin: async () => ({ plugin: p.raw }), supported: () => supported });

test('web / không hỗ trợ ⇒ "unsupported", không đụng plugin, không lỗi', async () => {
  const p = fakePlugin();
  const push = mk(p, false);
  assert.equal(await push.registerPush(), 'unsupported');
  assert.deepEqual(p.calls, []);
  assert.equal(await push.unregisterPush(), undefined);
  assert.equal(typeof push.onPushToken(() => {}), 'function');
});

test('trên web (không native) hàm xuất mặc định trả "unsupported"', async () => {
  assert.equal(await registerPush(), 'unsupported');
});

test('từ chối quyền ⇒ "denied" và KHÔNG đăng ký token', async () => {
  const p = fakePlugin({ perm: 'prompt', afterRequest: 'denied' });
  const push = mk(p);
  assert.equal(await push.registerPush(), 'denied');
  assert.ok(p.calls.includes('request'));
  assert.ok(!p.calls.includes('register'));
});

test('quyền đã bị từ chối từ trước ⇒ "denied", không hiện lại hộp thoại xin', async () => {
  const p = fakePlugin({ perm: 'denied' });
  assert.equal(await mk(p).registerPush(), 'denied');
  assert.ok(!p.calls.includes('request'));
  assert.ok(!p.calls.includes('register'));
});

test('quyền đã cấp ⇒ "granted", không xin lại, có đăng ký', async () => {
  const p = fakePlugin({ perm: 'granted' });
  assert.equal(await mk(p).registerPush(), 'granted');
  assert.ok(!p.calls.includes('request'));
  assert.ok(p.calls.includes('register'));
});

test('token đến và token đổi ⇒ mọi người nghe nhận đúng token mới, kể cả đăng ký sau', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  const got = [];
  push.onPushToken((t) => got.push(t));
  await push.registerPush();
  p.fire('registration', { value: 'T'.repeat(30) });
  p.fire('registration', { value: 'U'.repeat(30) });
  assert.deepEqual(got, ['T'.repeat(30), 'U'.repeat(30)]);
  assert.equal(push.getPushToken(), 'U'.repeat(30));
  // người nghe đến muộn nhận ngay token hiện có
  const late = [];
  push.onPushToken((t) => late.push(t));
  assert.deepEqual(late, ['U'.repeat(30)]);
});

test('gọi registerPush hai lần không đăng ký listener hai lần', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  await push.registerPush();
  await push.registerPush();
  assert.equal(p.calls.filter((c) => c === 'listen:registration').length, 1);
});

test('thiếu Firebase (register ném lỗi) ⇒ không ném ra ngoài, vẫn "granted"', async () => {
  const p = fakePlugin({ perm: 'granted', registerThrows: true });
  assert.equal(await mk(p).registerPush(), 'granted');
});

test('registrationError (thiếu Firebase/không có Play Services) ⇒ nuốt êm, không có token', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  await push.registerPush();
  assert.doesNotThrow(() => p.fire('registrationError', { error: 'SERVICE_NOT_AVAILABLE' }));
  assert.equal(push.getPushToken(), undefined);
});

test('chạm thông báo tin nhắn ⇒ onPushOpen {type:"msg", cid}', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  const opens = [];
  push.onPushOpen((o) => opens.push(o));
  await push.registerPush();
  p.fire('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { type: 'msg', cid: CID } } });
  assert.deepEqual(opens, [{ type: 'msg', cid: CID }]);
});

test('chạm thông báo cuộc gọi ⇒ {type:"call", callId}; cold start: người nghe đăng ký TRƯỚC registerPush vẫn nhận', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  const opens = [];
  push.onPushOpen((o) => opens.push(o));
  await push.registerPush();
  p.fire('pushNotificationActionPerformed', { actionId: 'tap', notification: { data: { type: 'call', callId: CALL, fromName: 'Lan' } } });
  assert.deepEqual(opens, [{ type: 'call', callId: CALL }]);
});

test('parsePushOpen: dữ liệu lạ/sai ⇒ null (không điều hướng), id không phải UUID bị loại', () => {
  assert.equal(parsePushOpen(undefined), null);
  assert.equal(parsePushOpen({}), null);
  assert.equal(parsePushOpen({ type: 'hack' }), null);
  assert.equal(parsePushOpen({ type: 'msg' }), null, 'tin nhắn phải có cid');
  assert.equal(parsePushOpen({ type: 'msg', cid: '../../x' }), null);
  assert.equal(parsePushOpen({ type: 'call', callId: 'abc' }), null);
  assert.deepEqual(parsePushOpen({ type: 'friend' }), { type: 'friend' });
  assert.deepEqual(parsePushOpen({ type: 'feedback' }), { type: 'feedback' });
  assert.deepEqual(parsePushOpen({ type: 'msg', cid: CID.toUpperCase() }), { type: 'msg', cid: CID.toUpperCase() });
});

test('unregisterPush ⇒ trả token cũ, gọi plugin.unregister, gỡ listener, quên token; có thể đăng ký lại', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  await push.registerPush();
  p.fire('registration', { value: 'T'.repeat(30) });
  assert.equal(await push.unregisterPush(), 'T'.repeat(30));
  assert.ok(p.calls.includes('unregister'));
  assert.equal(p.handlers.size, 0);
  assert.equal(push.getPushToken(), undefined);
  await push.registerPush();
  assert.equal(p.calls.filter((c) => c === 'listen:registration').length, 2);
});

test('unregisterPush lỗi từ plugin vẫn không ném', async () => {
  const p = fakePlugin({ perm: 'granted' });
  p.raw.unregister = async () => {
    throw new Error('boom');
  };
  const push = mk(p);
  await push.registerPush();
  await assert.doesNotReject(push.unregisterPush());
});

test('thông báo lúc app ở nền trước ⇒ onPushReceived nhận dữ liệu đã kiểm', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = mk(p);
  const got = [];
  push.onPushReceived((o) => got.push(o));
  await push.registerPush();
  p.fire('pushNotificationReceived', { title: 'Lan', body: 'Chào', data: { type: 'msg', cid: CID } });
  assert.deepEqual(got, [{ type: 'msg', cid: CID, title: 'Lan', body: 'Chào' }]);
});

test('4 kênh thông báo khớp với phía Android: announcements, calls, friends, messages', () => {
  assert.deepEqual(Object.keys(PUSH_CHANNELS).sort(), ['announcements', 'calls', 'friends', 'messages']);
});

test('pushPermission: chỉ hỏi trạng thái, không bật hộp thoại, không đăng ký', async () => {
  const web = mk(fakePlugin(), false);
  assert.equal(await web.pushPermission(), 'unsupported');
  for (const [state, want] of [['granted', 'granted'], ['denied', 'denied'], ['prompt', 'prompt'], ['prompt-with-rationale', 'prompt']]) {
    const p = fakePlugin({ perm: state });
    assert.equal(await mk(p).pushPermission(), want);
    assert.deepEqual(p.calls, ['check']);
  }
});

test('plugin là proxy có .then (như Capacitor): không treo vì được bọc', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const proxy = new Proxy(p.raw, { get: (t, k) => (k === 'then' ? () => { throw new Error('then bị dò'); } : t[k]) });
  const push = createPush({ plugin: async () => ({ plugin: proxy }), supported: () => true });
  assert.equal(await push.pushPermission(), 'granted');
});

test('Firebase chưa cấu hình (không có google-services.json) ⇒ KHÔNG gọi plugin.register (nó làm sập app ở native), vẫn "granted"', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = createPush({ plugin: async () => ({ plugin: p.raw }), supported: () => true, configured: async () => false });
  assert.equal(await push.registerPush(), 'granted');
  assert.ok(!p.calls.includes('register'));
  // hỏi trạng thái cấu hình lỗi ⇒ coi như chưa cấu hình (an toàn)
  const q = fakePlugin({ perm: 'granted' });
  const push2 = createPush({ plugin: async () => ({ plugin: q.raw }), supported: () => true, configured: async () => { throw new Error('x'); } });
  assert.equal(await push2.registerPush(), 'granted');
  assert.ok(!q.calls.includes('register'));
  // đã cấu hình ⇒ đăng ký bình thường
  const r = fakePlugin({ perm: 'granted' });
  await createPush({ plugin: async () => ({ plugin: r.raw }), supported: () => true, configured: async () => true }).registerPush();
  assert.ok(r.calls.includes('register'));
});

test('Firebase chưa cấu hình ⇒ unregisterPush KHÔNG gọi plugin.unregister (cũng làm sập app), vẫn dọn listener + token (Codex #80)', async () => {
  const p = fakePlugin({ perm: 'granted' });
  const push = createPush({ plugin: async () => ({ plugin: p.raw }), supported: () => true, configured: async () => false });
  await push.registerPush();
  assert.ok(p.handlers.size > 0);
  await push.unregisterPush();
  assert.ok(!p.calls.includes('unregister'));
  assert.equal(p.handlers.size, 0);
  // cấu hình lỗi ⇒ coi như chưa cấu hình
  const q = fakePlugin({ perm: 'granted' });
  const push2 = createPush({ plugin: async () => ({ plugin: q.raw }), supported: () => true, configured: async () => { throw new Error('x'); } });
  await push2.registerPush();
  await push2.unregisterPush();
  assert.ok(!q.calls.includes('unregister'));
});

test('parsePushOpen: loại cuộc gọi chỉ nhận voice/video; giá trị lạ bị bỏ, thông báo vẫn mở', () => {
  assert.deepEqual(parsePushOpen({ type: 'call', callId: CALL, callKind: 'video' }), { type: 'call', callId: CALL, callKind: 'video' });
  assert.deepEqual(parsePushOpen({ type: 'call', callId: CALL, callKind: 'voice' }), { type: 'call', callId: CALL, callKind: 'voice' });
  assert.deepEqual(parsePushOpen({ type: 'call', callId: CALL, callKind: 'x&y=1' }), { type: 'call', callId: CALL });
});
