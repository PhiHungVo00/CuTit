import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { and, asc, eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { eraseAccount, purgeExpiredAccounts } from '../dist/services/auth/lifecycle.js';
import { drainBlobDeletions } from '../dist/services/feedback/purge.js';
import { setup } from './chat-admin-helpers.mjs';

/** Dự án 4 Task 18 — xóa tài khoản: nội dung bị xóa thật, cuộc trò chuyện người khác nguyên vẹn, chủ nhóm được chuyển. */
const DAY = 86_400_000;
const PG = Boolean(process.env.TEST_DATABASE_URL);

const deleteNow = (t, u) => t.app.inject({ method: 'DELETE', url: '/v1/me', headers: u.headers, payload: { mode: 'now' } });
const msgs = (t, cid) => t.db.select().from(schema.chatMessages).where(eq(schema.chatMessages.conversationId, cid)).orderBy(asc(schema.chatMessages.seq));
const memberRows = (t, cid) => t.db.select().from(schema.conversationMembers).where(eq(schema.conversationMembers.conversationId, cid));
const exists = async (t, key) => {
  const f = await t.blob.get(key);
  f?.stream.destroy();
  return f !== null;
};
const voice = async (t, u, cid) => {
  const key = `chat/${cid}/${randomUUID()}.ogg`;
  const data = Buffer.from('OggS0000000000');
  await t.blob.put(key, Readable.from(data), { contentType: 'audio/ogg', maxBytes: 100 });
  const [a] = await t.db
    .insert(schema.chatAttachments)
    .values({ conversationId: cid, uploaderId: u.userId, blobKey: key, media: 'voice', contentType: 'audio/ogg', bytes: data.length })
    .returning();
  const r = await t.api(u, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'voice', attachmentId: a.id });
  assert.equal(r.statusCode, 200, r.body);
  return { key, attachmentId: a.id };
};

async function world() {
  const t = await setup();
  const x = await t.user('Xoa');
  const y = await t.user('Yen');
  const z = await t.user('Zung');
  return { t, x, y, z };
}

test('xóa ngay: 13 tin ở 1-1 và nhóm mất nội dung (kể cả tin đã thu hồi), seq liền, người kia đọc được tin của mình, tệp bị xóa khỏi kho', async () => {
  const { t, x, y, z } = await world();
  try {
    const dm = await t.dm(x, y);
    const gid = await t.group(z, [x, y]);
    const mine = await t.say(y, dm, 'tin của Yến');
    const recalled = await t.say(x, dm, 'bí mật đã thu hồi');
    assert.equal((await t.api(x, 'POST', `/v1/chat/messages/${recalled.id}/recall`)).statusCode, 204);
    for (let i = 0; i < 5; i++) await t.say(x, dm, `dm ${i}`);
    for (let i = 0; i < 4; i++) await t.say(x, gid, `nhóm ${i}`);
    const i1 = await t.sendImage(x, dm);
    const i2 = await t.sendImage(x, gid);
    const v = await voice(t, x, dm);
    // tệp đã tải lên nhưng chưa gắn tin
    const loose = `chat/${dm}/${randomUUID()}.png`;
    await t.blob.put(loose, Readable.from(Buffer.from('x')), { contentType: 'image/png', maxBytes: 100 });
    await t.db.insert(schema.chatAttachments).values({ conversationId: dm, uploaderId: x.userId, blobKey: loose, media: 'image', contentType: 'image/png', bytes: 1 });

    const r = await deleteNow(t, x);
    assert.equal(r.statusCode, 200, r.body);

    for (const cid of [dm, gid]) {
      const rows = await msgs(t, cid);
      assert.deepEqual(rows.map((m) => m.seq), rows.map((_, i) => i + 1), 'seq liền');
      const gone = rows.filter((m) => m.deletedKind === 'account_deleted');
      assert.ok(gone.every((m) => m.body === null && m.attachmentId === null && m.senderId === null && m.deletedAt));
    }
    const all = [...(await msgs(t, dm)), ...(await msgs(t, gid))];
    assert.equal(all.filter((m) => m.deletedKind === 'account_deleted').length, 13);
    assert.ok(!all.some((m) => /bí mật|^dm |^nhóm /.test(m.body ?? '')), 'không còn nội dung của người đã xóa');
    assert.equal(all.find((m) => m.id === mine.id).body, 'tin của Yến');
    for (const key of [i1.key, i2.key, v.key, loose]) assert.equal(await exists(t, key), false, key);
    assert.equal((await t.rows(schema.blobDeletions)).length, 0);

    // phía người còn lại không lỗi
    const page = await t.api(y, 'GET', `/v1/chat/conversations/${dm}/messages`);
    assert.equal(page.statusCode, 200, page.body);
    assert.ok(page.json().messages.some((m) => m.body === 'tin của Yến'));
    assert.equal((await t.api(y, 'GET', '/v1/chat/conversations')).statusCode, 200);
    // token cũ vô dụng, handle được giải phóng, thành viên/chặn/token đẩy cascade
    assert.equal((await t.api(x, 'GET', '/v1/chat/conversations')).statusCode, 401);
    assert.ok(!(await memberRows(t, gid)).some((m) => m.userId === x.userId));
    assert.ok(t.closed.some((c) => c.userId === x.userId && c.code === 4403), 'WS của người bị xóa phải đóng');
  } finally {
    await t.close();
  }
});

