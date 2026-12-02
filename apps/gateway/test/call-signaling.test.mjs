import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { act, callApp, dm, framesOf, group, person, startCall } from './call-helpers.mjs';

/** Dự án 4 Task 13 — call.signal chỉ chuyển cho người trong cuộc gọi; khung call.* xử lý như REST */
let t;
before(async () => {
  t = await callApp();
});
after(() => t.close());

const sig = (callId, to, data = { sdp: 'x' }) => ({ t: 'call.signal', callId, to, data });

test('call.signal: chuyển cho người trong cuộc gọi; bỏ khi tới người ngoài/không trong cuộc/người gửi chưa vào', async () => {
  const { owner, ms, cid } = await group(t, 'sg', 3);
  const [b, c, d] = ms;
  const { callId } = (await startCall(t, owner, cid, 'voice', [b.userId, c.userId])).json();
  await act(t, b, callId, 'join');
  const out = await person(t, 'sg-ngoai');
  const calls = t.app.calls;

  await calls.handleFrame(owner.userId, sig(callId, b.userId));
  const got = framesOf(t, b, 'call.signal');
  assert.equal(got.length, 1);
  assert.equal(got[0].from, owner.userId);
  assert.deepEqual(got[0].data, { sdp: 'x' });

  for (const target of [c, d, out]) {
    await calls.handleFrame(owner.userId, sig(callId, target.userId));
    assert.equal(framesOf(t, target, 'call.signal').length, 0, `không chuyển tới ${target.name}`);
  }
  await calls.handleFrame(out.userId, sig(callId, b.userId));
  await calls.handleFrame(c.userId, sig(callId, b.userId));
  assert.equal(framesOf(t, b, 'call.signal').length, 1);
  await calls.handleFrame(owner.userId, sig(randomUUID(), b.userId));
  assert.equal(framesOf(t, b, 'call.signal').length, 1);
  await act(t, b, callId, 'leave');
  await calls.handleFrame(owner.userId, sig(callId, b.userId));
  assert.equal(framesOf(t, b, 'call.signal').length, 1);
});

test('call.signal quá 8 KB → bỏ và báo lỗi cho người gửi', async () => {
  const a = await person(t, 'sa');
  const b = await person(t, 'sb');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await act(t, b, callId, 'join');
  await t.app.calls.handleFrame(a.userId, sig(callId, b.userId, { sdp: 'y'.repeat(9000) }));
  assert.equal(framesOf(t, b, 'call.signal').length, 0);
  assert.ok(framesOf(t, a, 'error').some((e) => e.code === 'signal_too_large'));
  await t.app.calls.handleFrame(a.userId, sig(callId, b.userId, { sdp: 'z'.repeat(7000) }));
  assert.equal(framesOf(t, b, 'call.signal').length, 1, '7 KB vẫn qua');
});

test('Khung call.accept/leave/join xử lý như REST; lỗi trả khung error{code, ref}', async () => {
  const a = await person(t, 'fa');
  const b = await person(t, 'fb');
  const cid = await dm(t, a, b);
  const { callId } = (await startCall(t, a, cid)).json();
  await t.app.calls.handleFrame(b.userId, { t: 'call.accept', callId });
  assert.ok(framesOf(t, a, 'call.state').some((f) => f.callId === callId && f.participants.some((p) => p.userId === b.userId && p.state === 'joined')));
  await t.app.calls.handleFrame(b.userId, { t: 'call.leave', callId });
  await t.app.calls.handleFrame(a.userId, { t: 'call.leave', callId });
  await t.app.calls.handleFrame(b.userId, { t: 'call.join', callId });
  assert.ok(framesOf(t, b, 'error').some((e) => e.code === 'call_not_found' && e.ref === callId));
});
