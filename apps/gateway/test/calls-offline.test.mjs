import test from 'node:test';
import assert from 'node:assert/strict';
import { act, callApp, dm, inCall, person, rowsOf, startCall } from './call-helpers.mjs';

/**
 * Lỗi #8 thử điện thoại thật (docs/nhat-ky/THU-DIEN-THOAI-THAT.md): rút cáp/mất mạng/tắt app giữa cuộc gọi thì client
 * không kịp gửi `leave`, server giữ người đó "đang trong cuộc gọi" tới 6 giờ nên mọi lần gọi sau đều 409 `call_busy`.
 * Bộ quét giờ cho người đã vào cuộc nhưng KHÔNG còn kết nối WS nào rời cuộc sau một khoảng ân hạn.
 * Giữ nguyên: người còn WS (kể cả ở nền khi đang gọi, hoặc trên máy khác cùng tài khoản) không bị cho rời;
 * mất kết nối ngắn (đổi mạng) rồi nối lại cũng không bị cho rời.
 */

const GRACE = 90_000;

test('Người đã vào cuộc mà mất hết WS quá ân hạn → bộ quét cho rời; 1-1 kết thúc và gọi lại được ngay', async () => {
  const t = await callApp();
  try {
    const a = await person(t, 'off-a');
    const { callId, peer } = await inCall(t, a, 'off-b');
    t.bus.setOnline(a.userId, true);
    t.bus.setOnline(peer.userId, true);
    assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
    // A rút cáp: không gửi được leave, WS bị server đóng vì quá hạn pong
    t.bus.setOnline(a.userId, false);
    await t.app.calls.sweep();
    assert.equal((await rowsOf(t, callId)).c.endedAt, null, 'vừa thấy mất kết nối thì chưa cho rời');
    t.advance(GRACE - 1_000);
    await t.app.calls.sweep();
    assert.equal((await rowsOf(t, callId)).c.endedAt, null, 'chưa hết ân hạn');
    t.advance(2_000);
    await t.app.calls.sweep();
    const { c, ps } = await rowsOf(t, callId);
    assert.ok(ps.find((p) => p.userId === a.userId).leftAt, 'A được cho rời');
    assert.equal(c.endReason, 'hangup', '1-1 đã nhấc: một bên rời thì kết thúc');
    // mở lại app: gọi tiếp không còn 409
    t.bus.setOnline(a.userId, true);
    const again = await startCall(t, a, c.conversationId);
    assert.equal(again.statusCode, 200, again.body);
    await act(t, a, again.json().callId, 'leave');
  } finally {
    await t.close();
  }
});

test('Còn WS (đang gọi ở nền hoặc máy khác cùng tài khoản) thì không bị cho rời dù lâu', async () => {
  const t = await callApp();
  try {
    const a = await person(t, 'on-a');
    const { callId, peer } = await inCall(t, a, 'on-b');
    t.bus.setOnline(a.userId, true, false);
    t.bus.setOnline(peer.userId, true, false);
    assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
    for (let i = 0; i < 5; i++) {
      t.advance(60_000);
      await t.app.calls.sweep();
    }
    const { c, ps } = await rowsOf(t, callId);
    assert.equal(c.endedAt, null);
    assert.ok(ps.every((p) => p.joinedAt && !p.leftAt));
    await act(t, a, callId, 'leave');
  } finally {
    await t.close();
  }
});

test('Mất kết nối ngắn (đổi mạng) rồi nối lại trước khi hết ân hạn thì vẫn ở trong cuộc', async () => {
  const t = await callApp();
  try {
    const a = await person(t, 'net-a');
    const { callId, peer } = await inCall(t, a, 'net-b');
    t.bus.setOnline(a.userId, true);
    t.bus.setOnline(peer.userId, true);
    assert.equal((await act(t, peer, callId, 'join')).statusCode, 200);
    t.bus.setOnline(a.userId, false);
    await t.app.calls.sweep();
    t.advance(60_000);
    t.bus.setOnline(a.userId, true);
    await t.app.calls.sweep();
    // mất lần nữa: đếm lại từ đầu, không cộng dồn lần trước
    t.bus.setOnline(a.userId, false);
    await t.app.calls.sweep();
    t.advance(60_000);
    await t.app.calls.sweep();
    assert.equal((await rowsOf(t, callId)).c.endedAt, null);
    t.bus.setOnline(a.userId, true);
    await act(t, a, callId, 'leave');
  } finally {
    await t.close();
  }
});

test('Người mới được mời (chưa vào) không bị bộ quét mất-kết-nối đụng tới; vẫn theo luật 45 giây', async () => {
  const t = await callApp();
  try {
    const a = await person(t, 'inv-a');
    const b = await person(t, 'inv-b');
    t.bus.setOnline(a.userId, true);
    const { callId } = (await startCall(t, a, await dm(t, a, b))).json();
    await t.app.calls.sweep();
    t.advance(30_000);
    await t.app.calls.sweep();
    const { c, ps } = await rowsOf(t, callId);
    assert.equal(c.endedAt, null);
    assert.equal(ps.find((p) => p.userId === b.userId).leftAt, null, 'B chưa nhấc, không có WS: vẫn đang đổ chuông');
    await act(t, a, callId, 'leave');
  } finally {
    await t.close();
  }
});
