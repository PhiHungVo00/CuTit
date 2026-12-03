import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { CHAT_RETENTION } from '@vietlearning/contracts/api';
import { runChatCleanup } from '../dist/jobs/chatCleanup.js';
import { setup } from './chat-admin-helpers.mjs';

/** Dự án 4 Task 18 — job dọn hằng ngày: đúng mốc, idempotent, đồng hồ giả. */
const DAY = 86_400_000;
const later = (days) => new Date(Date.now() + days * DAY);
const zero = { evidence: 0, unattached: 0, pushTokens: 0, friendRequests: 0 };
const counts = ({ evidence, unattached, pushTokens, friendRequests }) => ({ evidence, unattached, pushTokens, friendRequests });
const exists = async (t, key) => {
  const f = await t.blob.get(key);
  f?.stream.destroy();
  return f !== null;
};

async function reported() {
  const t = await setup();
  const x = await t.user('Xau');
  const y = await t.user('Yen');
  const cid = await t.dm(x, y);
  const img = await t.sendImage(x, cid);
  const r = await t.report(y, { conversationId: cid, messageId: img.id, reportedUserId: x.userId, reason: 'sexual', note: 'ghi chú' });
  assert.equal(r.statusCode, 200, r.body);
  const resolve = async (id = r.json().id) => assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'dismiss' })).statusCode, 200);
  const att = async () => (await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId)))[0];
  return { t, x, y, cid, img, id: r.json().id, resolve, att };
}

test('hằng số lưu giữ đúng đặc tả', () => {
  assert.deepEqual({ ...CHAT_RETENTION }, { evidenceDays: 30, friendRequestPendingDays: 30 });
});

test('báo cáo mở: giữ mãi; đóng chưa đủ 30 ngày: giữ; quá 30 ngày: xóa snapshot + ghi chú, bỏ ghim; chạy lại không đổi', async () => {
  const { t, resolve, att } = await reported();
  try {
    assert.deepEqual(counts(await runChatCleanup(t.db, t.blob, later(45))), zero);
    await resolve();
    assert.equal((await att()).pinnedByReport, true, 'đóng báo cáo chưa bỏ ghim: giữ đủ 30 ngày');
    assert.equal((await runChatCleanup(t.db, t.blob, later(29))).evidence, 0);
    assert.equal((await runChatCleanup(t.db, t.blob, later(31))).evidence, 1);
    const [row] = await t.rows(schema.chatReports);
    assert.deepEqual(row.snapshot, []);
    assert.equal(row.note, null);
    assert.equal(row.status, 'dismissed');
    assert.equal((await att()).pinnedByReport, false);
    assert.equal((await att()).purgedAt, null, 'tệp còn gắn vào tin thì là tệp chat bình thường');
    assert.deepEqual(counts(await runChatCleanup(t.db, t.blob, later(31))), zero);
  } finally {
    await t.close();
  }
});

test('người bị báo cáo đã xóa tài khoản: tệp bằng chứng bị xóa thật khi hết hạn 30 ngày sau đóng', async () => {
  const { t, x, img, resolve } = await reported();
  try {
    assert.equal((await t.app.inject({ method: 'DELETE', url: '/v1/me', headers: x.headers, payload: { mode: 'now' } })).statusCode, 200);
    await resolve();
    await runChatCleanup(t.db, t.blob, later(2));
    assert.equal(await exists(t, img.key), true, 'chưa đủ 30 ngày: bằng chứng còn');
    await runChatCleanup(t.db, t.blob, later(31));
    assert.equal(await exists(t, img.key), false);
  } finally {
    await t.close();
  }
});

test('hai báo cáo cùng một tệp: còn một báo cáo chưa hết hạn thì giữ ghim', async () => {
  const { t, x, cid, img, id, resolve, att } = await reported();
  try {
    const y2 = (await t.rows(schema.conversationMembers, eq(schema.conversationMembers.conversationId, cid))).find((m) => m.userId !== x.userId);
    await t.db.insert(schema.chatReports).values({ reporterId: y2.userId, reportedUserId: x.userId, conversationId: cid, reason: 'spam', snapshot: [{ seq: 1, attachment: { id: img.attachmentId } }] });
    await resolve(id);
    assert.equal((await runChatCleanup(t.db, t.blob, later(31))).evidence, 1);
    assert.equal((await att()).pinnedByReport, true);
  } finally {
    await t.close();
  }
});

