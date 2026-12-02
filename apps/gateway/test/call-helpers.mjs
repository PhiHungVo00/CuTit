import { chatApp, person, befriend, openDm, call } from './chat-helpers.mjs';
import { schema } from '../dist/db/client.js';
import { and, eq } from 'drizzle-orm';

/** Dự án 4 Task 13 — helper test cuộc gọi: đồng hồ giả (`clk.now`), push giả ghi lại, bus trong bộ nhớ. */
export async function callApp(env = {}, opts = {}) {
  const clk = { now: new Date('2026-12-01T08:00:00Z') };
  const pushed = [];
  const provider = { name: 'fake', send: async (tokens, msg) => (pushed.push({ tokens, msg }), { invalid: [] }) };
  const t = await chatApp(env, { clock: () => new Date(clk.now), push: { provider, delayMs: 5 }, ...opts });
  t.clk = clk;
  t.pushed = pushed;
  t.advance = (ms) => (clk.now = new Date(clk.now.getTime() + ms));
  return t;
}

export async function dm(t, a, b) {
  return openDm(t, a, b);
}

/** Nhóm: chủ + n thành viên (đều là bạn của chủ) → { owner, ms, cid } */
export async function group(t, prefix, n) {
  const owner = await person(t, `${prefix}-chu`);
  const ms = [];
  for (let i = 0; i < n; i++) {
    const m = await person(t, `${prefix}-tv${i}`);
    await befriend(t, owner, m);
    ms.push(m);
  }
  const r = await call(t, owner, 'POST', '/v1/chat/conversations', { title: `Nhóm ${prefix}`, memberIds: ms.map((m) => m.userId) });
  if (r.statusCode !== 200) throw new Error(`group ${r.statusCode}: ${r.body}`);
  return { owner, ms, cid: r.json().id };
}

export const startCall = (t, u, conversationId, kind = 'voice', inviteIds) => call(t, u, 'POST', '/v1/calls', { conversationId, kind, ...(inviteIds ? { inviteIds } : {}) });
export const act = (t, u, id, what, payload) => call(t, u, 'POST', `/v1/calls/${id}/${what}`, payload);
export const rowsOf = async (t, callId) => {
  const db = await t.dbp.get();
  const [c] = await db.select().from(schema.calls).where(eq(schema.calls.id, callId));
  const ps = await db.select().from(schema.callParticipants).where(eq(schema.callParticipants.callId, callId));
  return { c, ps };
};
export const sysMsgs = async (t, cid) => {
  const db = await t.dbp.get();
  return (await db.select().from(schema.chatMessages).where(and(eq(schema.chatMessages.conversationId, cid), eq(schema.chatMessages.kind, 'system')))).map((m) => m.systemEvent);
};
export const framesOf = (t, u, type) => t.bus.framesFor(u.userId).filter((f) => f.t === type);
/** GET /v1/calls/:id/ice (chỉ người đang ở trong cuộc gọi) */
export const iceReq = (t, u, callId) => t.app.inject({ method: 'GET', url: `/v1/calls/${callId}/ice`, headers: u.headers });
/** u gọi một người bạn mới (1-1) → { callId, peer } ; u vào cuộc gọi ngay */
export async function inCall(t, u, peerName, kind = 'voice') {
  const peer = await person(t, peerName);
  const r = await startCall(t, u, await dm(t, u, peer), kind);
  if (r.statusCode !== 200) throw new Error(`inCall ${r.statusCode}: ${r.body}`);
  return { callId: r.json().callId, peer };
}
export { person, befriend, call };
