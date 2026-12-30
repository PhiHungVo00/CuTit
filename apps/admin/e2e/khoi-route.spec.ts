import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
// @ts-expect-error Fixture Node của Gateway được viết bằng JavaScript và không phát hành kiểu.
import { createAdmin, enrollFully, makeAdminApp } from '../../gateway/test/admin-helpers.mjs';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';

test('chủ app mở số liệu, việc nền, nhân viên và thông báo với Gateway thật', async ({ page, context }) => {
  const origin = `http://localhost:${ADMIN_PORT}`;
  const gateway = `http://localhost:${GATEWAY_PORT}`;
  const storage = await mkdtemp(join(tmpdir(), 'cutit-admin-khoi-'));
  try {
    const fixture = await makeAdminApp({
      ADMIN_ORIGIN: origin,
      CORS_ORIGIN: origin,
      BLOB_DIR: join(storage, 'blobs'),
      MEDIA_DIR: join(storage, 'media'),
      TTS_AUDIO_DIR: join(storage, 'audio')
    });
    try {
      const account = await createAdmin(fixture, 'chu.khoi.thu');
      const session = await enrollFully(fixture, account.username, { headers: { origin } });
      const cookie = session.cookie;
      if (!cookie) throw new Error('Gateway không cấp cookie quản trị cho phiên thử.');
      await context.addCookies([{
        name: 'admin_refresh', value: cookie.slice('admin_refresh='.length),
        domain: 'localhost', path: '/admin/v1/auth', httpOnly: true, sameSite: 'Strict'
      }]);
      await fixture.app.listen({ host: 'localhost', port: GATEWAY_PORT });

      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await page.goto(origin);
      await page.getByRole('button', { name: 'Bỏ qua', exact: true }).click();

      const views = [
        { id: 'metrics', endpoint: '/metrics', content: page.locator('#metrics-users-h') },
        { id: 'jobs', endpoint: '/jobs', content: page.getByText('Không có việc nền nào khớp bộ lọc.', { exact: true }) },
        { id: 'staff', endpoint: '/staff', content: page.locator('.staff-list').getByText(account.username, { exact: true }) },
        { id: 'broadcasts', endpoint: '/broadcasts', content: page.getByRole('region', { name: 'Số liệu gộp' }) }
      ];
      for (const { id: view, endpoint, content } of views) {
        await test.step(`Mở mục ${view}`, async () => {
          const nav = page.locator(`[data-admin-guide="nav-${view}"]`);
          const [response] = await Promise.all([
            page.waitForResponse((res) => res.request().method() === 'GET' &&
              new URL(res.url()).origin === gateway && new URL(res.url()).pathname === `/admin/v1${endpoint}`),
            nav.click()
          ]);
          expect(response.ok()).toBe(true);
          await expect(nav).toHaveAttribute('aria-current', 'page');
          await expect(content).toBeVisible();
          await expect(page.locator('main').getByRole('alert')).toHaveCount(0);
          expect(errors).toEqual([]);
        });
      }
    } finally {
      await fixture.close();
    }
  } finally {
    await rm(storage, { recursive: true, force: true });
  }
});
