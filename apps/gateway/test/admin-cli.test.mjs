import test from 'node:test';
import assert from 'node:assert/strict';
import { eq } from 'drizzle-orm';
import { schema } from '../dist/db/client.js';
import { runAdminCli } from '../dist/scripts/admin-cli.js';
import { isWeakLearnerPassword } from '../dist/services/auth/password.js';
import { listAdminAudit } from '../dist/services/admin/audit.js';
import { getRoles } from '../dist/services/admin/roles.js';
import {
  MFA_KEY,
  PEPPER,
  PW,
  adminIdOf,
  bearer,
  codeFor,
  enrollFully,
  fakeMail,
  loginWithTotp,
  login,
  makeAdminApp,
  makeStaff,
  post,
  refresh,
  registerUser,
  sessionInfo
} from './admin-helpers.mjs';

/** Dự án 5a Task 4 + spec 2026-12-21 — CLI tài khoản quản trị riêng (tác nhân `cli`, có hiệu lực ngay, không cache). */

const run = async (ctx, ...argv) => {
  const r = await runAdminCli(argv, { db: await ctx.db(), now: ctx.clock, mfaKey: MFA_KEY, pepper: PEPPER, readPassword: async () => PW });
  if (r.inviteCode && argv[0] !== 'unlock') {
    const eq = argv.find((a) => a.startsWith('--username='));
    const name = eq ? eq.slice('--username='.length) : argv[argv.indexOf('--username') + 1];
    ctx.invites[name.toLowerCase()] = r.inviteCode;
  }
  return r;
};

test('CLI từ chối đầu vào sai: thiếu lệnh/tên/vai trò, vai trò lạ, tên sai dạng => mã 2, không đụng DB', async () => {
  const ctx = await makeAdminApp();
  try {
    for (const argv of [[], ['grant'], ['create', '--username', 'chu.app'], ['grant', '--username', 'chu.app'], ['grant', '--username', 'chu.app', '--role', 'god'], ['create', '--username', 'a b', '--role', 'owner'], ['xoa', '--username', 'chu.app'], ['revoke', '--role', 'owner'], ['create', '--username', 'chu.app', '--role', 'owner', '--email', 'khong-phai-email']]) {
      const r = await run(ctx, ...argv);
      assert.equal(r.code, 2, JSON.stringify(argv));
    }
    // Mật khẩu KHÔNG bao giờ nhận qua tham số (lộ lịch sử shell)
    assert.equal((await run(ctx, 'create', '--username', 'chu.app', '--role', 'owner', '--password', 'ca-phe-sua-da-42')).code, 2);
    const d = await ctx.db();
    assert.equal((await d.select().from(schema.adminAccounts)).length, 0);
    assert.equal((await d.select().from(schema.staffRoles)).length, 0);
    assert.equal((await listAdminAudit(d)).length, 0);
  } finally {
    await ctx.close();
  }
});

test('admin:create: tạo tài khoản quản trị RIÊNG (không có dòng users), vai trò + mã mời + nhật ký; tên trùng => mã 1', async () => {
  const ctx = await makeAdminApp();
  try {
    const d = await ctx.db();
    const usersBefore = (await d.select().from(schema.users)).length;
    const r = await run(ctx, 'create', '--username=Chu.App', '--role', 'owner', '--email', 'Chu@Example.com');
    assert.equal(r.code, 0, r.message);
    assert.match(r.inviteCode, /^[a-z0-9]{5}-[a-z0-9]{5}-[a-z0-9]{5}$/);
    const [a] = await d.select().from(schema.adminAccounts);
    assert.equal(a.username, 'chu.app');
    assert.equal(a.email, 'chu@example.com');
    assert.match(a.passwordHash, /^\$argon2/);
    assert.equal((await d.select().from(schema.users)).length, usersBefore, 'không tạo tài khoản học');
    assert.deepEqual(await getRoles(d, a.id), ['owner']);
    const rows = await listAdminAudit(d);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].action, 'account.create');
    assert.equal(rows[0].actorKind, 'cli');
    assert.equal(rows[0].targetId, a.id);
    assert.ok(!JSON.stringify(rows).includes('chu.app'), 'nhật ký không chứa tên đăng nhập');
    assert.equal((await run(ctx, 'create', '--username', 'chu.app', '--role', 'owner')).code, 1);
    assert.equal((await d.select().from(schema.adminAccounts)).length, 1);
  } finally {
    await ctx.close();
  }
});

