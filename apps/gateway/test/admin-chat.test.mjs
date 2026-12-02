import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { clearChatEligibilityCache } from '../dist/services/social/eligibility.js';
import { runChatRestrictCli } from '../dist/scripts/admin-chat-restrict.js';
import { WsCloseCode } from '@vietlearning/contracts/api';
import { setup } from './chat-admin-helpers.mjs';

/**
 * Dự án 4 Task 17 — hàng chờ quản trị cho báo cáo chat, xử lý (bỏ qua/cảnh báo/khóa), khóa chat, nhật ký cùng transaction, CLI.
 * Chủ app CHỈ thấy snapshot (≤ 30 tin), không có route duyệt cuộc trò chuyện bất kỳ.
 */
async function world() {
  const t = await setup();
  const a = await t.user('An');
  const b = await t.user('Binh');
  const cid = await t.dm(a, b);
  await t.say(a, cid, 'chào bạn');
  const bad = await t.say(b, cid, 'lời lẽ xấu');
  const img = await t.sendImage(b, cid);
  const r = await t.report(a, { conversationId: cid, messageId: bad.id, reportedUserId: b.userId, reason: 'harassment', note: 'quấy rối' });
  assert.equal(r.statusCode, 200, r.body);
  return { t, a, b, cid, img, id: r.json().id };
}
const auditRows = (t, action) => t.db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, action));

test('hàng chờ type=chat_report: có báo cáo, không lộ nội dung/email; chi tiết có snapshot + URL ký 5 phút cho tệp', async () => {
  const { t, a, b, id, img } = await world();
  try {
    const q = await t.adminGet('/admin/v1/queue?type=chat_report');
    assert.equal(q.statusCode, 200, q.body);
    const body = q.json();
    assert.equal(body.items.length, 1);
    assert.equal(body.items[0].id, id);
    assert.equal(body.items[0].type, 'chat_report');
    assert.equal(body.items[0].reason, 'harassment');
    assert.equal(body.pendingCount, 1);
    assert.ok(!q.body.includes('lời lẽ xấu'), 'hàng chờ không chứa nội dung tin');
    const d = await t.adminGet(`/admin/v1/chat/reports/${id}`);
    assert.equal(d.statusCode, 200, d.body);
    const detail = d.json();
    assert.equal(detail.snapshot.length, 3);
    assert.ok(detail.snapshot.some((s) => s.body === 'lời lẽ xấu' && s.target));
    assert.equal(detail.reportedUserIdShort, b.userId.slice(0, 8));
    assert.ok(!d.body.includes('@'), 'không có email');
    assert.ok(!d.body.includes(a.userId) && !d.body.includes(b.userId), 'chỉ mã rút gọn');
    const att = detail.snapshot.find((s) => s.attachment).attachment;
    assert.equal(att.id, img.attachmentId);
    const u = await t.adminGet(`/admin/v1/chat/reports/${id}/files/${att.id}/url`);
    assert.equal(u.statusCode, 200, u.body);
    const exp = new Date(u.json().expiresAt).getTime() - t.ctx.state.now;
    assert.ok(exp > 4 * 60_000 && exp <= 5 * 60_000 + 1000);
    // URL ký tải được tệp bằng chứng
    const file = await t.app.inject({ method: 'GET', url: u.json().url });
    assert.equal(file.statusCode, 200);
    assert.equal(file.headers['content-type'], 'image/png');
    // xem bằng chứng cũng ghi nhật ký
    assert.equal((await auditRows(t, 'chat.report_view')).length >= 1, true);
    assert.equal((await auditRows(t, 'chat.report_view')).some((r) => r.meta.fileId === att.id), true);
    // tệp không thuộc báo cáo này → 404
    const other = await t.adminGet(`/admin/v1/chat/reports/${id}/files/${randomUUID()}/url`);
    assert.equal(other.statusCode, 404);
  } finally {
    await t.close();
  }
});

