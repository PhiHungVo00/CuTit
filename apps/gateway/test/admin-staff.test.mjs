import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import * as OTPAuth from 'otpauth';
import { adminStaffRoutes } from '../dist/routes/admin/staff.js';
import { createDbProvider } from '../dist/db/client.js';
import { createAdminGuard } from '../dist/pipeline/adminHook.js';
import { adminAccountById } from '../dist/services/admin/accounts.js';
import { listAdminAudit } from '../dist/services/admin/audit.js';
import { AdminCrypto } from '../dist/services/admin/crypto.js';
import { inviteMatches } from '../dist/services/admin/invite.js';
import { adminRateKeys } from '../dist/services/admin/rateKeys.js';
import { adminKeyOf, createSession, isSessionActive, signAccess } from '../dist/services/admin/sessions.js';
import { confirmTotp, enrollTotp, getTotpRow } from '../dist/services/admin/totp.js';
import { verifyPassword } from '../dist/services/auth/password.js';
import { RateCounters } from '../dist/services/auth/rateCounter.js';
import { runAdminCli } from '../dist/scripts/admin-cli.js';

const MFA = '12'.repeat(32);
const PEPPER = 'p'.repeat(40);
const PASSWORD = 'tra-sua-va-banh-42';

test('staff: quyền owner, xác thực lại, thao tác nguyên tử, thu phiên và không lộ bí mật', async () => {
  const app = Fastify();
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  try {
    const d = await db.get();
    const crypto = new AdminCrypto(MFA);
    const key = adminKeyOf('test-jwt-key-0123456789abcdef');
    let now = new Date('2026-12-26T12:00:00Z');
    const clock = () => now;
    const guard = createAdminGuard({ db, clock, key }).requireAdmin;
    const cli = (...args) => runAdminCli(args, { db: d, now: clock, mfaKey: MFA, pepper: PEPPER, readPassword: async () => PASSWORD });
    const notifications = [];
    const rateLimited = [];
    await app.register(adminStaffRoutes, {
      prefix: '/admin/v1', db, config: { AUTH_OTP_PEPPER: PEPPER }, clock, guard, adminCrypto: crypto,
      audit: { hashIp: () => 'test-ip-hash', noteRateLimited: (...args) => rateLimited.push(args) },
      adminAlerts: { notify: (...args) => notifications.push(args) }
    });
    await app.ready();
    const endpoint = '/admin/v1/staff';
    const call = (token, action, body, id) => app.inject({
      method: action ? 'POST' : 'GET', url: id ? `${endpoint}/${id}` : endpoint,
      ...(token && { headers: { authorization: `Bearer ${token}` } }),
      ...(body && { payload: body })
    });
    const codeFor = (secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp: now.getTime() });
    const prepareSession = async (id) => {
      const { secret } = await enrollTotp(d, crypto, id, id);
      assert.ok(await confirmTotp(d, crypto, id, codeFor(secret), now));
      const { sessionId } = await createSession(d, id, now, {});
      return { secret, sessionId, token: await signAccess(key, id, sessionId, now) };
    };

    assert.equal((await cli('create', '--username', 'chu.app', '--role', 'owner')).code, 0);
    assert.equal((await cli('create', '--username', 'kiem.duyet', '--role', 'reviewer')).code, 0);
    const ownerList = await d.query.adminAccounts.findMany();
    const ownerId = ownerList.find((account) => account.username === 'chu.app').id;
    const reviewerId = ownerList.find((account) => account.username === 'kiem.duyet').id;
    const owner = await prepareSession(ownerId);
    const reviewer = await prepareSession(reviewerId);
    assert.equal((await call(null)).statusCode, 401);
    assert.equal((await call(reviewer.token)).statusCode, 403);
    assert.equal((await call(reviewer.token, true, { action: 'disable', code: '123456' }, ownerId)).statusCode, 403);
    assert.equal((await call(owner.token, true, { username: 'nhan.vien', role: 'support' })).statusCode, 400);
    assert.equal((await cli('disable', '--username', 'chu.app')).code, 1);
    assert.equal((await cli('revoke', '--username', 'chu.app', '--role', 'owner')).code, 1);

    const nextCode = () => {
      now = new Date(now.getTime() + 31_000);
      return codeFor(owner.secret);
    };
    const create = { username: 'nhan.vien', email: 'demo@example.test', role: 'support', code: nextCode() };
    const wrong = create.code === '123456' ? '999999' : '123456';
    const wrongProof = await call(owner.token, true, { ...create, code: wrong });
    assert.equal(wrongProof.statusCode, 403);
    assert.equal(wrongProof.json().error, 'totp_invalid');
    const response = await call(owner.token, true, create);
    assert.equal(response.statusCode, 201, response.body);
    assert.equal(response.headers['cache-control'], 'no-store');
    const staff = response.json();
    assert.ok(await inviteMatches(d, crypto, staff.id, staff.inviteCode, now));
    assert.ok(await verifyPassword((await adminAccountById(d, staff.id)).passwordHash, staff.temporaryPassword));
    assert.equal((await call(owner.token, true, { ...create, username: 'ten.khac' })).json().error, 'totp_invalid');
    const listed = await call(owner.token);
    assert.equal(listed.statusCode, 200);
    assert.deepEqual(listed.json().items.find((item) => item.id === staff.id), {
      id: staff.id, username: 'nhan.vien', email: 'demo@example.test', roles: ['support'], disabled: false,
      totpConfirmed: false, isSelf: false
    });
    assert.equal(listed.json().items.find((item) => item.id === ownerId).isSelf, true);

    const update = (id, input) => call(owner.token, true, { ...input, code: nextCode() }, id);
    assert.equal((await update(ownerId, { action: 'disable' })).json().error, 'staff_self_lock');
    assert.equal((await update(ownerId, { action: 'revoke', role: 'owner' })).json().error, 'staff_self_lock');
    assert.equal((await update(ownerId, { action: 'reset-totp' })).json().error, 'staff_self_lock');
    assert.equal((await update(reviewerId, { action: 'grant', role: 'editor' })).json().changed, true);
    assert.equal(await isSessionActive(d, reviewer.sessionId, reviewerId, now), false);
    const { sessionId: freshSession } = await createSession(d, reviewerId, now, {});
    assert.equal((await update(reviewerId, { action: 'revoke', role: 'editor' })).json().changed, true);
    assert.equal(await isSessionActive(d, freshSession, reviewerId, now), false);
    assert.equal((await update(staff.id, { action: 'disable' })).json().changed, true);
    assert.equal((await update(staff.id, { action: 'enable' })).json().changed, true);
    const counters = new RateCounters(PEPPER);
    await counters.hit(d, adminRateKeys.name('nhan.vien'), 60_000, now);
    assert.equal((await update(staff.id, { action: 'unlock' })).json().changed, true);
    assert.equal(await counters.count(d, adminRateKeys.name('nhan.vien'), now), 0);
    assert.equal((await update(staff.id, { action: 'set-password', password: 'khong-phai-mat-khau-cu-47' })).json().changed, true);
    assert.ok(await verifyPassword((await adminAccountById(d, staff.id)).passwordHash, 'khong-phai-mat-khau-cu-47'));
    const reset = await update(reviewerId, { action: 'reset-totp' });
    assert.equal(reset.statusCode, 200);
    assert.equal(await getTotpRow(d, reviewerId), null);
    assert.ok(await inviteMatches(d, crypto, reviewerId, reset.json().inviteCode, now));
    assert.deepEqual(notifications, [['role_granted', staff.id], ['role_granted', reviewerId]]);

    const audit = (await listAdminAudit(d)).filter((row) => row.actorKind === 'user');
    assert.deepEqual(audit.map((row) => row.action).sort(), [
      'account.create', 'account.disable', 'account.enable', 'account.enable', 'account.password',
      'auth.failed', 'auth.failed', 'role.grant', 'role.revoke', 'totp.reset'
    ]);
    assert.ok(audit.every((row) => row.actorUserId === ownerId));
    const retained = listed.body + JSON.stringify(audit);
    for (const secret of [staff.temporaryPassword, staff.inviteCode, reset.json().inviteCode, owner.secret, '$argon2id$']) {
      assert.ok(!retained.includes(secret));
    }

    // Hai thay đổi qua CLI cùng nhắm giữ lại một owner khác. Chỉ một thay đổi được phép.
    assert.equal((await cli('grant', '--username', 'kiem.duyet', '--role', 'owner')).code, 0);
    const concurrent = await Promise.all([
      cli('disable', '--username', 'chu.app'),
      cli('revoke', '--username', 'kiem.duyet', '--role', 'owner')
    ]);
    assert.deepEqual(concurrent.map((result) => result.code).sort(), [0, 1]);
  } finally {
    await app.close();
    await db.close();
  }
});

