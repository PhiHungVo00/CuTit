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
    await app.register(adminStaffRoutes, {
      prefix: '/admin/v1', db, config: { AUTH_OTP_PEPPER: PEPPER }, clock, guard, adminCrypto: crypto,
      audit: { hashIp: () => 'test-ip-hash' }, adminAlerts: { notify: (...args) => notifications.push(args) }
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