test('không có route duyệt cuộc trò chuyện bất kỳ; token app không dùng được ở /admin/v1/chat/*', async () => {
  const { t, a, cid, id } = await world();
  try {
    for (const url of [`/admin/v1/chat/conversations/${cid}`, `/admin/v1/chat/conversations/${cid}/messages`, '/admin/v1/chat/conversations', `/admin/v1/chat/users/${a.userId}/messages`]) {
      assert.equal((await t.adminGet(url)).statusCode, 404, url);
    }
    const noAuth = await t.app.inject({ method: 'GET', url: `/admin/v1/chat/reports/${id}` });
    assert.equal(noAuth.statusCode, 401);
    const appTok = await t.app.inject({ method: 'GET', url: `/admin/v1/chat/reports/${id}`, headers: a.headers });
    assert.equal(appTok.statusCode, 401);
    assert.equal((await t.app.inject({ method: 'POST', url: `/admin/v1/chat/reports/${id}/resolve`, payload: { action: 'dismiss' }, headers: a.headers })).statusCode, 401);
    assert.equal((await t.app.inject({ method: 'GET', url: '/admin/v1/queue?type=chat_report', headers: a.headers })).statusCode, 401);
    assert.equal((await t.rows(schema.chatReports))[0].status, 'open');
  } finally {
    await t.close();
  }
});

test('resolve restrict: có chat_restrictions, WS đóng 4403 NGAY, gửi tin/gọi bị chat_restricted, học bình thường; nhật ký cùng transaction', async () => {
  const { t, a, b, cid, id } = await world();
  try {
    const until = new Date(t.ctx.state.now + 7 * 86_400_000).toISOString();
    const r = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'restrict', note: 'quấy rối', until });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'actioned');
    assert.equal(r.json().action, 'restrict');
    const [res] = await t.rows(schema.chatRestrictions);
    assert.equal(res.userId, b.userId);
    assert.equal(res.reportId, id);
    assert.equal(res.liftedAt, null);
    assert.equal(res.createdBy, t.staff.userId);
    assert.deepEqual(t.closed, [{ userId: b.userId, code: WsCloseCode.forbidden }]);
    // hiệu lực NGAY dù cổng điều kiện có cache 60 giây
    const send = await t.api(b, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'text', body: 'còn nhắn được?' });
    assert.equal(send.statusCode, 403);
    assert.equal(send.json().error, 'chat_restricted');
    const list = await t.api(b, 'GET', '/v1/chat/conversations');
    assert.equal(list.json().error, 'chat_restricted');
    // học vẫn bình thường: route không phải chat (quota) vẫn dùng được
    const quota = await t.api(b, 'GET', '/v1/quota');
    assert.equal(quota.statusCode, 200, quota.body);
    // nhật ký cùng transaction
    const log = await auditRows(t, 'chat.report_resolve');
    assert.equal(log.length, 1);
    assert.equal(log[0].targetId, id);
    assert.equal(log[0].meta.action, 'restrict');
    assert.ok(!JSON.stringify(log[0].meta).includes('quấy rối'), 'không đưa ghi chú tự do vào nhật ký');
    assert.equal((await auditRows(t, 'chat.restrict')).length, 1);
    // đã xử lý rồi thì xử lý lại → 409, không thêm khóa/nhật ký
    const again = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'dismiss' });
    assert.equal(again.statusCode, 409);
    assert.equal((await t.rows(schema.chatRestrictions)).length, 1);
    assert.equal((await auditRows(t, 'chat.report_resolve')).length, 1);
    // hết hạn → tự gỡ
    // (cổng điều kiện dùng đồng hồ thật nên đẩy `until` về quá khứ thay vì chỉnh đồng hồ giả)
    await t.db.update(schema.chatRestrictions).set({ until: new Date(Date.now() - 1000) });
    clearChatEligibilityCache();
    const ok = await t.api(b, 'GET', '/v1/chat/conversations');
    assert.equal(ok.statusCode, 200, ok.body);
    void a;
  } finally {
    await t.close();
  }
});

