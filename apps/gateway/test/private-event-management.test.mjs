import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import Fastify from 'fastify';
import { eq } from 'drizzle-orm';
import { createDbProvider, schema } from '../dist/db/client.js';
import { adminEventRoutes } from '../dist/routes/admin/privateEvents.js';
import { AuditLog } from '../dist/services/audit/audit.js';
import { GatewayError } from '../dist/pipeline/RequestPipeline.js';

const base = '/private-events';
const staff = { author: randomUUID(), reviewer: randomUUID(), otherEditor: randomUUID(), selfReviewer: randomUUID(), owner: randomUUID() };
const roles = { author: 'editor', reviewer: 'reviewer', otherEditor: 'editor', selfReviewer: 'reviewer', owner: 'owner' };
const config = {
  CHAT_ENABLED: true, PRIVATE_EVENTS_ENABLED: true, ADMIN_API_ENABLED: true,
  ADMIN_MFA_KEY: 'test', ADMIN_JWT_SECRET: 'test'
};
const clock = () => new Date('2026-12-26T00:00:00Z');
const schedule = {
  startsAt: '2026-12-26T01:00:00.000Z', endsAt: '2026-12-26T02:00:00.000Z'
};
const dbProvider = createDbProvider({ PGLITE_DIR: 'memory://' });
const app = Fastify();
let db;

function send(who, method, path = '', payload) {
  return app.inject({ method, url: base + path, payload, headers: who ? { staff: who } : {} });
}

async function ok(response) {
  const result = await response;
  assert.equal(result.statusCode, 200, result.body);
  return result.json();
}

const create = (who = 'author') => ok(send(who, 'POST', '', { ...schedule, title: 'Bản đầu', version: 1 }));
const move = (who, id, action) => send(who, 'POST', '/' + id, { action });
const manage = async (who, id) =>
  (await ok(send(who, 'GET', '/management'))).events.find((event) => event.id === id);

before(async () => {
  app.setErrorHandler((error, _req, reply) => {
    reply.status(error instanceof GatewayError ? error.statusCode : 500).send({ error: error.message });
  });
  await app.register(adminEventRoutes, {
    config, db: dbProvider, clock, audit: new AuditLog(dbProvider, { salt: 'test', log: app.log }),
    // Giả lập phiên đã xác thực để kiểm tra vai trò route yêu cầu.
    guard: (allowed) => async (req, reply) => {
      const who = req.headers.staff;
      if (!Object.hasOwn(staff, who)) return reply.code(401).send();
      if (roles[who] !== 'owner' && ![allowed].flat().includes(roles[who])) return reply.code(403).send();
      req.admin = { userId: staff[who], roles: [roles[who]] };
    }
  });
  db = await dbProvider.get();
  await db.insert(schema.adminAccounts).values(Object.entries(staff).map(([username, id]) => ({
    id, username: username.toLowerCase(), passwordHash: 'test'
  })));
  const words = Array.from({ length: 7 }, (_, i) => ({ vi: 'từ' + i, en: 'word' + i, reviewed: true }));
  await db.insert(schema.contentReleases).values({ version: 1, snapshot: { words }, manifest: {} });
}, { timeout: 20_000 });

after(async () => {
  await app.close();
  await dbProvider.close();
});

test('chủ bản nháp sửa lịch và tên, giữ đề, kiểm trạng thái và ghi audit', async () => {
  const original = await create();
  const path = '/' + original.id;
  const update = { ...schedule, title: 'Lịch mới', endsAt: '2026-12-26T03:00:00.000Z' };
  assert.equal((await send(undefined, 'PUT', path, update)).statusCode, 401);
  assert.equal((await send('otherEditor', 'PUT', path, update)).statusCode, 403);
  assert.equal((await send('author', 'PUT', path, { ...update, endsAt: update.startsAt })).statusCode, 400);
  assert.equal((await send('author', 'PUT', path, { ...update, version: 2 })).statusCode, 400);
  const saved = await ok(send('author', 'PUT', path, update));
  assert.equal(saved.title, update.title);
  assert.equal(saved.endsAt, update.endsAt);
  assert.equal(saved.version, original.version);
  assert.deepEqual(saved.questions, original.questions);
  const [stored] = await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.id, original.id));
  assert.equal(stored.expiresAt.toISOString(), '2026-12-27T03:00:00.000Z');
  await ok(move('author', original.id, 'submit'));
  assert.equal((await send('author', 'PUT', path, update)).statusCode, 409);
  const audit = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, original.id));
  const updates = audit.filter((entry) => entry.action === 'event.update');
  assert.deepEqual(updates.map((entry) => [entry.actorUserId, entry.targetType, entry.meta]), [[staff.author, 'private_event', {}]]);
});

