import test from 'node:test';
import assert from 'node:assert/strict';
import { act, callApp, dm, person, rowsOf, startCall } from './call-helpers.mjs';

/**
 * Kế hoạch Azure Task 1 — cho Neon ngủ được: bộ quét cuộc gọi 5 giây chỉ chạm DB khi còn cuộc gọi mở.
 * Mỗi test dựng app mới để cờ "có thể còn cuộc gọi mở" bắt đầu từ trạng thái khởi động.
 */

test('sweepIfNeeded: khởi động quét một lần rồi im khi không có cuộc gọi', async () => {
  const t = await callApp();
  try {
    assert.equal(await t.app.calls.sweepIfNeeded(), true, 'lần đầu sau khởi động phải quét (bắt cuộc gọi treo)');
    assert.equal(await t.app.calls.sweepIfNeeded(), false, 'không còn cuộc gọi mở thì không chạm DB');
    assert.equal(await t.app.calls.sweepIfNeeded(), false);
  } finally {
    await t.close();
  }
});

test('sweepIfNeeded: có cuộc gọi mở thì quét, kết thúc rồi thì im', async () => {
  const t = await callApp();
  try {
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    assert.equal(await t.app.calls.sweepIfNeeded(), false);
    const a = await person(t, 'idle-a');
    const b = await person(t, 'idle-b');
    const r = await startCall(t, a, await dm(t, a, b));
    assert.equal(r.statusCode, 200, r.body);
    const { callId } = r.json();
    assert.equal(await t.app.calls.sweepIfNeeded(), true, 'có cuộc gọi đang đổ chuông');
    assert.equal((await rowsOf(t, callId)).c.endedAt, null, 'chưa tới 45 giây thì chưa kết thúc');
    t.advance(46_000);
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    const { c } = await rowsOf(t, callId);
    assert.ok(c.endedAt, 'hết 45 giây không ai nhấc thì kết thúc');
    assert.equal(c.endReason, 'no_answer');
    assert.equal(await t.app.calls.sweepIfNeeded(), false, 'hết cuộc gọi mở thì im lại');
  } finally {
    await t.close();
  }
});

test('sweepIfNeeded: start xen giữa lúc kiểm tra không bị mất', async () => {
  const t = await callApp();
  try {
    const a = await person(t, 'race-a');
    const b = await person(t, 'race-b');
    const cid = await dm(t, a, b);
    // cờ còn `true` (vừa khởi động): bắt đầu một lần quét nhưng chưa chờ, rồi mở cuộc gọi NGAY (cùng nhịp):
    // truy vấn "còn cuộc gọi mở?" của lần quét chạy trước khi cuộc gọi được ghi, nên đọc ra rỗng (trạng thái cũ)
    const p = t.app.calls.sweepIfNeeded();
    const s = t.app.calls.start(a.userId, { conversationId: cid, kind: 'voice' });
    const [swept, { callId }] = await Promise.all([p, s]);
    assert.equal(swept, true);
    assert.equal(await t.app.calls.sweepIfNeeded(), true, 'cuộc gọi vừa mở không được bỏ sót');
    t.advance(46_000);
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    assert.equal((await rowsOf(t, callId)).c.endReason, 'no_answer');
  } finally {
    await t.close();
  }
});

test('sweepIfNeeded: cuộc gọi đã nhấc vẫn được quét tới khi quá 6 giờ', async () => {
  const t = await callApp();
  try {
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    const a = await person(t, 'long-a');
    const b = await person(t, 'long-b');
    const r = await startCall(t, a, await dm(t, a, b));
    assert.equal(r.statusCode, 200, r.body);
    const { callId } = r.json();
    const j = await act(t, b, callId, 'join');
    assert.equal(j.statusCode, 200, j.body);
    t.advance(46_000);
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    assert.equal((await rowsOf(t, callId)).c.endedAt, null, 'đã nhấc máy thì không tính nhỡ');
    t.advance(6 * 3600_000);
    assert.equal(await t.app.calls.sweepIfNeeded(), true);
    assert.equal((await rowsOf(t, callId)).c.endReason, 'timeout');
    assert.equal(await t.app.calls.sweepIfNeeded(), false);
  } finally {
    await t.close();
  }
});