test('lift gỡ khóa ngay; restrict vĩnh viễn (không until) hợp lệ; until ở quá khứ bị từ chối', async () => {
  const { t, b, cid, id } = await world();
  try {
    const past = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'restrict', until: new Date(t.ctx.state.now - 1000).toISOString() });
    assert.equal(past.statusCode, 400);
    assert.equal((await t.rows(schema.chatRestrictions)).length, 0);
    assert.equal((await t.rows(schema.chatReports))[0].status, 'open');
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'restrict' })).statusCode, 200);
    assert.equal((await t.api(b, 'GET', '/v1/chat/conversations')).statusCode, 403);
    const lift = await t.adminPost(`/admin/v1/chat/users/${b.userId}/lift`);
    assert.equal(lift.statusCode, 200, lift.body);
    assert.equal(lift.json().lifted, 1);
    assert.equal((await t.api(b, 'GET', '/v1/chat/conversations')).statusCode, 200);
    assert.equal((await auditRows(t, 'chat.lift')).length, 1);
    // gỡ lần nữa: không có gì để gỡ, không ghi nhật ký thừa
    assert.equal((await t.adminPost(`/admin/v1/chat/users/${b.userId}/lift`)).json().lifted, 0);
    assert.equal((await auditRows(t, 'chat.lift')).length, 1);
    void cid;
  } finally {
    await t.close();
  }
});

test('resolve warn: người bị báo cáo thấy cảnh báo của chính mình (không biết ai báo, không lộ cuộc trò chuyện); dismiss không gửi gì', async () => {
  const { t, b, a, id } = await world();
  try {
    const r = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'warn' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().status, 'actioned');
    const w = await t.api(b, 'GET', '/v1/chat/warnings');
    assert.equal(w.statusCode, 200, w.body);
    assert.equal(w.json().warnings.length, 1);
    assert.equal(w.json().warnings[0].reason, 'harassment');
    assert.deepEqual(Object.keys(w.json().warnings[0]).sort(), ['at', 'id', 'reason']);
    // người báo cáo không nhận cảnh báo; warn KHÔNG khóa chat
    assert.deepEqual((await t.api(a, 'GET', '/v1/chat/warnings')).json().warnings, []);
    assert.equal((await t.rows(schema.chatRestrictions)).length, 0);
    assert.deepEqual(t.closed, []);
    // dismiss: bỏ qua
    const x = await t.user('Xa');
    const cid2 = await t.dm(a, x);
    await t.say(x, cid2, 'm');
    const r2 = await t.report(a, { conversationId: cid2, reportedUserId: x.userId, reason: 'spam' });
    assert.equal((await t.adminPost(`/admin/v1/chat/reports/${r2.json().id}/resolve`, { action: 'dismiss' })).json().status, 'dismissed');
    assert.deepEqual((await t.api(x, 'GET', '/v1/chat/warnings')).json().warnings, []);
  } finally {
    await t.close();
  }
});

test('thao tác lỗi → KHÔNG có dòng nhật ký (cùng transaction); báo cáo không tồn tại → 404', async () => {
  const { t, id } = await world();
  try {
    const before = (await t.db.select().from(schema.adminAuditLog)).length;
    const nf = await t.adminPost(`/admin/v1/chat/reports/${randomUUID()}/resolve`, { action: 'dismiss' });
    assert.equal(nf.statusCode, 404);
    const bad = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'ban' });
    assert.equal(bad.statusCode, 400);
    const withUntil = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'dismiss', until: new Date().toISOString() });
    assert.equal(withUntil.statusCode, 400);
    assert.equal((await t.db.select().from(schema.adminAuditLog)).length, before);
    // người bị báo cáo đã bị xóa mất (reported_user_id NULL): không khóa được → 409, KHÔNG đóng báo cáo, KHÔNG nhật ký
    await t.db.update(schema.chatReports).set({ reportedUserId: null }).where(eq(schema.chatReports.id, id));
    const r = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'restrict' });
    assert.equal(r.statusCode, 409);
    assert.equal((await t.rows(schema.chatReports))[0].status, 'open');
    assert.equal((await t.db.select().from(schema.adminAuditLog)).length, before);
  } finally {
    await t.close();
  }
});