test('handle dùng lại được sau xóa cứng; kho tệp lỗi → còn blob_deletions để thử lại', async () => {
  const { t, x, y } = await world();
  try {
    const dm = await t.dm(x, y);
    const img = await t.sendImage(x, dm);
    const avatar = `avatar/${x.userId}.jpg`;
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(20)]);
    assert.equal((await t.api(x, 'PUT', '/v1/me/avatar', { image: jpeg.toString('base64') })).statusCode, 204);
    const [{ handle }] = await t.rows(schema.socialProfiles, eq(schema.socialProfiles.userId, x.userId));
    const flaky = { delete: async (key) => {
      if ([img.key, avatar].includes(key)) throw new Error('kho hỏng');
      await t.blob.delete(key);
    } };
    assert.equal((await eraseAccount(t.db, flaky, x.userId, new Date())).erased, true);
    assert.deepEqual((await t.rows(schema.blobDeletions)).map((d) => d.blobKey).sort(), [avatar, img.key].sort());
    assert.equal(await exists(t, avatar), true);
    assert.equal(await drainBlobDeletions(t.db, t.blob), 2);
    assert.equal(await exists(t, avatar), false);
    await t.db.update(schema.socialProfiles).set({ handle }).where(eq(schema.socialProfiles.userId, y.userId));
  } finally {
    await t.close();
  }
});

test('chủ nhóm xóa tài khoản: quyền sang thành viên vào SỚM nhất; nhóm chỉ còn mình họ thì bị xóa', async () => {
  const { t, x, y, z } = await world();
  try {
    const gid = await t.group(x, [y, z]);
    await t.db.update(schema.conversationMembers).set({ joinedAt: new Date(Date.now() - DAY) }).where(and(eq(schema.conversationMembers.conversationId, gid), eq(schema.conversationMembers.userId, z.userId)));
    await t.db.update(schema.conversationMembers).set({ role: 'admin' }).where(and(eq(schema.conversationMembers.conversationId, gid), eq(schema.conversationMembers.userId, y.userId)));
    const w = await t.user('Wan');
    const solo = await t.group(x, [w]);
    assert.equal((await t.api(w, 'POST', `/v1/chat/groups/${solo}/leave`)).statusCode, 204);
    const img = await t.sendImage(x, solo);

    assert.equal((await deleteNow(t, x)).statusCode, 200);

    const rows = await memberRows(t, gid);
    assert.deepEqual(rows.filter((m) => !m.leftAt && m.role === 'owner').map((m) => m.userId), [z.userId]);
    assert.equal((await t.rows(schema.conversations, eq(schema.conversations.id, solo))).length, 0);
    assert.equal(await exists(t, img.key), false);
  } finally {
    await t.close();
  }
});