test('reviewer khác tác giả trả về bản nháp cùng lý do; tác giả có thể gửi lại', async () => {
  const { id } = await create('selfReviewer');
  const reject = (who, reason) => send(who, 'POST', '/' + id + '/reject', { reason });
  assert.equal((await reject('reviewer', 'Lý do')).statusCode, 409);
  await ok(move('selfReviewer', id, 'submit'));
  assert.equal((await reject('selfReviewer', 'Lý do')).statusCode, 403);
  assert.equal((await reject('otherEditor', 'Lý do')).statusCode, 403);
  assert.equal((await reject('reviewer', '   ')).statusCode, 400);
  assert.equal((await reject('reviewer', 'a'.repeat(501))).statusCode, 400);
  assert.equal((await ok(reject('reviewer', '  Sửa lịch  '))).state, 'draft');
  assert.equal((await manage('selfReviewer', id)).rejectionReason, 'Sửa lịch');
  assert.equal((await manage('otherEditor', id)).rejectionReason, null);
  assert.equal((await reject('reviewer', 'Gửi lặp')).statusCode, 409);
  await ok(move('selfReviewer', id, 'submit'));
  assert.equal((await manage('selfReviewer', id)).rejectionReason, null);
  await ok(reject('reviewer', 'Sửa tên'));
  assert.equal((await manage('selfReviewer', id)).rejectionReason, 'Sửa tên');
  const audit = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, id));
  assert.deepEqual(audit.filter((entry) => entry.action === 'event.reject').map((entry) => entry.meta),
    [{ reason: 'Sửa lịch' }, { reason: 'Sửa tên' }]);
});

test('chỉ trả số đăng ký và hoàn tất đã gộp, bỏ lượt đã rút và giữ API danh sách cũ', async () => {
  const { id } = await create();
  await ok(move('author', id, 'submit'));
  await ok(move('reviewer', id, 'approve'));
  await ok(move('reviewer', id, 'publish'));
  assert.deepEqual((await manage('author', id)).participation, { registered: 0, completed: 0 });
  const people = await db.insert(schema.users).values([{}, {}, {}]).returning({ id: schema.users.id });
  await db.insert(schema.privateEventEntries).values([
    { eventId: id, userId: people[0].id },
    { eventId: id, userId: people[1].id, score: 0 },
    { eventId: id, userId: people[2].id, withdrawn: true }
  ]);
  const managed = await manage('author', id);
  assert.deepEqual(managed.participation, { registered: 2, completed: 1 });
  for (const person of people) assert.ok(!JSON.stringify(managed).includes(person.id));
  const legacy = (await ok(send('author', 'GET'))).events.find((event) => event.id === id);
  assert.equal('participation' in legacy, false);
  assert.equal('rejectionReason' in legacy, false);
  assert.equal((await send(undefined, 'GET', '/management')).statusCode, 401);
});

test('hủy sự kiện đã lên lịch hoặc đang diễn ra, chặn hủy nháp/đã kết thúc và ghi audit', async () => {
  const { id } = await create();
  const cancel = (who, reason, eventId = id) => send(who, 'POST', '/' + eventId + '/cancel', { reason });
  // Nháp / chờ duyệt / đã duyệt không được hủy
  assert.equal((await cancel('reviewer', 'Lý do')).statusCode, 409);
  assert.equal((await cancel('otherEditor', 'Lý do')).statusCode, 403);
  await ok(move('author', id, 'submit'));
  assert.equal((await cancel('reviewer', 'Lý do')).statusCode, 409);
  await ok(move('reviewer', id, 'approve'));
  assert.equal((await cancel('reviewer', 'Lý do')).statusCode, 409);
  await ok(move('reviewer', id, 'publish'));

  // Đã lên lịch ⇒ hủy được
  assert.equal((await cancel('reviewer', '   ')).statusCode, 400);
  const cancelled = await ok(cancel('reviewer', '  Sự cố kỹ thuật  '));
  assert.equal(cancelled.state, 'cancelled');
  const managed = await manage('author', id);
  assert.equal(managed.state, 'cancelled');
  assert.equal(managed.cancelledReason, 'Sự cố kỹ thuật');
  assert.ok(managed.cancelledAt);
  // Hủy lần 2 ⇒ 409
  assert.equal((await cancel('reviewer', 'Lý do khác')).statusCode, 409);
  const audit = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.targetId, id));
  assert.deepEqual(
    audit.filter((entry) => entry.action === 'event.cancel').map((entry) => [entry.actorUserId, entry.meta]),
    [[staff.reviewer, { reason: 'Sự cố kỹ thuật' }]]
  );
});

test('xóa bản nháp sự kiện: tác giả hoặc owner xóa được, chặn người khác và trạng thái khác draft', async () => {
  const own = await create('author');
  const other = await create('otherEditor');
  const submitted = await create('author');
  await ok(move('author', submitted.id, 'submit'));

  assert.equal((await send(undefined, 'DELETE', '/' + own.id)).statusCode, 401);
  assert.equal((await send('otherEditor', 'DELETE', '/' + own.id)).statusCode, 403);
  assert.equal((await send('owner', 'DELETE', '/' + submitted.id)).statusCode, 409);
  assert.equal((await send('author', 'DELETE', '/' + randomUUID())).statusCode, 404);

  const deletedOwn = await ok(send('author', 'DELETE', '/' + own.id));
  assert.deepEqual(deletedOwn, { id: own.id, deleted: true });
  assert.equal((await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.id, own.id))).length, 0);

  const deletedByOwner = await ok(send('owner', 'DELETE', '/' + other.id));
  assert.deepEqual(deletedByOwner, { id: other.id, deleted: true });
  assert.equal((await db.select().from(schema.privateEvents).where(eq(schema.privateEvents.id, other.id))).length, 0);

  const deleteAudits = await db.select().from(schema.adminAuditLog).where(eq(schema.adminAuditLog.action, 'event.delete'));
  assert.deepEqual(
    deleteAudits.filter((e) => e.targetId === own.id || e.targetId === other.id).map((e) => [e.targetId, e.actorUserId]).sort(),
    [[other.id, staff.owner], [own.id, staff.author]].sort()
  );
});
