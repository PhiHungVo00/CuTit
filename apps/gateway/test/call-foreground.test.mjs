import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { eq } from 'drizzle-orm';
import { startWs } from './ws-helpers.mjs';
import { schema } from '../dist/db/client.js';
import { startPushNotifier } from '../dist/services/push/notify.js';

test('Cuộc gọi: máy treo, nhiều thiết bị, trả lời, kết thúc và thu hồi trong lúc kiểm tra', async (t) => {
  const s = await startWs();
  t.after(() => s.close());
  const sent = [];
  const hub = s.app.realtime;
  const a = await s.user({ name: 'Lan' });
  const b = await s.user({ name: 'Mai' });
  const live = await s.ready(b.id);
  const dead = await s.ready(b.id);
  const other = await s.ready(a.id);
  const [conv] = await s.db.insert(schema.conversations).values({ kind: 'dm', dmKey: [a.id, b.id].sort().join(':') }).returning();
  for (const u of [a, b]) await s.db.insert(schema.conversationMembers).values({ conversationId: conv.id, userId: u.id });
  const [userA, userB] = [a.id, b.id].sort();
  await s.db.insert(schema.friendships).values({ userA, userB });
  const token = 'test-' + randomUUID();
  const consentId = randomUUID();
  await s.db.insert(schema.pushTokens).values({ userId: b.id, token, consentId, platform: 'android', callActions: true });
  const deps = {
    db: s.dbp, bus: hub, log: s.app.log, eligibility: async () => ({ ok: true }),
    provider: {
      name: 'fake',
      send: async (tokens, msg, ids) => {
        sent.push({ tokens, id: ids.get(token), callId: msg.data.callId, type: msg.data.type });
        return { invalid: [] };
      }
    }
  };
  let push = startPushNotifier({ ...deps, callProbeMs: 150 });
  async function ring(over = {}) {
    const [call] = await s.db.insert(schema.calls).values({ conversationId: conv.id, initiatorId: a.id, kind: 'voice', ...over }).returning();
    await s.db.insert(schema.callParticipants).values({ callId: call.id, userId: b.id });
    const frame = { t: 'call.invite', callId: call.id, cid: conv.id, kind: 'voice', from: { id: a.id, displayName: 'Lan' } };
    sent.length = 0;
    hub.publish([b.id], frame);
    hub.publish([b.id], frame);
    return call.id;
  }
  const finish = id => s.db.update(schema.calls).set({ endedAt: new Date(), endReason: 'hangup' }).where(eq(schema.calls.id, id));
  const settle = async (id, types = []) => {
    await push.flush();
    assert.deepEqual(sent, types.map(type => ({ tokens: [token], id: consentId, callId: id, type })));
    await finish(id);
  };
  async function visible(socket) {
    socket.send({ t: 'visibility', foreground: true });
    for (let i = 0; i < 80 && !hub.isForeground(b.id); i++) await delay(5);
    assert.equal(hub.isForeground(b.id), true);
  }
  try {
    await visible(dead);
    const stale = await ring();
    await push.flush();
    assert.deepEqual(sent.map(x => x.type), ['call']);
    assert.equal(dead.frames.filter(f => f.t === 'ping').length, 1);
    assert.equal(other.frames.filter(f => f.t === 'ping').length, 0);
    assert.equal(live.frames.filter(f => f.t === 'ping').length, 0);
    // Lời mời đã đẩy, nhấc máy ở nơi khác: thu ngay, không đợi cả cuộc gọi kết thúc.
    const state = { t: 'call.state', callId: stale, participants: [{ userId: b.id, displayName: 'Mai', state: 'joined' }] };
    hub.publish([b.id], state);
    hub.publish([b.id], state);
    hub.publish([b.id], { t: 'call.end', callId: stale, reason: 'hangup' });
    await settle(stale, ['call', 'call_end']);
    await visible(live);
    await delay(60);
    const active = await ring();
    await live.waitFrame(f => f.t === 'ping');
    live.send({ t: 'pong' });
    await settle(active);
    const accepted = await ring();
    await s.db.update(schema.callParticipants).set({ joinedAt: new Date() }).where(eq(schema.callParticipants.callId, accepted));
    await settle(accepted);
    const ended = await ring();
    await finish(ended);
    hub.publish([b.id], { t: 'call.end', callId: ended, reason: 'hangup' });
    await settle(ended);
    await settle(await ring({ startedAt: new Date(Date.now() - 46_000) }));
    const blocked = await ring();
    await s.db.insert(schema.userBlocks).values({ blockerId: b.id, blockedId: a.id });
    await settle(blocked);
    await s.db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, b.id));
    const unlinked = await ring();
    await s.db.delete(schema.friendships).where(eq(schema.friendships.userA, userA));
    await settle(unlinked);
    await s.db.insert(schema.friendships).values({ userA, userB });
    const revoked = await ring();
    await s.db.delete(schema.pushTokens).where(eq(schema.pushTokens.token, token));
    await settle(revoked);
    await s.db.insert(schema.pushTokens).values({ userId: b.id, token, consentId, platform: 'android', callActions: true });
    const stopping = await ring();
    await push.stop();
    await settle(stopping);
  } finally {
    await push.stop();
  }
});