test('admin:create từ chối mật khẩu yếu/ngắn và khi không đọc được mật khẩu; không tạo gì', async () => {
  const ctx = await makeAdminApp();
  try {
    const d = await ctx.db();
    const base = { db: d, now: ctx.clock, mfaKey: MFA_KEY, pepper: PEPPER };
    const argv = ['create', '--username', 'chu.app', '--role', 'owner'];
    assert.equal((await runAdminCli(argv, base)).code, 1, 'không có cách đọc mật khẩu');
    for (const pw of ['ngan-qua-1', 'password12345', 'chu.app12345']) {
      const r = await runAdminCli(argv, { ...base, readPassword: async () => pw });
      assert.equal(r.code, 1, pw);
    }
    // Đủ dài theo ADMIN_PASSWORD_MIN và qua luật người học, nhưng luật quản trị vẫn chặn (từ phổ biến + đuôi năm)
    assert.equal(isWeakLearnerPassword('password2005', 'chu.app'), false);
    assert.equal((await runAdminCli(argv, { ...base, readPassword: async () => 'password2005' })).code, 1, 'password2005');
    assert.equal((await runAdminCli(argv, { ...base, mfaKey: undefined, readPassword: async () => PW })).code, 1, 'thiếu ADMIN_MFA_KEY');
    assert.equal((await d.select().from(schema.adminAccounts)).length, 0);
  } finally {
    await ctx.close();
  }
});

test('tài khoản HỌC không dùng được cho CLI quản trị: grant theo tên học => mã 1 (phải admin:create)', async () => {
  const ctx = await makeAdminApp();
  try {
    await registerUser(ctx, 'hoc.sinh');
    assert.equal((await run(ctx, 'grant', '--username', 'hoc.sinh', '--role', 'owner')).code, 1);
    assert.equal((await run(ctx, 'grant', '--username', 'khong.co', '--role', 'owner')).code, 1);
    assert.equal((await (await ctx.db()).select().from(schema.staffRoles)).length, 0);
  } finally {
    await ctx.close();
  }
});

test('admin:grant: thêm vai trò + nhật ký tác nhân cli (cùng transaction); chạy lại không đổi, không ghi nhật ký thêm', async () => {
  const ctx = await makeAdminApp();
  try {
    await run(ctx, 'create', '--username', 'chu.app', '--role', 'owner');
    await enrollFully(ctx, 'chu.app');
    const id = await adminIdOf(ctx, 'chu.app');
    const d = await ctx.db();
    const r1 = await run(ctx, 'grant', '--username', 'chu.app', '--role', 'support');
    assert.equal(r1.code, 0);
    assert.deepEqual((await getRoles(d, id)).sort(), ['owner', 'support']);
    const r2 = await run(ctx, 'grant', '--username', 'chu.app', '--role', 'support');
    assert.equal(r2.code, 0);
    assert.match(r2.message, /đã có/);
    const rows = (await listAdminAudit(d)).filter((x) => x.action === 'role.grant');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].actorKind, 'cli');
    assert.equal(rows[0].actorUserId, null);
    assert.equal(rows[0].targetId, id);
    assert.deepEqual(rows[0].meta, { role: 'support', changed: true, inviteIssued: false });
  } finally {
    await ctx.close();
  }
});

test('admin:create gửi cảnh báo "được cấp quyền" về email đặt kèm; mã mời tạo cùng transaction', async () => {
  const mail = fakeMail(true);
  const ctx = await makeAdminApp();
  try {
    const d = await ctx.db();
    const r = await runAdminCli(['create', '--username', 'chu.app', '--role', 'owner', '--email', 'chu@example.com'],
      { db: d, now: ctx.clock, mail, mfaKey: MFA_KEY, readPassword: async () => PW });
    assert.equal(r.code, 0, r.message);
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, 'chu@example.com');
    assert.equal((await d.select().from(schema.staffInvites)).length, 1);
  } finally {
    await ctx.close();
  }
});

