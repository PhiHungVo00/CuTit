import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { CHAT_LIMITS } from '@vietlearning/contracts/api';
import { setup } from './chat-admin-helpers.mjs';

/** Dự án 4 Task 17 — POST /v1/chat/reports: snapshot, ghim bằng chứng, ai được báo cáo, hạn mức, khóa dòng conversations, dọn nhóm đã giải tán. */
async function world() {
  const t = await setup();
  const a = await t.user('An');
  const b = await t.user('Binh');
  const cid = await t.dm(a, b);
  return { t, a, b, cid };
}

test('báo cáo tin: có chat_reports với snapshot đủ nội dung + tệp ghim; người bị báo cáo không thấy ai báo', async () => {
  const { t, a, b, cid } = await world();
  try {
    await t.say(a, cid, 'xin chào');
    const bad = await t.say(b, cid, 'nội dung xấu');
    const img = await t.sendImage(b, cid);
    const r = await t.report(a, { conversationId: cid, messageId: bad.id, reportedUserId: b.userId, reason: 'harassment', note: 'làm phiền' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(Object.keys(r.json()), ['id']);
    const [row] = await t.rows(schema.chatReports);
    assert.equal(row.status, 'open');
    assert.equal(row.reporterId, a.userId);
    assert.equal(row.reportedUserId, b.userId);
    assert.equal(row.snapshot.length, 3);
    assert.equal(row.snapshot.find((s) => s.body === 'nội dung xấu').target, true);
    assert.equal(row.snapshot.find((s) => s.attachment).attachment.id, img.attachmentId);
    const [att] = await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId));
    assert.equal(att.pinnedByReport, true);
    // người bị báo cáo: không có đường nào thấy báo cáo (chỉ GET /v1/chat/warnings, và chỉ khi bị 'warn')
    const w = await t.api(b, 'GET', '/v1/chat/warnings');
    assert.equal(w.statusCode, 200, w.body);
    assert.deepEqual(w.json().warnings, []);
  } finally {
    await t.close();
  }
});

test('thu hồi tin SAU khi bị báo cáo: snapshot còn nguyên, tệp ghim không bị dọn', async () => {
  const { t, a, b, cid } = await world();
  try {
    const m = await t.say(b, cid, 'sẽ thu hồi');
    const img = await t.sendImage(b, cid);
    const r = await t.report(a, { conversationId: cid, messageId: m.id, reportedUserId: b.userId, reason: 'spam' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await t.api(b, 'POST', `/v1/chat/messages/${m.id}/recall`)).statusCode, 204);
    assert.equal((await t.api(b, 'POST', `/v1/chat/messages/${img.id}/recall`)).statusCode, 204);
    const [row] = await t.rows(schema.chatReports);
    assert.ok(row.snapshot.some((s) => s.body === 'sẽ thu hồi'));
    const { purgeUnattachedAttachments } = await import('../dist/services/chat/attachments.js');
    await purgeUnattachedAttachments(t.db, t.blob, new Date(Date.now() + 10 * 3600_000));
    const [att] = await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId));
    assert.equal(att.purgedAt, null);
    assert.equal(att.pinnedByReport, true);
  } finally {
    await t.close();
  }
});

test('người ngoài cuộc trò chuyện, người dưới 18 không báo cáo được; người bị báo cáo phải ở cùng cuộc; không tự báo cáo mình', async () => {
  const { t, a, b, cid } = await world();
  try {
    const m = await t.say(b, cid, 'x');
    const out = await t.user('Ngoai');
    const body = { conversationId: cid, messageId: m.id, reportedUserId: b.userId, reason: 'spam' };
    const r1 = await t.report(out, body);
    assert.ok([403, 404].includes(r1.statusCode), r1.body);
    const minor = await t.user('Be', { isAdult: false });
    const r2 = await t.report(minor, body);
    assert.equal(r2.statusCode, 403);
    assert.equal(r2.json().error, 'adult_required');
    const stranger = await t.user('La');
    assert.equal((await t.report(a, { ...body, reportedUserId: stranger.userId })).statusCode, 404);
    assert.equal((await t.report(a, { ...body, reportedUserId: a.userId })).statusCode, 400);
    assert.equal((await t.rows(schema.chatReports)).length, 0);
  } finally {
    await t.close();
  }
});

test('chỉ chụp/báo cáo được phần mình có quyền xem (sau mốc xóa riêng); tin ngoài tầm nhìn → message_not_found', async () => {
  const { t, a, b, cid } = await world();
  try {
    await t.say(b, cid, 'tin cũ 1');
    await t.say(b, cid, 'tin cũ 2');
    await t.say(b, cid, 'tin mới');
    await t.db
      .update(schema.conversationMembers)
      .set({ hiddenBeforeSeq: 2 })
      .where(and(eq(schema.conversationMembers.conversationId, cid), eq(schema.conversationMembers.userId, a.userId)));
    const r = await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'spam' });
    assert.equal(r.statusCode, 200, r.body);
    const [row] = await t.rows(schema.chatReports);
    assert.deepEqual(row.snapshot.map((s) => s.body), ['tin mới']);
    const hidden = (await t.rows(schema.chatMessages, and(eq(schema.chatMessages.conversationId, cid), eq(schema.chatMessages.seq, 1))))[0];
    const r2 = await t.report(a, { conversationId: cid, messageId: hidden.id, reportedUserId: b.userId, reason: 'spam' });
    assert.equal(r2.statusCode, 404);
    assert.equal(r2.json().error, 'message_not_found');
  } finally {
    await t.close();
  }
});

