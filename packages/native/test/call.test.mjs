import test from 'node:test';
import assert from 'node:assert/strict';

const call = await import('../dist/call.js');
const { createCallBridge } = call;

function fakePlugin({ startThrows = false } = {}) {
  const calls = [];
  const handlers = new Map();
  const raw = {
    start: async (o) => {
      calls.push(['start', o]);
      if (startThrows) throw new Error('SecurityException');
    },
    stop: async () => void calls.push(['stop']),
    setSpeaker: async (o) => (calls.push(['setSpeaker', o]), { route: o.on ? 'speaker' : 'earpiece' }),
    requestCallPermissions: async (o) => (calls.push(['perm', o]), { mic: 'granted', camera: 'denied', bluetooth: 'granted' }),
    addListener: async (name, cb) => {
      handlers.set(name, cb);
      return { remove: async () => void handlers.delete(name) };
    }
  };
  return { raw, calls, handlers, fire: (n, p) => handlers.get(n)?.(p) };
}
const mk = (p, supported = true) => createCallBridge({ plugin: () => ({ plugin: p.raw }), supported: () => supported });
const opts = { title: 'Đang gọi', peerName: 'Lan', video: false, hangupLabel: 'Kết thúc' };
const tick = () => new Promise((r) => setImmediate(r));

test('web: mọi hàm không làm gì và không ném; quyền trả unsupported', async () => {
  const p = fakePlugin();
  const b = mk(p, false);
  await b.startCallService(opts);
  await b.stopCallService();
  await b.setSpeaker(true);
  b.onHangup(() => {})();
  b.onAudioRouteChanged(() => {})();
  assert.deepEqual(await b.requestCallPermissions({ video: true }), { mic: 'unsupported', camera: 'unsupported', bluetooth: 'unsupported' });
  assert.deepEqual(p.calls, []);
});

test('start/stop đúng một lần mỗi cuộc, gọi lặp không nhân đôi', async () => {
  const p = fakePlugin();
  const b = mk(p);
  await b.startCallService(opts);
  await b.startCallService(opts);
  await b.stopCallService();
  await b.stopCallService();
  assert.deepEqual(p.calls.map((c) => c[0]), ['start', 'stop']);
  assert.deepEqual(p.calls[0][1], opts);
});

test('dừng ngay sau khi bật (chưa kịp xong): vẫn đúng thứ tự start rồi stop', async () => {
  const p = fakePlugin();
  const b = mk(p);
  const a = b.startCallService(opts);
  const z = b.stopCallService();
  await Promise.all([a, z]);
  assert.deepEqual(p.calls.map((c) => c[0]), ['start', 'stop']);
});

test('start bị hệ thống từ chối: không ném, cuộc gọi vẫn chạy', async () => {
  const p = fakePlugin({ startThrows: true });
  const b = mk(p);
  await b.startCallService(opts);
  await b.stopCallService();
});

test('setSpeaker chuyển xuống plugin; quyền trả nguyên kết quả', async () => {
  const p = fakePlugin();
  const b = mk(p);
  await b.setSpeaker(true);
  await b.setSpeaker(false);
  assert.deepEqual(p.calls.map((c) => c[1]), [{ on: true }, { on: false }]);
  assert.equal((await b.requestCallPermissions({ video: true })).camera, 'denied');
});

test('nghe nút Kết thúc và đổi tuyến âm thanh; hủy nghe thì không còn nhận; tuyến lạ bị bỏ', async () => {
  const p = fakePlugin();
  const b = mk(p);
  const got = [];
  const off1 = b.onHangup(() => got.push('hang'));
  const off2 = b.onAudioRouteChanged((r) => got.push(r));
  await tick();
  p.fire('hangup', {});
  p.fire('routeChanged', { route: 'bluetooth' });
  p.fire('routeChanged', { route: 'xyz' });
  assert.deepEqual(got, ['hang', 'bluetooth']);
  off1();
  off2();
  await tick();
  p.fire('hangup', {});
  assert.deepEqual(got, ['hang', 'bluetooth']);
});

test('web thật: export mặc định không ném', async () => {
  await call.startCallService(opts);
  await call.stopCallService();
  await call.setSpeaker(true);
});

test('nút trên thông báo cuộc gọi đến: chỉ chuyển sự kiện đúng dạng; web không đụng plugin', async () => {
  const p = fakePlugin();
  const got = [];
  mk(p).onCallAction((a) => got.push(a));
  await tick();
  const callId = '8a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
  const conversationId = 'b7583c4e-1111-4444-aaaa-123456789010';
  const consentId = '499cd291-6a54-4ba7-98bf-530ec559c6b3';
  p.fire('callAction', { action: 'answer', callId, conversationId });
  p.fire('callAction', { action: 'decline', callId, consentId: 'bad' });
  p.fire('callAction', { consentId, action: 'decline', callId, conversationId, video: false });
  p.fire('callAction', { consentId, action: 'answer', callId, conversationId: '../x' });
  p.fire('callAction', { consentId, action: 'answer', callId, conversationId });
  p.fire('callAction', { consentId, action: 'answer', callId, video: true, inApp: true });
  p.fire('callAction', { consentId, action: 'hack', callId });
  p.fire('callAction', { consentId, action: 'decline', callId: '../x' });
  assert.deepEqual(got, [
    { consentId, action: 'decline', callId, video: false, inApp: false },
    { consentId, action: 'answer', callId, video: false, inApp: false },
    { consentId, action: 'answer', callId, video: false, inApp: false, conversationId },
    { consentId, action: 'answer', callId, video: true, inApp: true }
  ]);
  const web = fakePlugin();
  mk(web, false).onCallAction(() => {})();
  assert.equal(web.handlers.size, 0);
});
