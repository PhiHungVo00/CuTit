import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyAppVersionOverrides, buildAppVersionsAdmin } from '../dist/services/appVersion/store.js';
import { buildAllowed } from '../dist/services/realtime/auth.js';
import { bearer, createAdmin, enrollFully, makeAdminApp, registerUser } from './admin-helpers.mjs';

const appChannel = (over = {}) => ({
  latestBuild: 10,
  latestVersion: '1.2.0',
  minBuild: 2,
  minBuildEnforceAt: null,
  notes: null,
  downloadUrl: null,
  apkFile: null,
  ...over
});

const makeVersions = (over = {}) => ({
  web: appChannel(),
  play: appChannel({ latestBuild: 8, latestVersion: '1.1.0', minBuild: 1 }),
  apk: appChannel({ latestBuild: 8, latestVersion: '1.1.0', minBuild: 1 }),
  ...over
});

test('quản trị ép cập nhật kênh rn qua Gateway thật (có/thiếu rn, kiểm khoảng, 426, WS, nhật ký, xóa ghi đè cũ)', { timeout: 90_000 }, async (t) => {
  const tempDir = mkdtempSync(join(tmpdir(), 'admin-rn-'));
  const appVersionsFile = join(tempDir, 'app-versions.json');
  const farFuture = new Date(Date.now() + 24 * 3_600_000).toISOString();

  // Bắt đầu với tệp cũ chưa có khóa rn
  writeFileSync(appVersionsFile, JSON.stringify(makeVersions()));

  const ctx = await makeAdminApp({
    RATE_LIMIT_PER_MINUTE: '1000',
    APP_VERSIONS_FILE: appVersionsFile,
    APP_VERSIONS_TTL_MS: '0'
  });
  t.after(async () => {
    await ctx.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  await createAdmin(ctx, 'chu.rn');
  await createAdmin(ctx, 'nv.support', 'support');
  const { accessToken: owner } = await enrollFully(ctx, 'chu.rn');
  const { accessToken: support } = await enrollFully(ctx, 'nv.support');
  const learner = await registerUser(ctx, 'hoc.rn');

  const req = (method, url, token, payload, headers = {}) =>
    ctx.app.inject({ method, url, payload, headers: { ...(token ? bearer(token) : {}), ...headers } });
  const getSettings = () => req('GET', '/admin/v1/settings', owner);
  const putSettings = (payload, token = owner) => req('PUT', '/admin/v1/settings', token, payload);
  const versionOf = async (channel, build) => {
    const res = await req('GET', `/v1/app/version?channel=${channel}&build=${build}`);
    assert.equal(res.statusCode, 200, res.body);
    return res.json();
  };
  const quotaWith = (channel, build) =>
    req('GET', '/v1/quota', learner.appAccessToken, undefined, { 'x-app-channel': channel, 'x-app-build': String(build) });

  // 1. Khi app-versions.json chưa có rn: ẩn rn khỏi file/effective, không cho đặt minBuild/notes mới, web/play/apk vẫn hoạt động
  const initial = (await getSettings()).json();
  assert.equal(initial.appVersions.file.rn, undefined);
  assert.equal(initial.appVersions.effective.rn, undefined);
  for (const bad of [
    { appVersions: { rn: { minBuild: 0 } } },
    { appVersions: { rn: { minBuild: 5 } } },
    { appVersions: { rn: { notes: { vi: 'Thử', en: 'Test' } } } }
  ]) {
    const res = await putSettings(bad);
    assert.equal(res.statusCode, 400, res.body);
    assert.equal(res.json().error, 'invalid_request');
  }
  const webOk = await putSettings({ appVersions: { web: { minBuild: 3 } } });
  assert.equal(webOk.statusCode, 200, webOk.body);
  assert.equal(webOk.json().appVersions.effective.web.minBuild, 3);
  await putSettings({ appVersions: { web: { minBuild: null } } });

  // 2. Khi app-versions.json có rn (đang ân hạn tương lai)
  writeFileSync(appVersionsFile, JSON.stringify(makeVersions({
    rn: appChannel({
      latestBuild: 1002000,
      latestVersion: '1.2.0',
      minBuild: 1001000,
      minBuildEnforceAt: farFuture,
      notes: { vi: 'Ghi chú RN gốc', en: 'Original RN note' }
    })
  })));

  const withRn = (await getSettings()).json();
  assert.deepEqual(withRn.appVersions.file.rn, {
    latestBuild: 1002000,
    latestVersion: '1.2.0',
    minBuild: 1001000,
    notes: { vi: 'Ghi chú RN gốc', en: 'Original RN note' }
  });

  // Phân quyền và kiểm khoảng/ghi chú
  assert.equal((await putSettings({ appVersions: { rn: { minBuild: 1001500 } } }, support)).statusCode, 403);
  for (const bad of [
    { appVersions: { rn: { minBuild: 1000999 } } },
    { appVersions: { rn: { minBuild: 1002001 } } },
    { appVersions: { rn: { notes: { vi: 'Thiếu en' } } } }
  ]) {
    assert.equal((await putSettings(bad)).statusCode, 400);
  }

  // Trước khi ép: ân hạn nên /v1/quota qua
  assert.equal((await quotaWith('rn', 1000500)).statusCode, 200);

  // Ép cập nhật rn ngay + đổi ghi chú vi/en
  const note = { vi: 'Cập nhật app React Native gấp', en: 'Please update React Native app now' };
  const updated = await putSettings({ appVersions: { rn: { minBuild: 1001500, notes: note } } });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().appVersions.effective.rn.minBuild, 1001500);
  assert.deepEqual(updated.json().appVersions.effective.rn.notes, note);

  const rnInfo = await versionOf('rn', 1001400);
  assert.equal(rnInfo.minBuild, 1001500);
  assert.equal(rnInfo.status, 'update_required');
  assert.deepEqual(rnInfo.notes, note);

  const blocked = await quotaWith('rn', 1001400);
  assert.equal(blocked.statusCode, 426);
  assert.deepEqual(blocked.json(), { error: 'app_update_required', minBuild: 1001500, channel: 'rn' });
  assert.equal((await quotaWith('rn', 1001500)).statusCode, 200);
  // Kênh apk không bị ảnh hưởng
  assert.equal((await quotaWith('apk', 2)).statusCode, 200);

  // Nhật ký ghi settings.update cho rn
  const audit = (await req('GET', '/admin/v1/audit', owner)).json().items;
  assert.ok(audit.some(({ action, meta }) => action === 'settings.update' && meta.appVersions?.rn?.minBuild === 1001500));

  // Kiểm kẹp minBuild và WS buildAllowed ở mức unit
  const rawFile = makeVersions({
    rn: appChannel({ latestBuild: 10, latestVersion: '1.2.0', minBuild: 2, minBuildEnforceAt: farFuture })
  });
  const effStore = { get: () => applyAppVersionOverrides(rawFile, { rn: { minBuild: 6 } }) };
  assert.equal(buildAllowed(effStore, 5, 'rn', Date.now()), false);
  assert.equal(buildAllowed(effStore, 6, 'rn', Date.now()), true);
  assert.equal(applyAppVersionOverrides(rawFile, { rn: { minBuild: 99 } }).rn.minBuild, 10);
  assert.equal(applyAppVersionOverrides(rawFile, { rn: { minBuild: 1 } }).rn.minBuild, 2);

  // 3. Nếu tệp tạm gỡ khóa rn khi DB vẫn còn overrides.rn: không sập, không chặn ai, cho phép xóa ghi đè cũ
  writeFileSync(appVersionsFile, JSON.stringify(makeVersions()));
  const withoutRnAgain = (await getSettings()).json();
  assert.equal(withoutRnAgain.appVersions.file.rn, undefined);
  assert.equal(withoutRnAgain.appVersions.effective.rn, undefined);
  assert.equal(withoutRnAgain.appVersions.overrides.rn?.minBuild, 1001500);
  assert.equal((await quotaWith('rn', 1)).statusCode, 200);
  assert.equal((await versionOf('rn', 1)).status, 'up_to_date');
  assert.equal(buildAppVersionsAdmin(makeVersions(), { rn: { minBuild: 5 } }).file.rn, undefined);

  const cleared = await putSettings({ appVersions: { rn: { minBuild: null, notes: null } } });
  assert.equal(cleared.statusCode, 200, cleared.body);
  assert.equal(cleared.json().appVersions.overrides.rn, undefined);
});