test('staff: bảo vệ owner khác (chỉ CLI reset-totp/set-password, gửi cảnh báo owner), không tính owner chưa TOTP, cảnh báo khi sai TOTP quá ngưỡng', async () => {
  const app = Fastify();
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  try {
    const d = await db.get();
    const crypto = new AdminCrypto(MFA);
    const key = adminKeyOf('test-jwt-key-0123456789abcdef');
    let now = new Date('2026-12-26T12:00:00Z');
    const clock = () => now;
    const guard = createAdminGuard({ db, clock, key }).requireAdmin;
    const cli = (...args) => runAdminCli(args, { db: d, now: clock, mfaKey: MFA, pepper: PEPPER, readPassword: async () => PASSWORD });
    const notifications = [];
    const rateLimited = [];
    await app.register(adminStaffRoutes, {
      prefix: '/admin/v1', db, config: { AUTH_OTP_PEPPER: PEPPER }, clock, guard, adminCrypto: crypto,
      audit: { hashIp: () => 'test-ip-hash', noteRateLimited: (...args) => rateLimited.push(args) },
      adminAlerts: { notify: (...args) => notifications.push(args) }
    });
    await app.ready();
    const call = (token, body, id, ip = '10.0.0.1') => app.inject({
      method: 'POST', url: `/admin/v1/staff/${id}`,
      remoteAddress: ip,
      headers: { authorization: `Bearer ${token}` },
      payload: body
    });
    const codeFor = (secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp: now.getTime() });
    const prepareSession = async (id) => {
      const { secret } = await enrollTotp(d, crypto, id, id);
      assert.ok(await confirmTotp(d, crypto, id, codeFor(secret), now));
      const { sessionId } = await createSession(d, id, now, {});
      return { secret, sessionId, token: await signAccess(key, id, sessionId, now) };
    };

    assert.equal((await cli('create', '--username', 'owner.a', '--role', 'owner')).code, 0);
    assert.equal((await cli('create', '--username', 'owner.b', '--role', 'owner')).code, 0);
    assert.equal((await cli('create', '--username', 'owner.c', '--role', 'owner')).code, 0);
    const accounts = await d.query.adminAccounts.findMany();
    const idOf = (u) => accounts.find((a) => a.username === u).id;
    const ownerAId = idOf('owner.a');
    const ownerBId = idOf('owner.b');
    const ownerCId = idOf('owner.c');
    const ownerA = await prepareSession(ownerAId);
    const nextA = () => { now = new Date(now.getTime() + 31_000); return codeFor(ownerA.secret); };

    // owner.b và owner.c CHƯA xác nhận TOTP => không được tính là owner dùng được khác để tắt/thu owner.a
    assert.equal((await call(ownerA.token, { action: 'disable', code: nextA() }, ownerAId)).json().error, 'staff_self_lock');
    assert.equal((await cli('disable', '--username', 'owner.a')).code, 1);
    assert.equal((await cli('revoke', '--username', 'owner.a', '--role', 'owner')).code, 1);

    // Xác nhận TOTP cho owner.b => owner.b là owner dùng được thứ hai
    const ownerB = await prepareSession(ownerBId);

    // Qua web API: owner.a KHÔNG được reset-totp / set-password lên owner.b
    const hashBefore = (await adminAccountById(d, ownerBId)).passwordHash;
    const resReset = await call(ownerA.token, { action: 'reset-totp', code: nextA() }, ownerBId);
    assert.equal(resReset.statusCode, 403);
    assert.equal(resReset.json().error, 'staff_owner_cli_only');
    assert.equal(resReset.json().inviteCode, undefined);
    assert.ok(await getTotpRow(d, ownerBId));

    const resPw = await call(ownerA.token, { action: 'set-password', password: 'mat-khau-moi-cua-chu-99', code: nextA() }, ownerBId);
    assert.equal(resPw.statusCode, 403);
    assert.equal(resPw.json().error, 'staff_owner_cli_only');
    assert.equal((await adminAccountById(d, ownerBId)).passwordHash, hashBefore);

    // owner.a TỰ đổi mật khẩu của mình qua web vẫn được và gửi cảnh báo password_changed
    const resSelfPw = await call(ownerA.token, { action: 'set-password', password: 'mat-khau-rieng-moi-99', code: nextA() }, ownerAId);
    assert.equal(resSelfPw.statusCode, 200);
    assert.deepEqual(notifications.at(-1), ['password_changed', ownerAId]);

    // Tạo phiên mới cho owner.a (set-password đã đóng phiên cũ)
    const { sessionId: freshSid } = await createSession(d, ownerAId, now, {});
    const freshToken = await signAccess(key, ownerAId, freshSid, now);

    // Qua web API: owner.a KHÔNG được disable hoặc revoke vai trò owner của owner.b (phải qua CLI)
    const resDisable = await call(freshToken, { action: 'disable', code: nextA() }, ownerBId);
    assert.equal(resDisable.statusCode, 403);
    assert.equal(resDisable.json().error, 'staff_owner_cli_only');

    const resRevoke = await call(freshToken, { action: 'revoke', role: 'owner', code: nextA() }, ownerBId);
    assert.equal(resRevoke.statusCode, 403);
    assert.equal(resRevoke.json().error, 'staff_owner_cli_only');

    // Qua CLI vẫn disable và revoke owner.b được (vì còn owner.a đã xác nhận TOTP)
    assert.equal((await cli('disable', '--username', 'owner.b')).code, 0);
    assert.equal((await cli('revoke', '--username', 'owner.b', '--role', 'owner')).code, 0);

    // Sai TOTP 6 lần từ cùng IP => lần 6 trả 429, ghi audit rate_limited, gọi totp_failures đúng 1 lần và noteRateLimited
    notifications.length = 0;
    const wrongCode = () => {
      const real = nextA();
      return real === '111111' ? '222222' : '111111';
    };
    for (let i = 0; i < 5; i++) {
      const r = await call(freshToken, { action: 'disable', code: wrongCode() }, ownerCId, '198.51.100.7');
      assert.equal(r.statusCode, 403);
      assert.equal(r.json().error, 'totp_invalid');
    }
    assert.equal(notifications.length, 0);
    const blocked6 = await call(freshToken, { action: 'disable', code: wrongCode() }, ownerCId, '198.51.100.7');
    assert.equal(blocked6.statusCode, 429);
    assert.equal(blocked6.json().error, 'rate_limited');
    assert.deepEqual(notifications, [['totp_failures', ownerAId]]);
    assert.equal(rateLimited.length, 1);

    // Lần 7 không gửi cảnh báo totp_failures trùng
    const blocked7 = await call(freshToken, { action: 'disable', code: wrongCode() }, ownerCId, '198.51.100.7');
    assert.equal(blocked7.statusCode, 429);
    assert.deepEqual(notifications, [['totp_failures', ownerAId]]);
    assert.equal(rateLimited.length, 2);

    const rateAudit = (await listAdminAudit(d)).filter((row) => row.action === 'auth.failed' && row.meta?.reason === 'rate_limited');
    assert.equal(rateAudit.length, 1);
    assert.equal(rateAudit[0].meta.stage, 'staff_totp');

    // Giới hạn theo IP cũng chặn một owner khác dùng cùng IP
    const ownerC = await prepareSession(ownerCId);
    const ipBlocked = await call(ownerC.token, { action: 'disable', code: codeFor(ownerC.secret) }, ownerAId, '198.51.100.7');
    assert.equal(ipBlocked.statusCode, 429);
    assert.equal(ipBlocked.json().error, 'rate_limited');
    // ownerC có IP khác vẫn bị từ chối vì ownerA chưa có owner thay thế hợp lệ sau khi ownerB bị thu quyền
    assert.equal((await cli('disable', '--username', 'owner.a')).code, 0);
    void ownerB;
  } finally {
    await app.close();
    await db.close();
  }
});

