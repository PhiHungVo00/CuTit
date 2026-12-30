import test from 'node:test';
import assert from 'node:assert/strict';
import { and, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { CHAT_LIMITS } from '@vietlearning/contracts/api';
import { runChatCleanup } from '../dist/jobs/chatCleanup.js';
import { setup } from './chat-admin-helpers.mjs';

const expire = (t) => runChatCleanup(t.db, t.blob, new Date(Date.now() + 31 * 86_400_000));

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
    const r = await t.report(a, { conversationId: cid, messageId: bad.id, reportedUserId: b.userId, reason: 'minor_safety', note: 'an toàn trẻ em' });
    assert.equal(r.statusCode, 200, r.body);
    assert.deepEqual(Object.keys(r.json()), ['id']);
    const [row] = await t.rows(schema.chatReports);
    assert.equal(row.status, 'open');
    assert.equal(row.reason, 'minor_safety');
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

test('người ngoài cuộc trò chuyện, khách không báo cáo được; người bị báo cáo phải ở cùng cuộc; không tự báo cáo mình', async () => {
  const { t, a, b, cid } = await world();
  try {
    const m = await t.say(b, cid, 'x');
    const out = await t.user('Ngoai');
    const body = { conversationId: cid, messageId: m.id, reportedUserId: b.userId, reason: 'spam' };
    const r1 = await t.report(out, body);
    assert.ok([403, 404].includes(r1.statusCode), r1.body);
    const guest = await t.user('Khach', { isGuest: true });
    const r2 = await t.report(guest, body);
    assert.equal(r2.statusCode, 403);
    assert.equal(r2.json().error, 'forbidden');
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

test('báo cáo một NGƯỜI trong nhóm: snapshot chỉ gồm tin của người đó (+ của người báo cáo), KHÔNG chụp tin người thứ ba', async () => {
  const t = await setup();
  try {
    const an = await t.user('An');
    const binh = await t.user('Binh');
    const cuong = await t.user('Cuong');
    const gid = await t.group(an, [binh, cuong]);
    await t.say(binh, gid, 'tin của Bình');
    for (let i = 0; i < 15; i++) await t.say(cuong, gid, `tin ngoài cuộc ${i}`);
    await t.say(an, gid, 'An nói');
    const r = await t.report(an, { conversationId: gid, reportedUserId: binh.userId, reason: 'harassment' });
    assert.equal(r.statusCode, 200, r.body);
    const [row] = await t.rows(schema.chatReports);
    const bodies = row.snapshot.map((x) => x.body);
    assert.ok(bodies.includes('tin của Bình'));
    assert.ok(bodies.every((b) => !String(b).startsWith('tin ngoài cuộc')), 'không chụp tin của người thứ ba');
    assert.ok(row.snapshot.every((x) => [binh.userId, an.userId].includes(x.senderId)));
    // báo cáo theo tin: cũng không kéo tin người thứ ba vào ngữ cảnh
    const m = (await t.rows(schema.chatMessages, eq(schema.chatMessages.senderId, binh.userId)))[0];
    await t.report(an, { conversationId: gid, messageId: m.id, reportedUserId: binh.userId, reason: 'spam' });
    const row2 = (await t.rows(schema.chatReports)).find((x) => x.messageId === m.id);
    assert.ok(row2.snapshot.every((x) => [binh.userId, an.userId].includes(x.senderId)));
    assert.equal(row2.snapshot.find((x) => x.target).body, 'tin của Bình');
  } finally {
    await t.close();
  }
});

test('báo cáo 1-1: snapshot gồm tin hai bên (người báo cáo + người bị báo cáo)', async () => {
  const { t, a, b, cid } = await world();
  try {
    await t.say(a, cid, 'a1');
    await t.say(b, cid, 'b1');
    await t.say(a, cid, 'a2');
    assert.equal((await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'spam' })).statusCode, 200);
    assert.deepEqual((await t.rows(schema.chatReports))[0].snapshot.map((x) => x.body), ['a1', 'b1', 'a2']);
  } finally {
    await t.close();
  }
});

test('CHẶN RỒI BÁO CÁO: tin của người bị chặn gửi TRƯỚC lúc chặn vẫn báo cáo/chụp được; tin SAU lúc chặn thì không', async () => {
  const { t, a, b, cid } = await world();
  try {
    const before = await t.say(b, cid, 'xấu trước khi chặn');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal((await t.api(a, 'PUT', `/v1/chat/blocks/${b.userId}`)).statusCode, 200);
    await new Promise((r) => setTimeout(r, 20));
    // sau khi bị chặn b vẫn gửi được vào cuộc cũ? gửi thẳng vào DB để có tin sau mốc chặn
    const [after] = await t.db
      .insert(schema.chatMessages)
      .values({ conversationId: cid, seq: 99, senderId: b.userId, kind: 'text', body: 'sau khi chặn' })
      .returning();
    const r1 = await t.report(a, { conversationId: cid, messageId: before.id, reportedUserId: b.userId, reason: 'harassment' });
    assert.equal(r1.statusCode, 200, r1.body);
    const [row] = await t.rows(schema.chatReports);
    assert.ok(row.snapshot.some((x) => x.body === 'xấu trước khi chặn'));
    assert.ok(row.snapshot.every((x) => x.body !== 'sau khi chặn'));
    const r2 = await t.report(a, { conversationId: cid, messageId: after.id, reportedUserId: b.userId, reason: 'harassment' });
    assert.equal(r2.statusCode, 404);
    // báo cáo người (không messageId) sau khi chặn: vẫn có tin trước mốc chặn
    const r3 = await t.report(a, { conversationId: cid, reportedUserId: b.userId, reason: 'harassment' });
    assert.equal(r3.statusCode, 200, r3.body);
    const row3 = (await t.rows(schema.chatReports)).find((x) => x.id === r3.json().id);
    assert.ok(row3.snapshot.some((x) => x.body === 'xấu trước khi chặn'));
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

test('đóng báo cáo: nhóm đã giải tán (không còn ai) được dọn kể cả tệp ghim, sau hạn giữ 30 ngày', async () => {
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
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 1, 'đóng báo cáo: còn giữ 30 ngày');
    await expire(t);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 0, 'hết hạn giữ: nhóm đã giải tán được dọn');
    assert.equal(await t.blob.get(img.key), null, 'tệp đã bị xóa khỏi kho');
    const [after] = await t.rows(schema.chatReports);
    assert.equal(after.status, 'dismissed');
    assert.equal(after.conversationId, null);
    assert.deepEqual(after.snapshot, []);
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
    await expire(t);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, gid))).length, 0);
  } finally {
    await t.close();
  }
});

