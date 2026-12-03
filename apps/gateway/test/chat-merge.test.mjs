import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { mergeGuestInto } from '../dist/services/auth/merge.js';
import { sha256 } from '../dist/services/auth/tokens.js';
import { setup } from './chat-admin-helpers.mjs';

/** Dự án 4 Task 18 — gộp khách vào tài khoản: bảng chat không bị đụng, cờ tuổi của khách không ghi đè đích. */
const TABLES = ['conversations', 'conversationMembers', 'chatMessages', 'chatAttachments', 'userBlocks', 'friendRequests', 'pushTokens', 'chatReports', 'chatRestrictions', 'calls', 'callParticipants'];

test('gộp khách (không dữ liệu chat) vào tài khoản đang chat: mọi bảng chat giữ nguyên, is_adult đích giữ nguyên; xóa đích sau đó không lỗi', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const b = await t.user('Binh');
    const cid = await t.dm(a, b);
    await t.say(a, cid, 'xin chào');
    await t.db.insert(schema.userBlocks).values({ blockerId: b.userId, blockedId: a.userId });
    const guest = await t.user('Khach', { isGuest: true, isAdult: false });
    await t.db.delete(schema.socialProfiles).where(eq(schema.socialProfiles.userId, guest.userId));
    const snap = async () => {
      const out = {};
      for (const k of TABLES) out[k] = (await t.rows(schema[k])).map((r) => JSON.stringify(r)).sort();
      return out;
    };
    const before = await snap();
    const ticket = randomBytes(32).toString('base64url');
    await t.db.insert(schema.authChallenges).values({ kind: 'merge_ticket', userId: guest.userId, subject: a.userId, keyHash: sha256(ticket), expiresAt: new Date(Date.now() + 60_000) });
    // hai máy bấm gộp cùng lúc: đúng một lần thành công
    const results = await Promise.all([1, 2].map(() => mergeGuestInto(t.db, guest.userId, ticket, 'merge', new Date())));
    assert.deepEqual(results.map((r) => r.kind).sort(), ['invalid_ticket', 'ok']);
    assert.deepEqual(await snap(), before);
    const [target] = await t.rows(schema.users, eq(schema.users.id, a.userId));
    assert.equal(target.isAdult, true);
  } finally {
    await t.close();
  }
});

test('đua: gộp khách vào tài khoản đúng lúc tài khoản đó bị xóa ngay → không 500, không còn dữ liệu mồ côi, khách không mất oan', async () => {
  const t = await setup();
  try {
    const a = await t.user('An');
    const b = await t.user('Binh');
    await t.say(a, await t.dm(a, b), 'tin');
    const guest = await t.user('Khach', { isGuest: true, isAdult: null });
    const ticket = randomBytes(32).toString('base64url');
    await t.db.insert(schema.authChallenges).values({ kind: 'merge_ticket', userId: guest.userId, subject: a.userId, keyHash: sha256(ticket), expiresAt: new Date(Date.now() + 60_000) });
    const [merge, del] = await Promise.all([
      mergeGuestInto(t.db, guest.userId, ticket, 'merge', new Date()),
      t.app.inject({ method: 'DELETE', url: '/v1/me', headers: a.headers, payload: { mode: 'now' } })
    ]);
    assert.equal(del.statusCode, 200, del.body);
    assert.equal((await t.rows(schema.users, eq(schema.users.id, a.userId))).length, 0);
    // gộp trước => khách đã vào đích rồi bị xóa cùng đích; xóa trước => vé không dùng được, khách còn nguyên
    const guestLeft = (await t.rows(schema.users, eq(schema.users.id, guest.userId))).length;
    assert.equal(guestLeft, merge.kind === 'ok' ? 0 : 1, merge.kind);
    assert.ok((await t.rows(schema.chatMessages)).every((m) => m.body === null));
  } finally {
    await t.close();
  }
});