test('admin:grant gửi cảnh báo email (nếu tài khoản quản trị có email); lỗi gửi không làm hỏng lệnh', async () => {
  const mail = fakeMail(true);
  const ctx = await makeAdminApp();
  try {
    await run(ctx, 'create', '--username', 'chu.app', '--role', 'owner', '--email', 'chu@example.com');
    const d = await ctx.db();
    assert.equal((await runAdminCli(['grant', '--username', 'chu.app', '--role', 'editor'], { db: d, now: ctx.clock, mail, mfaKey: MFA_KEY })).code, 0);
    assert.equal(mail.sent.length, 1);
    assert.equal(mail.sent[0].to, 'chu@example.com');
    assert.match(mail.sent[0].subjectVi, /được cấp quyền/);
    const broken = { ...fakeMail(true), send: async () => { throw new Error('smtp down'); } };
    assert.equal((await runAdminCli(['grant', '--username', 'chu.app', '--role', 'support'], { db: d, now: ctx.clock, mail: broken, mfaKey: MFA_KEY })).code, 0);
  } finally {
    await ctx.close();
  }
});

test('admin:set-password: đổi mật khẩu, đóng mọi phiên; mật khẩu cũ không đăng nhập được nữa', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    const first = await enrollFully(ctx, 'chu.app');
    ctx.advance(31_000);
    const staleTicket = (await login(ctx, 'chu.app')).json().ticket; // vé phát TRƯỚC khi đổi mật khẩu
    const fresh = 'tra-da-via-he-2026';
    const r = await runAdminCli(['set-password', '--username', 'chu.app'], { db: await ctx.db(), now: ctx.clock, readPassword: async () => fresh });
    assert.equal(r.code, 0, r.message);
    assert.equal((await sessionInfo(ctx, first.accessToken)).statusCode, 401);
    // Vé cũ + mã 6 số đúng vẫn KHÔNG tạo được phiên sau khi đổi mật khẩu (rà Codex PR #311)
    const replay = await post(ctx, '/admin/v1/auth/totp', { ticket: staleTicket, code: codeFor(first.secret, ctx.state.now) });
    assert.equal(replay.statusCode, 401);
    assert.deepEqual(replay.json(), { error: 'ticket_invalid' });
    assert.deepEqual((await login(ctx, 'chu.app')).json(), { error: 'invalid_credentials' });
    ctx.advance(31_000);
    const l = await login(ctx, 'chu.app', fresh);
    assert.equal(l.statusCode, 200);
    assert.equal(l.json().next, 'totp');
    assert.ok((await listAdminAudit(await ctx.db())).some((x) => x.action === 'account.password' && x.actorKind === 'cli'));
  } finally {
    await ctx.close();
  }
});

test('admin:disable đóng phiên và chặn đăng nhập; admin:enable mở lại', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    await makeStaff(ctx, 'chu.duphong');
    await enrollFully(ctx, 'chu.duphong');
    const first = await enrollFully(ctx, 'chu.app');
    assert.equal((await run(ctx, 'disable', '--username', 'chu.app')).code, 0);
    assert.equal((await sessionInfo(ctx, first.accessToken)).statusCode, 401);
    assert.deepEqual((await login(ctx, 'chu.app')).json(), { error: 'invalid_credentials' });
    assert.match((await run(ctx, 'disable', '--username', 'chu.app')).message, /từ trước/);
    assert.equal((await run(ctx, 'enable', '--username', 'chu.app')).code, 0);
    assert.equal((await login(ctx, 'chu.app')).statusCode, 200);
    const actions = (await listAdminAudit(await ctx.db())).map((x) => x.action);
    assert.ok(actions.includes('account.disable') && actions.includes('account.enable'));
  } finally {
    await ctx.close();
  }
});

