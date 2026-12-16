import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';
import { solveLesson, VI } from './lesson-helpers';

const on = process.env.VITE_CHAT_ENABLED === 'true' && process.env.VITE_DILIGENCE_ENABLED === 'true' &&
  process.env.CHAT_ENABLED === 'true' && process.env.DILIGENCE_ENABLED === 'true';
const board = (page: Page) => page.getByRole('region', { name: 'Chuỗi cùng bạn' });
const button = (page: Page, name: string) => board(page).getByRole('button', { name, exact: true });
const count = (page: Page) => board(page).getByTestId('paired-streak-days');

test('hai bạn giữ một chuỗi chung từ bài thật, không đổi XP cá nhân', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'kiểm hai hồ sơ và nhiều kích thước trong cùng ca');
  test.setTimeout(210_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      const a = lan.page, b = mai.page;
      await a.setViewportSize({ width: 390, height: 844 });
      await b.setViewportSize({ width: 320, height: 640 });
      await a.goto('/ban-be');
      const quest = a.getByRole('region', { name: 'Bạn và Mai' });
      await expect(quest.getByRole('heading', { name: 'Bạn và Mai' })).toBeVisible();
      if (!on) { await expect(board(a)).toHaveCount(0); return; }
      await quest.screenshot({ path: info.outputPath('avatar-before.png') });
      const saveAvatar = async (page: Page, glasses: boolean) => {
        await page.goto('/ho-so/nhan-vat');
        if (glasses) await page.getByRole('checkbox', { name: 'Kính tròn' }).check();
        const saved = page.waitForResponse(r => r.url().endsWith('/v1/me/avatar') && r.request().method() === 'PUT');
        await page.getByRole('button', { name: 'Lưu làm ảnh đại diện' }).click();
        expect((await saved).status()).toBe(204);
        await expect(page).toHaveURL(/\/ho-so$/);
      };
      await saveAvatar(a, true);
      await saveAvatar(b, false);
      await a.goto('/ban-be');
      await expect(quest.locator('.avatar img')).toBeVisible();
      await quest.screenshot({ path: info.outputPath('avatar-friend-after.png') });
      await button(a, 'Mời cùng giữ chuỗi').click();
      await expect(board(a).getByText(/Chờ bạn đồng ý/)).toBeVisible();
      await b.goto('/ban-be');
      await expect(button(b, 'Đồng ý')).toBeVisible();
      await expect(board(b).getByText(/xác nhận hôm nay/i)).toHaveCount(0);
      await expect(board(b).locator('li .avatar img')).toHaveCount(0);
      await board(b).screenshot({ path: info.outputPath('consent-390.png') });
      await button(b, 'Đồng ý').click();
      await expect(count(b)).toHaveText('0 ngày cùng học');
      await a.emulateMedia({ reducedMotion: 'reduce' });
      await b.emulateMedia({ reducedMotion: 'reduce' });
      const session = async (page: Page, verified: boolean) => {
        const proof = verified ? page.waitForResponse(r => r.url().endsWith('/v1/diligence/finish') && r.request().method() === 'POST') : null;
        await page.goto('/bai-hoc/u1l2'); // bài thường có cả đoạn không chấm trong chuỗi chung
        await solveLesson(page, VI);
        if (proof) {
          const response = await proof;
          expect(response.status(), await response.text()).toBe(200);
          expect(await response.json()).toEqual({ recorded: true });
        }
        return Number(await page.getByTestId('xp-count').textContent());
      };
      const xpFirst = await session(a, true);
      expect(xpFirst).toBeGreaterThan(0);
      await button(b, 'Cập nhật').click();
      await expect(count(b)).toHaveText('0 ngày cùng học');
      await expect(board(b).getByText('Đã xác nhận hôm nay', { exact: true })).toHaveCount(1);
      await expect(board(b).getByText('Chưa xác nhận hôm nay', { exact: true })).toHaveCount(1);
      await board(b).screenshot({ path: info.outputPath('verified-alone-320.png') });
      expect(await session(b, true)).toBe(xpFirst);
      await b.goto('/ban-be');
      await expect(count(b)).toHaveText('1 ngày cùng học');
      await expect(board(b).locator('li .avatar img')).toHaveCount(2);
      await expect(board(b).getByText('Đã xác nhận hôm nay', { exact: true })).toHaveCount(2);
      const { violations } = await new AxeBuilder({ page: b }).include('section[aria-label="Chuỗi cùng bạn"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations).toEqual([]);
      await board(b).screenshot({ path: info.outputPath('verified-days-320.png') });
      await a.goto('/ban-be');
      await expect(count(a)).toHaveText('1 ngày cùng học');
      await expect(board(a).locator('li .avatar img')).toHaveCount(2);
      await board(a).screenshot({ path: info.outputPath('verified-test-390.png') });

      for (const locale of ['vi', 'en'] as const) {
        if (locale === 'en') {
          await b.goto('/cai-dat/ngon-ngu'); await b.getByRole('radio', { name: /English/ }).check(); await b.goto('/ban-be');
        }
        const panel = b.getByRole('region', { name: locale === 'vi' ? 'Chuỗi cùng bạn' : 'Friend Streak' });
        for (const width of [320, 390, 1440]) {
          await b.setViewportSize({ width, height: 840 });
          await expect(panel.locator('li .avatar img')).toHaveCount(2);
          expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        }
      }
      await b.goto('/cai-dat/ngon-ngu'); await b.getByRole('radio', { name: /Tiếng Việt/ }).check(); await b.goto('/ban-be');
      const imgs = board(b).locator('li .avatar img');
      await expect(imgs).toHaveCount(2);
      const old = (await imgs.first().getAttribute('src'))!;
      await mai.context.setOffline(true);
      await expect(imgs).toHaveCount(0);
      await mai.context.setOffline(false);
      await expect(imgs).toHaveCount(2);
      expect(await b.evaluate(async url => await fetch(url).then(() => false, () => true), old)).toBe(true);
      await button(a, 'Dừng chuỗi chung').click();
      await button(a, 'Dừng và xóa chuỗi').click();
      await expect(count(a)).toHaveCount(0);
      await button(b, 'Cập nhật').click();
      await expect(count(b)).toHaveCount(0);
      await expect(imgs).toHaveCount(0);
      await expect(button(b, 'Mời cùng giữ chuỗi')).toBeVisible();
      const hits: string[] = [];
      b.on('request', r => { if (/\/v1\/diligence\/(start|finish)$/.test(r.url())) hits.push(r.url()); });
      expect(await session(b, false)).toBe(xpFirst);
      expect(hits).toEqual([]);
    } finally { await mai.context.close(); }
  } finally { await lan.context.close(); }
});
