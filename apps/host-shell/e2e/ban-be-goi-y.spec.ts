import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

const SHOTS = process.env.E2E_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `goi-y-${name}.png`), animations: 'disabled' });
}

/** Lan là bạn của Mai; Mai là bạn của Nam và Hoa; Tú đang mời Lan. Chụp hai màn kết bạn. */
test('kết bạn: lời mời đến và người có thể quen', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'một cỡ máy là đủ, cỡ 320 tự đặt khung');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(150_000);
  const people: Awaited<ReturnType<typeof socialLearner>>[] = [];
  const learner = async (name: string) => {
    const p = await socialLearner(browser, baseURL, name);
    people.push(p);
    return p;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    const nam = await learner('Nam');
    const hoa = await learner('Hoa');
    const tu = await learner('Tú');
    await connectLearners(lan, mai);
    await connectLearners(mai, nam);
    await connectLearners(mai, hoa);
    await socialRequest('/v1/friends/requests', 'POST', tu.accessToken, { handle: lan.handle });

    const { page } = lan;
    await page.goto('/ban-be');
    await expect(page.getByRole('region', { name: 'Bạn và Mai' })).toBeVisible({ timeout: 15_000 });
    await shot(page, '1-tab-ban-be');
    await page.goto('/ban-be/tim');
    await expect(page.getByLabel('Tên bạn (handle)')).toBeVisible({ timeout: 15_000 });
    await shot(page, '2-them-ban');
    await page.setViewportSize({ width: 320, height: 640 });
    await shot(page, '3-them-ban-320');
  } finally {
    await Promise.all(people.map((p) => p.context.close()));
  }
});