test('admin:revoke: request kế tiếp bị 403 NGAY (không cache), dù access token + phiên còn hạn; refresh cũng không dùng được', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    await makeStaff(ctx, 'chu.duphong');
    await enrollFully(ctx, 'chu.duphong');
    const first = await enrollFully(ctx, 'chu.app');
    assert.equal((await sessionInfo(ctx, first.accessToken)).statusCode, 200);
    const r = await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'owner');
    assert.equal(r.code, 0);
    const next = await sessionInfo(ctx, first.accessToken);
    assert.equal(next.statusCode, 403);
    assert.deepEqual(next.json(), { error: 'forbidden' });
    const rf = await refresh(ctx, first.cookie);
    assert.equal(rf.statusCode, 401);
    assert.deepEqual(rf.json(), { error: 'session_expired' });
    // Đăng nhập lại: giống hệt sai mật khẩu
    assert.deepEqual((await login(ctx, 'chu.app')).json(), { error: 'invalid_credentials' });
    // Nhật ký
    const rows = await listAdminAudit(await ctx.db());
    assert.ok(rows.some((x) => x.action === 'role.revoke' && x.actorKind === 'cli' && x.actorUserId === null));
    // Thu lần nữa: không đổi gì
    assert.match((await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'owner')).message, /không có vai trò/);
    assert.equal((await listAdminAudit(await ctx.db())).filter((x) => x.action === 'role.revoke').length, 1);
  } finally {
    await ctx.close();
  }
});

test('admin:revoke thu phiên khi tài khoản còn vai trò; cấp lại quyền không khôi phục phiên cũ', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    await makeStaff(ctx, 'chu.duphong');
    await enrollFully(ctx, 'chu.duphong');
    await run(ctx, 'grant', '--username', 'chu.app', '--role', 'support');
    const first = await enrollFully(ctx, 'chu.app');
    assert.equal((await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'owner')).code, 0);
    const revoked = await sessionInfo(ctx, first.accessToken);
    assert.equal(revoked.statusCode, 401);
    assert.deepEqual(revoked.json(), { error: 'session_expired' });
    await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'support');
    assert.equal((await sessionInfo(ctx, first.accessToken)).statusCode, 403);
    await run(ctx, 'grant', '--username', 'chu.app', '--role', 'owner');
    const revived = await sessionInfo(ctx, first.accessToken);
    assert.equal(revived.statusCode, 401, 'phiên cũ đã bị đóng khi thu hết vai trò');
    assert.deepEqual(revived.json(), { error: 'session_expired' });
  } finally {
    await ctx.close();
  }
});

test('admin:reset-totp: xóa mã 6 số + mã dự phòng, đóng mọi phiên, lần đăng nhập sau lại là enroll và mã cũ không dùng được', async () => {
  const ctx = await makeAdminApp();
  try {
    const staff = await makeStaff(ctx);
    const first = await enrollFully(ctx, 'chu.app');
    const second = await loginWithTotp(ctx, 'chu.app', first.secret);
    assert.equal((await sessionInfo(ctx, first.accessToken)).statusCode, 200);
    const r = await run(ctx, 'reset-totp', '--username', 'chu.app');
    assert.equal(r.code, 0);
    const d = await ctx.db();
    assert.equal((await d.select().from(schema.staffTotp)).length, 0);
    for (const t of [first.accessToken, second.accessToken]) {
      assert.equal((await sessionInfo(ctx, t)).statusCode, 401);
    }
    assert.equal((await refresh(ctx, second.cookie)).statusCode, 401);
    // Vai trò còn nguyên; đăng nhập => enroll lại với bí mật MỚI, mã dự phòng cũ vô hiệu
    assert.deepEqual(await getRoles(d, staff.userId), ['owner']);
    const l = await login(ctx, 'chu.app');
    assert.equal(l.json().next, 'enroll');
    const re = await enrollFully(ctx, 'chu.app').catch((e) => e);
    assert.ok(re.secret && re.secret !== first.secret);
    ctx.advance(31_000);
    const l2 = await login(ctx, 'chu.app');
    assert.equal(l2.json().next, 'totp');
    assert.equal((await post(ctx, '/admin/v1/auth/totp', { ticket: l2.json().ticket, backupCode: first.backupCodes[0] })).statusCode, 401);
    const rows = await listAdminAudit(d);
    assert.ok(rows.some((x) => x.action === 'totp.reset' && x.actorKind === 'cli'));
  } finally {
    await ctx.close();
  }
});