test('bỏ ghim tệp 30 ngày sau khi đóng báo cáo', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const a2 = await t.user('An2');
    const b = await t.user('Binh');
    const cid = await t.dm(a, b);
    const cid2 = await t.dm(a2, b);
    void cid2;
    const img = await t.sendImage(b, cid);
    const body = { conversationId: cid, messageId: img.id, reportedUserId: b.userId, reason: 'sexual' };
    const id1 = (await t.report(a, body)).json().id;
    const pinned = async () => (await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId)))[0].pinnedByReport;
    assert.equal(await pinned(), true);
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id1}/resolve`, { action: 'dismiss' })).statusCode, 200);
    assert.equal(await pinned(), true, 'vừa đóng: bằng chứng giữ thêm 30 ngày');
    await expire(t);
    assert.equal(await pinned(), false, 'hết hạn giữ: bỏ ghim');
  } finally {
    await t.close();
  }
});

test('báo cáo hồ sơ (ảnh/tên/handle): kiểm quyền thấy đối tượng, ẩn handle nếu không phải bạn và không báo handle, export đúng phía người gửi', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const b = await t.user('Binh');
    const stranger = await t.user('La');
    // Người lạ chưa có quan hệ: từ chối 404 (không lộ tồn tại)
    const denied = await t.report(a, { targetType: 'profile', reportedUserId: stranger.userId, targetField: 'photo', reason: 'sexual' });
    assert.equal(denied.statusCode, 404, denied.body);
    // Tự báo cáo mình: 400
    assert.equal((await t.report(a, { targetType: 'profile', reportedUserId: a.userId, targetField: 'display_name', reason: 'spam' })).statusCode, 400);

    // Có lời mời kết bạn đang chờ (chưa là bạn): báo cáo ảnh được phép, không chụp handle
    const [{ handle: bHandle }] = await t.rows(schema.socialProfiles, eq(schema.socialProfiles.userId, b.userId));
    const reqRes = await t.api(a, 'POST', '/v1/friends/requests', { handle: bHandle });
    assert.equal(reqRes.statusCode, 200, reqRes.body);
    const photoRep = await t.report(a, { targetType: 'profile', reportedUserId: b.userId, targetField: 'photo', reason: 'sexual', note: 'ảnh nhạy cảm' });
    assert.equal(photoRep.statusCode, 200, photoRep.body);
    const handleRep = await t.report(a, { targetType: 'profile', reportedUserId: b.userId, targetField: 'handle', reason: 'harassment' });
    assert.equal(handleRep.statusCode, 200, handleRep.body);

    // Quản trị xem hàng chờ lọc theo targetType='profile' và xem chi tiết (ghi audit)
    const q = await t.adminGet('/admin/v1/queue?type=chat_report&targetType=profile');
    assert.equal(q.statusCode, 200, q.body);
    assert.equal(q.json().items.length, 2);
    const photoDetail = await t.adminGet(`/admin/v1/chat/reports/${photoRep.json().id}`);
    assert.equal(photoDetail.statusCode, 200, photoDetail.body);
    assert.equal(photoDetail.json().targetType, 'profile');
    assert.equal(photoDetail.json().targetField, 'photo');
    assert.equal(photoDetail.json().targetInfo.kind, 'profile');
    assert.equal(photoDetail.json().targetInfo.handle, null, 'chưa là bạn và báo cáo ảnh thì không kèm handle');
    const handleDetail = await t.adminGet(`/admin/v1/chat/reports/${handleRep.json().id}`);
    assert.equal(handleDetail.json().targetInfo.handle, bHandle);

    // Export của A có báo cáo mình gửi (kèm targetType/targetField); export của B không thấy báo cáo về mình
    const expA = await t.app.inject({ method: 'GET', url: '/v1/me/export', headers: a.headers });
    assert.equal(expA.statusCode, 200, expA.body);
    assert.equal(expA.json().data.chat_reports.length, 2);
    assert.ok(expA.json().data.chat_reports.some((r) => r.targetType === 'profile' && r.targetField === 'photo'));
    const expB = await t.app.inject({ method: 'GET', url: '/v1/me/export', headers: b.headers });
    assert.equal(expB.json().data.chat_reports.length, 0);

    // Đóng báo cáo + quá 30 ngày => xóa targetInfo
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${photoRep.json().id}/resolve`, { action: 'warn' })).statusCode, 200);
    await expire(t);
    const [after] = await t.rows(schema.chatReports, eq(schema.chatReports.id, photoRep.json().id));
    assert.equal(after.targetInfo, null);
    assert.equal(after.note, null);
  } finally {
    await t.close();
  }
});