test('người đã bị chặn / bị chặn hai chiều: báo cáo không lộ nội dung họ không có quyền xem (tin của người mình đã chặn bị ẩn)', async () => {
  const { t, a, b, cid } = await world();
  try {
    const m = await t.say(b, cid, 'tin của người bị tôi chặn');
    assert.equal((await t.api(a, 'PUT', `/v1/chat/blocks/${b.userId}`)).statusCode, 200);
    // a đã chặn b: tin của b không còn thấy với a => không chọn làm bằng chứng được
    const r = await t.report(a, { conversationId: cid, messageId: m.id, reportedUserId: b.userId, reason: 'harassment' });
    assert.equal(r.statusCode, 404);
    assert.equal(r.json().error, 'message_not_found');
    // báo cáo cấp người (không messageId) vẫn được, nhưng snapshot KHÔNG chứa chữ của người đã chặn
    const r2 = await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'harassment' });
    assert.equal(r2.statusCode, 200, r2.body);
    const [row] = await t.rows(schema.chatReports);
    assert.ok(row.snapshot.every((s) => s.body !== 'tin của người bị tôi chặn'));
  } finally {
    await t.close();
  }
});

test('11 báo cáo trong ngày → báo cáo thứ 11 bị từ chối report_limit (429), không ghi gì', async () => {
  const { t, a, b, cid } = await world();
  try {
    await t.say(b, cid, 'x');
    for (let i = 0; i < CHAT_LIMITS.reportsPerDay; i++) {
      const r = await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'spam' });
      assert.equal(r.statusCode, 200, `lần ${i + 1}: ${r.body}`);
    }
    const r = await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'spam' });
    assert.equal(r.statusCode, 429);
    assert.equal(r.json().error, 'report_limit');
    assert.equal((await t.rows(schema.chatReports)).length, CHAT_LIMITS.reportsPerDay);
  } finally {
    await t.close();
  }
});

// PGlite chỉ có MỘT kết nối: giao dịch giữ khóa sẽ chặn cả truy vấn của báo cáo => chỉ chạy được trên Postgres thật.
test('ghim bằng chứng KHÓA hàng conversations: giải tán nhóm chạy cùng lúc không xóa mất tệp vừa ghim', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const t = await setup();
  try {
    const owner = await t.user('Chu');
    const bad = await t.user('Xau');
    const rep = await t.user('Bao');
    const gid = await t.group(owner, [bad, rep]);
    const img = await t.sendImage(bad, gid);
    let release;
    const held = new Promise((r) => (release = r));
    let locked;
    const lockedP = new Promise((r) => (locked = r));
    const holder = t.db.transaction(async (tx) => {
      await tx.select().from(schema.conversations).where(eq(schema.conversations.id, gid)).for('update');
      locked();
      await held;
    });
    await lockedP;
    let done = false;
    const rp = t.report(rep, { conversationId: gid, messageId: img.id, reportedUserId: bad.userId, reason: 'sexual' }).then((r) => {
      done = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 400));
    assert.equal(done, false, 'báo cáo phải CHỜ khóa hàng conversations');
    release();
    await holder;
    const r = await rp;
    assert.equal(r.statusCode, 200, r.body);
    const [att] = await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId));
    assert.equal(att.pinnedByReport, true);
  } finally {
    await t.close();
  }
});

test('đóng báo cáo: nhóm đã giải tán (không còn ai) được dọn kể cả tệp ghim; snapshot chữ còn', async () => {
  const t = await setup();
  try {
    const owner = await t.user('Chu');
    const bad = await t.user('Xau');
    const rep = await t.user('Bao');
    const gid = await t.group(owner, [bad, rep]);
    const img = await t.sendImage(bad, gid);
    const r = await t.report(rep, { conversationId: gid, messageId: img.id, reportedUserId: bad.userId, reason: 'sexual' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal((await t.api(owner, 'DELETE', `/v1/chat/groups/${gid}`)).statusCode, 204);
    // còn tệp ghim => hàng nhóm được giữ (bằng chứng), mọi người đã rời
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 1);
    const res = await t.adminPost(`/admin/v1/chat/reports/${r.json().id}/resolve`, { action: 'dismiss' });
    assert.equal(res.statusCode, 200, res.body);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 0, 'nhóm đã giải tán phải được dọn khi đóng báo cáo');
    assert.ok((await t.rows(schema.blobDeletions)).some((d) => d.blobKey === img.key), 'tệp phải được xếp hàng xóa khỏi kho');
    const [after] = await t.rows(schema.chatReports);
    assert.equal(after.status, 'dismissed');
    assert.equal(after.conversationId, null);
    assert.ok(after.snapshot.length > 0);
  } finally {
    await t.close();
  }
});

test('đóng báo cáo khi nhóm CÒN thành viên không xóa gì; còn báo cáo khác đang mở thì giữ nhóm đã giải tán', async () => {
  const t = await setup();
  try {
    const owner = await t.user('Chu');
    const bad = await t.user('Xau');
    const rep = await t.user('Bao');
    const rep2 = await t.user('Bao2');
    const gid = await t.group(owner, [bad, rep, rep2]);
    const img = await t.sendImage(bad, gid);
    const body = { conversationId: gid, messageId: img.id, reportedUserId: bad.userId, reason: 'sexual' };
    const id1 = (await t.report(rep, body)).json().id;
    const id2 = (await t.report(rep2, body)).json().id;
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id1}/resolve`, { action: 'dismiss' })).statusCode, 200);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 1);
    assert.equal((await t.api(owner, 'DELETE', `/v1/chat/groups/${gid}`)).statusCode, 204);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 1, 'còn báo cáo mở => giữ');
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id2}/resolve`, { action: 'dismiss' })).statusCode, 200);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 0);
  } finally {
    await t.close();
  }
});