test('mọi lệnh CLI không để lộ bí mật trong nhật ký/kết quả (không có khóa, mật khẩu, hash)', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    const out = [];
    out.push((await run(ctx, 'grant', '--username', 'chu.app', '--role', 'editor')).message);
    out.push((await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'editor')).message);
    out.push((await run(ctx, 'reset-totp', '--username', 'chu.app')).message);
    const blob = JSON.stringify([out, await listAdminAudit(await ctx.db())]);
    for (const secretish of ['00112233445566778899aabbccddeeff', 'test-admin-jwt-secret', 'ca-phe-sua-da-42', '$argon2']) {
      assert.ok(!blob.includes(secretish), secretish);
    }
  } finally {
    await ctx.close();
  }
});

test('bearer app không bao giờ thành quyền quản trị: tài khoản học trùng tên quản trị dùng token APP gọi /admin/v1 vẫn 401', async () => {
  const ctx = await makeAdminApp();
  try {
    await makeStaff(ctx);
    // Hai không gian tên riêng: tên học trùng tên quản trị vẫn chỉ là tài khoản học
    const learner = await registerUser(ctx, 'chu.app');
    assert.equal((await ctx.app.inject({ method: 'GET', url: '/admin/v1/session', headers: bearer(learner.appAccessToken) })).statusCode, 401);
  } finally {
    await ctx.close();
  }
});

test('CLI kiểm tra tồn tại tên TRƯỚC khi hỏi mật khẩu và gửi cảnh báo cho thao tác nhạy cảm lên owner', async () => {
  const mail = fakeMail(true);
  const ctx = await makeAdminApp();
  try {
    const d = await ctx.db();
    await run(ctx, 'create', '--username', 'chu.app', '--role', 'owner', '--email', 'owner@example.com');
    await makeStaff(ctx, 'chu.duphong');
    await enrollFully(ctx, 'chu.app');
    // owner dự phòng CHƯA xác nhận TOTP => không cho tắt/thu chủ duy nhất đăng nhập được
    assert.equal((await run(ctx, 'disable', '--username', 'chu.app')).code, 1);
    assert.equal((await run(ctx, 'revoke', '--username', 'chu.app', '--role', 'owner')).code, 1);
    await enrollFully(ctx, 'chu.duphong');

    // readPassword KHÔNG được gọi khi create tên đã tồn tại hoặc set-password tên không tồn tại
    let prompts = 0;
    const readPassword = async () => { prompts++; return 'mat-khau-khac-2026'; };
    const dup = await runAdminCli(['create', '--username', 'chu.app', '--role', 'editor'], { db: d, now: ctx.clock, mfaKey: MFA_KEY, readPassword });
    assert.equal(dup.code, 1);
    const missing = await runAdminCli(['set-password', '--username', 'khong.ton.tai'], { db: d, now: ctx.clock, readPassword });
    assert.equal(missing.code, 1);
    assert.equal(prompts, 0);

    // Thao tác nhạy cảm lên owner gửi cảnh báo qua mail
    assert.equal((await runAdminCli(['set-password', '--username', 'chu.app'], { db: d, now: ctx.clock, mail, readPassword })).code, 0);
    assert.equal((await runAdminCli(['reset-totp', '--username', 'chu.app'], { db: d, now: ctx.clock, mail, mfaKey: MFA_KEY })).code, 0);
    // sau reset-totp của chu.app, chu.app không còn TOTP => không cho tắt chu.duphong
    assert.equal((await run(ctx, 'disable', '--username', 'chu.duphong')).code, 1);
    assert.equal((await runAdminCli(['disable', '--username', 'chu.app'], { db: d, now: ctx.clock, mail })).code, 0);
    assert.equal((await runAdminCli(['revoke', '--username', 'chu.app', '--role', 'owner'], { db: d, now: ctx.clock, mail })).code, 0);
    assert.equal(mail.sent.length, 4);
    assert.match(mail.sent[0].subjectVi, /mật khẩu/i);
    assert.match(mail.sent[1].subjectVi, /TOTP/i);
    assert.match(mail.sent[2].subjectVi, /tắt/i);
    assert.match(mail.sent[3].subjectVi, /thu hồi/i);
  } finally {
    await ctx.close();
  }
});
