import test from 'node:test';
import assert from 'node:assert/strict';
import { AdminUserCreateResultSchema, AdminUserCreateSchema, AdminUserDeleteSchema } from '../dist/api/index.js';

test('contract quản trị người học dùng tài khoản mật khẩu, TOTP sáu số và phản hồi tối thiểu', () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const input = { username: '  Nguoi.Hoc  ', password: 'test-password' };
  assert.equal(AdminUserCreateSchema.parse(input).username, 'nguoi.hoc');
  assert.equal(AdminUserCreateSchema.safeParse({ ...input, role: 'owner' }).success, false);
  assert.equal(AdminUserDeleteSchema.safeParse({ code: '012345' }).success, true);
  assert.equal(AdminUserDeleteSchema.safeParse({ code: 123456 }).success, false);
  assert.equal(AdminUserDeleteSchema.safeParse({ code: '12345' }).success, false);
  assert.equal(AdminUserDeleteSchema.safeParse({ code: '123456', skipAudit: true }).success, false);
  assert.equal(AdminUserCreateResultSchema.safeParse({ id, backupCode: 'AAAA-BBBB', accessToken: 'secret' }).success, false);
});