test('tệp trong báo cáo đang mở được giữ (gỡ khỏi tin, còn trong kho); snapshot còn nguyên', async () => {
  const { t, x, y } = await world();
  try {
    const dm = await t.dm(x, y);
    await t.say(x, dm, 'lời xấu');
    const img = await t.sendImage(x, dm);
    const other = await t.sendImage(x, dm);
    assert.equal((await t.report(y, { conversationId: dm, messageId: img.id, reportedUserId: x.userId, reason: 'sexual' })).statusCode, 200);
    await t.db.update(schema.chatAttachments).set({ pinnedByReport: false }).where(eq(schema.chatAttachments.id, other.attachmentId));

    assert.equal((await deleteNow(t, x)).statusCode, 200);

    const [att] = await t.rows(schema.chatAttachments, eq(schema.chatAttachments.id, img.attachmentId));
    assert.equal(att.purgedAt, null);
    assert.equal(att.uploaderId, null);
    assert.equal(await exists(t, img.key), true);
    assert.equal(await exists(t, other.key), false);
    assert.ok((await msgs(t, dm)).every((m) => m.body === null && m.attachmentId === null));
    const [rep] = await t.rows(schema.chatReports);
    assert.ok(rep.snapshot.some((s) => s.body === 'lời xấu'));
    assert.equal(rep.reportedUserId, null);
  } finally {
    await t.close();
  }
});

test('chờ xóa 30 ngày: nội dung chưa đụng, lời mời tới X → handle_not_found, WS đóng; khôi phục thì trở lại', async () => {
  const { t, x, y } = await world();
  try {
    const dm = await t.dm(x, y);
    await t.say(x, dm, 'còn nguyên');
    const [{ handle }] = await t.rows(schema.socialProfiles, eq(schema.socialProfiles.userId, x.userId));
    const r = await t.app.inject({ method: 'DELETE', url: '/v1/me', headers: x.headers, payload: { mode: 'grace' } });
    assert.equal(r.statusCode, 200, r.body);
    assert.ok(t.closed.some((c) => c.userId === x.userId && c.code === 4403));
    assert.equal((await msgs(t, dm))[0].body, 'còn nguyên');
    const stranger = await t.user('La');
    const inv = await t.api(stranger, 'POST', '/v1/friends/requests', { handle });
    assert.equal(inv.statusCode, 404, inv.body);
    assert.equal(inv.json().error, 'handle_not_found');
    assert.equal((await t.app.inject({ method: 'POST', url: '/v1/me/restore', headers: x.headers })).statusCode, 200);
    const again = await t.api(stranger, 'POST', '/v1/friends/requests', { handle });
    assert.equal(again.statusCode, 200, again.body);
  } finally {
    await t.close();
  }
});

test('job tài khoản quá hạn cũng xóa nội dung chat và chuyển chủ nhóm', async () => {
  const { t, x, y } = await world();
  try {
    const gid = await t.group(x, [y]);
    await t.say(x, gid, 'tin');
    const img = await t.sendImage(x, gid);
    await t.db.update(schema.users).set({ deleteAt: new Date(Date.now() - 1000) }).where(eq(schema.users.id, x.userId));
    assert.equal(await purgeExpiredAccounts(t.db, new Date(), (e) => { throw e; }, t.blob), 1);
    assert.ok((await msgs(t, gid)).filter((m) => m.kind !== 'system').every((m) => m.body === null && m.attachmentId === null));
    assert.equal(await exists(t, img.key), false);
    assert.equal((await memberRows(t, gid)).find((m) => m.userId === y.userId).role, 'owner');
  } finally {
    await t.close();
  }
});

test('lỗi giữa giao dịch xóa → không đổi gì (rollback cả nội dung chat lẫn tài khoản)', async () => {
  const { t, x, y } = await world();
  try {
    const dm = await t.dm(x, y);
    await t.say(x, dm, 'còn đó');
    await t.db.execute("create function t18_boom() returns trigger language plpgsql as $$ begin raise exception 'boom'; end $$");
    await t.db.execute('create trigger t18_boom before delete on users for each row execute function t18_boom()');
    await assert.rejects(() => eraseAccount(t.db, t.blob, x.userId, new Date()));
    assert.equal((await msgs(t, dm))[0].body, 'còn đó');
    assert.equal((await t.rows(schema.users, eq(schema.users.id, x.userId))).length, 1);
  } finally {
    await t.close();
  }
});

