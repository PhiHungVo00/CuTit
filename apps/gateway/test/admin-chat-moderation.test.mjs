import assert from 'node:assert/strict';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { expireReportEvidence } from '../dist/services/chat/reports.js';
import { InMemoryBus } from '../dist/services/realtime/RealtimeBus.js';
import { bearer, createAdmin, enrollFully } from './admin-helpers.mjs';
import { setup } from './chat-admin-helpers.mjs';

const admin = (t, method, url, payload, headers = t.h) => t.app.inject({ method, url, headers, payload });
const auditRows = (t, action) => t.rows(schema.adminAuditLog, eq(schema.adminAuditLog.action, action));
const groups = '/admin/v1/chat/groups';
const reports = '/admin/v1/chat/reports';

async function supportHeaders(t) {
  const support = await createAdmin(t.ctx, 'nguoi.ho.tro', 'support');
  return bearer((await enrollFully(t.ctx, support.username)).accessToken);
}

test('nhóm chat: owner xem tên và số người, đổi tên và xóa, support không truy cập', async (tc) => {
  const bus = new InMemoryBus();
  const t = await setup({}, { bus });
  tc.after(() => t.close());
  const a = await t.user('Anh');
  const b = await t.user('Binh');
  const c = await t.user('Chi');
  const id = await t.group(a, [b], 'Nhóm ban đầu');
  const another = await t.group(a, [c], 'Nhóm thứ hai');
  const dm = await t.dm(b, c);
  await t.say(a, id, 'Nội dung riêng');
  const support = await supportHeaders(t);
  assert.equal((await admin(t, 'GET', groups, undefined, support)).statusCode, 403);
  assert.equal((await admin(t, 'PATCH', `${groups}/${id}`, { title: 'Không có quyền' }, support)).statusCode, 403);
  assert.equal((await admin(t, 'DELETE', `${groups}/${id}`, undefined, support)).statusCode, 403);
  assert.equal((await t.adminGet(`${groups}?cursor=hack`)).statusCode, 400);
  const first = (await t.adminGet(`${groups}?limit=1`)).json();
  const second = (await t.adminGet(`${groups}?limit=1&cursor=${first.nextCursor}`)).json();
  assert.deepEqual([...first.items, ...second.items].sort((x, y) => x.title.localeCompare(y.title)), [
    { id, title: 'Nhóm ban đầu', memberCount: 2 },
    { id: another, title: 'Nhóm thứ hai', memberCount: 2 }
  ]);
  assert.equal(second.nextCursor, null);
  assert.equal((await admin(t, 'PATCH', `${groups}/${dm}`, { title: 'Không được đổi tin riêng' })).statusCode, 404);
  assert.equal((await admin(t, 'PATCH', `${groups}/${id}`, { title: ' Tên mới ' })).statusCode, 204);
  assert.equal((await t.api(b, 'GET', `/v1/chat/conversations/${id}`)).json().title, 'Tên mới');
  assert.ok(bus.published.some(({ userIds, frame }) => userIds.includes(b.userId) && frame.t === 'conv' && frame.change === 'title' && frame.cid === id));
  assert.equal((await admin(t, 'DELETE', `${groups}/${id}`)).statusCode, 204);
  assert.equal((await admin(t, 'DELETE', `${groups}/${id}`)).statusCode, 404);
  assert.equal((await t.api(b, 'GET', `/v1/chat/conversations/${id}`)).statusCode, 403);
  assert.ok(bus.published.some(({ userIds, frame }) => userIds.includes(b.userId) && frame.t === 'member' && frame.change === 'removed' && frame.cid === id));
  assert.deepEqual((await t.adminGet(groups)).json().items, [{ id: another, title: 'Nhóm thứ hai', memberCount: 2 }]);
  for (const action of ['chat.group_rename', 'chat.group_delete']) {
    const logs = await auditRows(t, action);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].targetId, id);
    assert.deepEqual(logs[0].meta, {});
  }
  const viewLogs = await auditRows(t, 'chat.group_view');
  assert.equal(viewLogs.length, 3);
  for (const log of viewLogs) {
    assert.equal(log.targetType, 'chat_group');
    assert.equal(log.targetId, null);
    assert.equal(typeof log.meta.count, 'number');
  }
  for (const title of ['Nhóm ban đầu', 'Nhóm thứ hai', 'Tên mới']) {
    assert.equal(JSON.stringify(viewLogs).includes(title), false);
  }
});