test('nhóm đã giải tán còn tệp ghim: dọn khi bằng chứng hết hạn', async () => {
  const t = await setup();
  try {
    const owner = await t.user('Chu');
    const bad = await t.user('Xau');
    const gid = await t.group(owner, [bad]);
    const img = await t.sendImage(bad, gid);
    const id = (await t.report(owner, { conversationId: gid, messageId: img.id, reportedUserId: bad.userId, reason: 'sexual' })).json().id;
    assert.equal((await t.api(owner, 'DELETE', `/v1/chat/groups/${gid}`)).statusCode, 204);
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'dismiss' })).statusCode, 200);
    await runChatCleanup(t.db, t.blob, later(1));
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 1);
    await runChatCleanup(t.db, t.blob, later(31));
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 0);
    assert.equal(await exists(t, img.key), false);
  } finally {
    await t.close();
  }
});

test('lời mời chờ quá 30 ngày bị hủy; token đẩy quá 60 ngày bị xóa; tệp chưa gắn > 1 giờ bị dọn; sweepCalls được gọi', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const b = await t.user('Binh');
    const cid = await t.dm(a, b);
    const c = await t.user('Cuong');
    const ago = (days) => new Date(Date.now() - days * DAY);
    await t.db.insert(schema.friendRequests).values([
      { fromUserId: a.userId, toUserId: c.userId, createdAt: ago(31) },
      { fromUserId: b.userId, toUserId: c.userId, createdAt: ago(29) }
    ]);
    await t.db.insert(schema.pushTokens).values([
      { userId: a.userId, token: 'cu'.repeat(20), platform: 'android', lastSeenAt: ago(61) },
      { userId: a.userId, token: 'moi'.repeat(20), platform: 'android', lastSeenAt: ago(1) }
    ]);
    await t.db.insert(schema.chatAttachments).values({ conversationId: cid, uploaderId: a.userId, blobKey: `chat/${cid}/x.png`, media: 'image', contentType: 'image/png', bytes: 1, createdAt: ago(1) });
    let swept = 0;
    const sweepCalls = async () => void swept++;
    const first = await runChatCleanup(t.db, t.blob, new Date(), { sweepCalls });
    assert.deepEqual(counts(first), { evidence: 0, unattached: 1, pushTokens: 1, friendRequests: 1 });
    assert.equal(swept, 1);
    const reqs = await t.rows(schema.friendRequests);
    assert.deepEqual(reqs.map((r) => r.status).sort(), ['canceled', 'pending']);
    assert.deepEqual(counts(await runChatCleanup(t.db, t.blob, new Date(), { sweepCalls })), zero);
    assert.equal(CHAT_RETENTION.friendRequestPendingDays, 30);
  } finally {
    await t.close();
  }
});

test('tệp mồ côi vẫn bị dọn khi đã có hơn 500 tệp đang gắn tin (một lô)', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const b = await t.user('Binh');
    const cid = await t.dm(a, b);
    const ago = (days) => new Date(Date.now() - days * DAY);
    const file = (name, createdAt) => ({ conversationId: cid, uploaderId: a.userId, blobKey: `chat/${cid}/${name}.png`, media: 'image', contentType: 'image/png', bytes: 1, createdAt });
    const attached = await t.db.insert(schema.chatAttachments).values(Array.from({ length: 501 }, (_, i) => file(`g${i}`, ago(2)))).returning({ id: schema.chatAttachments.id });
    await t.db.insert(schema.chatMessages).values(attached.map((f, i) => ({ conversationId: cid, seq: i + 1, senderId: a.userId, kind: 'image', attachmentId: f.id })));
    await t.db.insert(schema.chatAttachments).values(file('mo-coi', ago(1)));
    assert.equal((await runChatCleanup(t.db, t.blob, new Date())).unattached, 1);
  } finally {
    await t.close();
  }
});