// Đua: trên PGlite (một kết nối) chỉ kiểm tính idempotent; chạy với TEST_DATABASE_URL (Postgres thật) để kiểm tranh chấp khóa.
test(`đua: hai lệnh xóa + job quá hạn cùng lúc chỉ xóa một lần, không lỗi (${PG ? 'Postgres' : 'PGlite'})`, async () => {
  const { t, x, y } = await world();
  try {
    const gid = await t.group(x, [y]);
    await t.say(x, gid, 'tin');
    await t.db.update(schema.users).set({ deleteAt: new Date(Date.now() - 1000) }).where(eq(schema.users.id, x.userId));
    const now = new Date();
    const errors = [];
    const [a, b, n] = await Promise.all([
      eraseAccount(t.db, t.blob, x.userId, now),
      eraseAccount(t.db, t.blob, x.userId, now),
      purgeExpiredAccounts(t.db, now, (e) => errors.push(e), t.blob)
    ]);
    assert.deepEqual(errors, []);
    assert.equal(Number(a.erased) + Number(b.erased) + n, 1);
    assert.equal((await memberRows(t, gid)).filter((m) => m.role === 'owner' && !m.leftAt).length, 1);
  } finally {
    await t.close();
  }
});

test(`đua: xóa chủ nhóm trong lúc họ đang gửi tin và quản trị thêm thành viên → không sót nội dung, đúng một chủ (${PG ? 'Postgres' : 'PGlite'})`, async () => {
  for (let round = 0; round < (PG ? 8 : 2); round++) {
    const { t, x, y, z } = await world();
    try {
      const gid = await t.group(x, [y]);
      await t.db.update(schema.conversationMembers).set({ role: 'admin' }).where(and(eq(schema.conversationMembers.conversationId, gid), eq(schema.conversationMembers.userId, y.userId)));
      await t.befriend(y, z);
      const results = await Promise.all([
        deleteNow(t, x),
        ...Array.from({ length: 4 }, (_, i) => t.api(x, 'POST', `/v1/chat/conversations/${gid}/messages`, { clientMsgId: randomUUID(), kind: 'text', body: `đua ${i}` })),
        t.api(y, 'POST', `/v1/chat/groups/${gid}/members`, { memberIds: [z.userId] })
      ]);
      assert.equal(results[0].statusCode, 200, results[0].body);
      for (const r of results) assert.ok(r.statusCode < 500, `${r.statusCode} ${r.body}`);
      assert.ok(!(await msgs(t, gid)).some((m) => (m.body ?? '').startsWith('đua')), 'tin gửi xen giữa cũng phải bị xóa nội dung');
      assert.equal((await memberRows(t, gid)).filter((m) => m.role === 'owner' && !m.leftAt).length, 1);
    } finally {
      await t.close();
    }
  }
});

test('sau khi đối phương bị xóa: gửi tin/gọi vào cuộc 1-1 bị từ chối 4xx (không 500), đọc và đánh dấu đã đọc vẫn được', async () => {
  const { t, x, y } = await world();
  try {
    const dm = await t.dm(x, y);
    await t.say(x, dm, 'tin');
    assert.equal((await deleteNow(t, x)).statusCode, 200);
    const send = await t.api(y, 'POST', `/v1/chat/conversations/${dm}/messages`, { clientMsgId: randomUUID(), kind: 'text', body: 'còn ai không' });
    assert.ok(send.statusCode >= 400 && send.statusCode < 500, `${send.statusCode} ${send.body}`);
    const call = await t.api(y, 'POST', '/v1/calls', { conversationId: dm, kind: 'voice' });
    assert.ok(call.statusCode >= 400 && call.statusCode < 500, `${call.statusCode} ${call.body}`);
    const one = await t.api(y, 'GET', `/v1/chat/conversations/${dm}`);
    assert.ok(one.statusCode < 500 && one.statusCode !== 401, `${one.statusCode} ${one.body}`);
    const read = await t.api(y, 'POST', `/v1/chat/conversations/${dm}/read`, { seq: 1 });
    assert.ok(read.statusCode < 300, `${read.statusCode} ${read.body}`);
  } finally {
    await t.close();
  }
});

test('chờ xóa: đánh dấu tài khoản TRƯỚC rồi mới rời cuộc gọi (không còn khe để vào cuộc gọi mới)', async () => {
  const t = await setup();
  try {
    const x = await t.user('Xoa');
    const real = t.app.calls.leaveAll;
    let markedWhenLeaving = null;
    t.app.calls.leaveAll = async (id) => {
      const [u] = await t.rows(schema.users, eq(schema.users.id, id));
      markedWhenLeaving = Boolean(u.deleteAt);
      return real(id);
    };
    assert.equal((await t.app.inject({ method: 'DELETE', url: '/v1/me', headers: x.headers, payload: { mode: 'grace' } })).statusCode, 200);
    assert.equal(markedWhenLeaving, true);
  } finally {
    await t.close();
  }
});