test('xóa đúng tin trong báo cáo, chặn hoàn tác và URL cũ, giữ ảnh chụp cùng bằng chứng', async (tc) => {
  const bus = new InMemoryBus();
  const t = await setup({ CHAT_BLOB_URL_SECRET: 'test-chat-url-secret-0123456789-abcdef' }, { bus });
  tc.after(() => t.close());
  const a = await t.user('An');
  const b = await t.user('Binh');
  const id = await t.dm(a, b);
  const sibling = await t.say(b, id, 'Tin xung quanh, không phải đích');
  const image = await t.sendImage(b, id);
  const oldUrl = (await t.api(b, 'GET', `/v1/chat/attachments/${image.attachmentId}/url`)).json().url;
  const { id: reportId } = (await t.report(a, { conversationId: id, messageId: image.id, reportedUserId: b.userId, reason: 'harassment' })).json();
  const report = `${reports}/${reportId}`;
  const support = await supportHeaders(t);
  assert.equal((await admin(t, 'DELETE', `${report}/message`, undefined, support)).statusCode, 403);
  assert.equal((await t.adminGet(report)).json().canDeleteMessage, true);
  assert.equal((await t.api(b, 'POST', `/v1/chat/messages/${image.id}/recall`)).statusCode, 204);
  assert.deepEqual((await admin(t, 'DELETE', `${report}/message`)).json(), { deleted: true });
  assert.deepEqual((await admin(t, 'DELETE', `${report}/message`)).json(), { deleted: false });
  const restored = await t.api(b, 'POST', `/v1/chat/messages/${image.id}/restore`);
  assert.equal(restored.statusCode, 403);
  assert.equal(restored.json().error, 'forbidden');
  const after = (await t.api(b, 'GET', `/v1/chat/conversations/${id}/messages`)).json().messages;
  assert.equal(after.find((m) => m.id === sibling.id).body, 'Tin xung quanh, không phải đích');
  const gone = after.find((m) => m.id === image.id);
  assert.equal(gone.seq, image.seq);
  assert.equal(gone.moderated, true);
  assert.equal(gone.attachment, undefined);
  assert.ok(bus.published.some(({ userIds, frame }) => userIds.includes(b.userId) && frame.t === 'restore' && frame.message.id === image.id && frame.message.moderated && !frame.message.attachment));
  assert.equal((await t.api(b, 'GET', `/v1/chat/attachments/${image.attachmentId}/url`)).statusCode, 404);
  const { pathname, search } = new URL(oldUrl, 'http://localhost');
  assert.equal((await t.app.inject({ method: 'GET', url: pathname + search })).statusCode, 404);
  const detail = (await t.adminGet(report)).json();
  assert.equal(detail.canDeleteMessage, false);
  assert.equal(detail.snapshot.find((m) => m.target).attachment.id, image.attachmentId);
  assert.equal((await t.adminGet(`${report}/files/${image.attachmentId}/url`)).statusCode, 200);
  const logs = await auditRows(t, 'chat.message_delete');
  assert.equal(logs.length, 1);
  assert.equal(logs[0].targetId, reportId);
  assert.deepEqual(logs[0].meta, {});
  assert.equal((await t.adminPost(`${report}/resolve`, { action: 'dismiss' })).statusCode, 200);
  await expireReportEvidence(t.db, new Date(t.ctx.state.now + 31 * 86400_000));
  const [blobDeletion] = await t.rows(schema.blobDeletions, eq(schema.blobDeletions.blobKey, image.key));
  assert.equal(blobDeletion.reason, 'chat_message_moderated');
});
