import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { eq } from 'drizzle-orm';
import { createDbProvider, schema } from '../dist/db/client.js';
import { loadConfig } from '../dist/config.js';
import { createBlobStore } from '../dist/services/blob/index.js';
import { clearChatEligibilityCache } from '../dist/services/social/eligibility.js';
import { guest } from './helpers.mjs';
import { bearer, enrollFully, makeAdminApp, makeStaff } from './admin-helpers.mjs';

export const BLOB_SECRET = 'test-blob-url-secret-0123456789-abcdefghij';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from(Array.from({ length: 120 }, (_, i) => i % 251))]);

/**
 * Dự án 4 Task 17: app có CẢ chat (cổng điều kiện THẬT) lẫn /admin/v1, quản trị đã đăng nhập đầy đủ (TOTP).
 * `closed` ghi lại mọi lần `realtime.closeUser` (mã đóng WS) để kiểm khóa chat đóng kết nối ngay.
 * TEST_DATABASE_URL => chạy trên Postgres thật (cần `--test-concurrency=1`); mặc định PGlite trong bộ nhớ.
 */
export async function setup(env = {}, appOptions = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'chatadm-'));
  const PG = process.env.TEST_DATABASE_URL;
  // Postgres thật: MỖI test một database mới (các test đếm dòng toàn bảng nên không dùng chung được)
  let dropDb = async () => {};
  let url = PG;
  if (PG) {
    const { default: postgres } = await import('postgres');
    const name = `t17_${randomUUID().replace(/-/g, '').slice(0, 12)}`;
    const admin = postgres(PG, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${name}`);
    const u = new URL(PG);
    u.pathname = `/${name}`;
    url = u.toString();
    dropDb = async () => {
      await admin.unsafe(`drop database if exists ${name} with (force)`).catch(() => {});
      await admin.end();
    };
  }
  const dbp = createDbProvider(url ? { DATABASE_URL: url, PGLITE_DIR: 'memory://' } : { PGLITE_DIR: 'memory://' });
  const ctx = await makeAdminApp({ BLOB_DIR: dir, ADMIN_BLOB_URL_SECRET: BLOB_SECRET, CHAT_ENABLED: 'true', RATE_LIMIT_PER_MINUTE: '5000', ...env }, { dbp, ...appOptions });
  // Tên nhân sự duy nhất (Postgres dùng chung giữa các test)
  const staff = await makeStaff(ctx, `chu.app.${randomUUID().slice(0, 8)}`);
  const session = await enrollFully(ctx, staff.username);
  const h = bearer(session.accessToken);
  const db = await ctx.db();
  const blob = createBlobStore(loadConfig({ NODE_ENV: 'test', BLOB_DIR: dir }));
  const closed = [];
  const orig = ctx.app.realtime.closeUser.bind(ctx.app.realtime);
  ctx.app.realtime.closeUser = (u, code, reason) => {
    closed.push({ userId: u, code });
    return orig(u, code, reason);
  };
  clearChatEligibilityCache();
  const t = {
    ctx,
    db,
    h,
    blob,
    closed,
    staff,
    app: ctx.app,
    adminGet: (url) => ctx.app.inject({ method: 'GET', url, headers: h }),
    adminPost: (url, payload) => ctx.app.inject({ method: 'POST', url, payload, headers: h }),
    /** người dùng chat đủ điều kiện (không khách, đủ 18, có handle) */
    async user(name, over = {}) {
      const g = await guest(ctx.app);
      const userId = g.body.userId;
      const o = { isGuest: false, isAdult: true, ...over };
      await db.update(schema.users).set({ isGuest: o.isGuest, isAdult: o.isAdult, ageDeclaredAt: o.isAdult === null ? null : new Date() }).where(eq(schema.users.id, userId));
      await db.insert(schema.socialProfiles).values({ userId, displayName: name, handle: `${name.toLowerCase()}_${userId.slice(0, 6)}` });
      clearChatEligibilityCache();
      return { userId, name, headers: g.headers };
    },
    api: (u, method, url, payload) => ctx.app.inject({ method, url, headers: u.headers, ...(payload === undefined ? {} : { payload }) }),
    async befriend(x, y) {
      const [a, b] = x.userId < y.userId ? [x.userId, y.userId] : [y.userId, x.userId];
      const [f] = await db.insert(schema.friendships).values({ userA: a, userB: b }).returning({ id: schema.friendships.id });
      return f.id;
    },
    async dm(x, y) {
      const r = await t.api(x, 'POST', '/v1/chat/conversations', { peerFriendshipId: await t.befriend(x, y) });
      if (r.statusCode !== 200) throw new Error(`dm ${r.statusCode} ${r.body}`);
      return r.json().id;
    },
    /** nhóm: owner + members (đã là bạn của owner) → conversationId */
    async group(owner, members, title = 'Nhóm thử') {
      for (const m of members) await t.befriend(owner, m);
      const r = await t.api(owner, 'POST', '/v1/chat/conversations', { title, memberIds: members.map((m) => m.userId) });
      if (r.statusCode !== 200) throw new Error(`group ${r.statusCode} ${r.body}`);
      return r.json().id;
    },
    async say(u, cid, body) {
      const r = await t.api(u, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'text', body });
      if (r.statusCode !== 200) throw new Error(`say ${r.statusCode} ${r.body}`);
      return r.json();
    },
    /** gửi ảnh: tệp thật trong kho + dòng chat_attachments + tin ảnh */
    async sendImage(u, cid) {
      const key = `chat/${cid}/${randomUUID()}.png`;
      await blob.put(key, Readable.from(PNG), { contentType: 'image/png', bytes: PNG.length });
      const [a] = await db
        .insert(schema.chatAttachments)
        .values({ conversationId: cid, uploaderId: u.userId, blobKey: key, media: 'image', contentType: 'image/png', bytes: PNG.length, width: 8, height: 8 })
        .returning();
      const r = await t.api(u, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'image', attachmentId: a.id });
      if (r.statusCode !== 200) throw new Error(`sendImage ${r.statusCode} ${r.body}`);
      return { ...r.json(), attachmentId: a.id, key };
    },
    report: (u, payload) => t.api(u, 'POST', '/v1/chat/reports', payload),
    rows: (table, where) => (where ? db.select().from(table).where(where) : db.select().from(table))
  };
  t.close = async () => {
    await ctx.close();
    await dropDb();
  };
  return t;
}