test('staff: xóa nhân viên kèm TOTP, chặn tự xóa hoặc xóa owner khác, giữ nguyên nhật ký quản trị', async () => {
  const app = Fastify();
  const db = createDbProvider({ PGLITE_DIR: 'memory://' });
  try {
    const d = await db.get();
    const crypto = new AdminCrypto(MFA);
    const key = adminKeyOf('test-jwt-key-0123456789abcdef');
    let now = new Date('2026-12-26T12:00:00Z');
    const clock = () => now;
    const guard = createAdminGuard({ db, clock, key }).requireAdmin;
    const cli = (...args) => runAdminCli(args, { db: d, now: clock, mfaKey: MFA, pepper: PEPPER, readPassword: async () => PASSWORD });
    await app.register(adminStaffRoutes, {
      prefix: '/admin/v1', db, config: { AUTH_OTP_PEPPER: PEPPER }, clock, guard, adminCrypto: crypto,
      audit: { hashIp: () => 'test-ip-hash', noteRateLimited: () => undefined },
      adminAlerts: { notify: () => undefined }
    });
    await app.ready();
    const codeFor = (secret) => new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret) }).generate({ timestamp: now.getTime() });
    const prepareSession = async (id) => {
      const { secret } = await enrollTotp(d, crypto, id, id);
      assert.ok(await confirmTotp(d, crypto, id, codeFor(secret), now));
      const { sessionId } = await createSession(d, id, now, {});
      return { secret, sessionId, token: await signAccess(key, id, sessionId, now) };
    };
    const remove = (token, id, code) => app.inject({
      method: 'DELETE', url: `/admin/v1/staff/${id}`,
      headers: token ? { authorization: `Bearer ${token}` } : {},
      payload: { code }
    });

    assert.equal((await cli('create', '--username', 'owner.one', '--role', 'owner')).code, 0);
    assert.equal((await cli('create', '--username', 'owner.two', '--role', 'owner')).code, 0);
    assert.equal((await cli('create', '--username', 'staff.del', '--role', 'support')).code, 0);
    const list = await d.query.adminAccounts.findMany();
    const idOf = (u) => list.find((a) => a.username === u).id;
    const ownerOneId = idOf('owner.one');
    const ownerTwoId = idOf('owner.two');
    const staffDelId = idOf('staff.del');
    const ownerOne = await prepareSession(ownerOneId);
    const staffDel = await prepareSession(staffDelId);
    const nextCode = () => {
      now = new Date(now.getTime() + 31_000);
      return codeFor(ownerOne.secret);
    };

    assert.equal((await remove(null, staffDelId, '123456')).statusCode, 401);
    assert.equal((await remove(staffDel.token, ownerOneId, '123456')).statusCode, 403);

    const valid = nextCode();
    const wrong = valid === '111111' ? '222222' : '111111';
    assert.equal((await remove(ownerOne.token, staffDelId, wrong)).json().error, 'totp_invalid');

    const selfDel = await remove(ownerOne.token, ownerOneId, nextCode());
    assert.equal(selfDel.statusCode, 409);
    assert.equal(selfDel.json().error, 'staff_self_delete');

    const otherOwnerDel = await remove(ownerOne.token, ownerTwoId, nextCode());
    assert.equal(otherOwnerDel.statusCode, 403);
    assert.equal(otherOwnerDel.json().error, 'staff_owner_cli_only');

    const missing = await remove(ownerOne.token, '00000000-0000-4000-8000-000000000000', nextCode());
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error, 'staff_not_found');

    const okDel = await remove(ownerOne.token, staffDelId, nextCode());
    assert.equal(okDel.statusCode, 200, okDel.body);
    assert.deepEqual(okDel.json(), { id: staffDelId, deleted: true });
    assert.equal(await adminAccountById(d, staffDelId), null);
    assert.equal(await isSessionActive(d, staffDel.sessionId, staffDelId, now), false);

    const delLogs = (await listAdminAudit(d)).filter((row) => row.action === 'account.delete');
    assert.equal(delLogs.length, 1);
    assert.equal(delLogs[0].actorUserId, ownerOneId);
    assert.equal(delLogs[0].targetId, staffDelId);
    assert.deepEqual(delLogs[0].meta, { username: 'staff.del', hadTotp: true });
  } finally {
    await app.close();
    await db.close();
  }
});