test('báo cáo nhóm chat và cuộc gọi: kiểm quyền thành viên, chỉ dismiss khi không gắn user cụ thể', async () => {
  const t = await setup();
  try {
    const owner = await t.user('Chu');
    const member = await t.user('Thanh');
    const member2 = await t.user('Thanh2');
    const out = await t.user('Ngoai');
    const dm = await t.dm(owner, member);
    const gid = await t.group(owner, [member2]);

    // Không báo cáo DM như group
    assert.equal((await t.report(owner, { targetType: 'group', conversationId: dm, reason: 'spam' })).statusCode, 403);
    // Người ngoài nhóm không báo cáo được
    assert.equal((await t.report(out, { targetType: 'group', conversationId: gid, reason: 'spam' })).statusCode, 403);
    // Thành viên báo cáo nhóm không kèm reportedUserId
    const gRep = await t.report(member2, { targetType: 'group', conversationId: gid, reason: 'harassment', note: 'tên nhóm xấu' });
    assert.equal(gRep.statusCode, 200, gRep.body);
    const gDetail = await t.adminGet(`/admin/v1/chat/reports/${gRep.json().id}`);
    assert.equal(gDetail.statusCode, 200, gDetail.body);
    assert.equal(gDetail.json().targetType, 'group');
    assert.equal(gDetail.json().targetInfo.kind, 'group');
    assert.equal(gDetail.json().targetInfo.memberCount, 2);
    // Không có reportedUserId => warn/restrict bị 409, dismiss được
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${gRep.json().id}/resolve`, { action: 'warn' })).statusCode, 409);
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${gRep.json().id}/resolve`, { action: 'restrict' })).statusCode, 409);
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${gRep.json().id}/resolve`, { action: 'dismiss' })).statusCode, 200);

    // Tạo cuộc gọi và người tham gia
    const [callRow] = await t.db.insert(schema.calls).values({ conversationId: dm, initiatorId: owner.userId, kind: 'voice', mode: 'mesh' }).returning();
    await t.db.insert(schema.callParticipants).values([{ callId: callRow.id, userId: owner.userId }, { callId: callRow.id, userId: member.userId }]);
    // Người không tham gia cuộc gọi bị từ chối
    assert.equal((await t.report(out, { targetType: 'call', callId: callRow.id, reason: 'spam' })).statusCode, 403);
    const cRep = await t.report(member, { targetType: 'call', callId: callRow.id, reportedUserId: owner.userId, reason: 'harassment' });
    assert.equal(cRep.statusCode, 200, cRep.body);
    const cDetail = await t.adminGet(`/admin/v1/chat/reports/${cRep.json().id}`);
    assert.equal(cDetail.statusCode, 200, cDetail.body);
    assert.equal(cDetail.json().targetType, 'call');
    assert.equal(cDetail.json().targetInfo.kind, 'call');
    assert.equal(cDetail.json().targetInfo.callKind, 'voice');
    assert.equal(cDetail.json().targetInfo.participantCount, 2);
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${cRep.json().id}/resolve`, { action: 'warn' })).statusCode, 200);
  } finally {
    await t.close();
  }
});