test('mở chi tiết lần đầu chuyển open → reviewing; chi tiết ghi nhật ký chat.report_view', async () => {
  const { t, id } = await world();
  try {
    const d = await t.adminGet(`/admin/v1/chat/reports/${id}`);
    assert.equal(d.statusCode, 200);
    assert.equal(d.json().status, 'reviewing');
    assert.equal((await auditRows(t, 'chat.report_view')).length, 1);
    const q = await t.adminGet('/admin/v1/queue?type=chat_report&status=reviewing');
    assert.equal(q.json().items.length, 1);
    assert.equal((await t.adminGet('/admin/v1/queue?type=chat_report&status=received')).statusCode, 400);
    assert.equal((await t.adminGet('/admin/v1/queue?type=feedback&status=reviewing')).statusCode, 400);
  } finally {
    await t.close();
  }
});

test('CLI admin:chat-restrict ghi tác nhân cli, khóa/gỡ đúng người, từ chối đầu vào sai', async () => {
  const { t, b } = await world();
  try {
    const ctx = { db: t.db, now: t.ctx.clock };
    assert.equal((await runChatRestrictCli(['restrict', '--user-id', b.userId, '--reason', 'spam hàng loạt', '--days', '3'], ctx)).code, 0);
    const [res] = await t.rows(schema.chatRestrictions);
    assert.equal(res.userId, b.userId);
    assert.equal(res.createdBy, null);
    assert.ok(res.until && res.until.getTime() > t.ctx.state.now);
    const log = await auditRows(t, 'chat.restrict');
    assert.equal(log.length, 1);
    assert.equal(log[0].actorKind, 'cli');
    assert.equal(log[0].actorUserId, null);
    clearChatEligibilityCache();
    assert.equal((await t.api(b, 'GET', '/v1/chat/conversations')).statusCode, 403);
    assert.equal((await runChatRestrictCli(['lift', '--user-id', b.userId], ctx)).code, 0);
    assert.equal((await auditRows(t, 'chat.lift'))[0].actorKind, 'cli');
    // sai đầu vào
    assert.equal((await runChatRestrictCli(['restrict', '--user-id', 'khong-phai-uuid', '--reason', 'x'], ctx)).code, 2);
    assert.equal((await runChatRestrictCli(['restrict', '--user-id', b.userId], ctx)).code, 2);
    assert.equal((await runChatRestrictCli(['restrict', '--user-id', randomUUID(), '--reason', 'x'], ctx)).code, 1);
    assert.equal((await t.rows(schema.chatRestrictions)).length, 1);
  } finally {
    await t.close();
  }
});

test('khóa chat kết thúc cuộc gọi đang diễn ra của người bị khóa (rời cuộc ngay, không đợi bộ quét)', async () => {
  const { t, a, b, cid, id } = await world();
  try {
    const start = await t.api(a, 'POST', '/v1/calls', { conversationId: cid, kind: 'voice' });
    assert.equal(start.statusCode, 200, start.body);
    const callId = start.json().callId;
    assert.equal((await t.api(b, 'POST', `/v1/calls/${callId}/join`)).statusCode, 200);
    const r = await t.adminPost(`/admin/v1/chat/reports/${id}/resolve`, { action: 'restrict' });
    assert.equal(r.statusCode, 200, r.body);
    const [part] = await t.rows(schema.callParticipants, eq(schema.callParticipants.userId, b.userId));
    assert.ok(part.leftAt, 'người bị khóa phải rời cuộc gọi');
    const [call] = await t.rows(schema.calls, eq(schema.calls.id, callId));
    assert.ok(call.endedAt, 'cuộc 1-1 chỉ còn một người thì kết thúc');
  } finally {
    await t.close();
  }
});
