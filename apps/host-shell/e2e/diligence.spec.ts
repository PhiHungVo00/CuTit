import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';
import { solveLesson, VI } from './lesson-helpers';

const on = process.env.VITE_CHAT_ENABLED === 'true' && process.env.VITE_DILIGENCE_ENABLED === 'true' &&
  process.env.CHAT_ENABLED === 'true' && process.env.DILIGENCE_ENABLED === 'true';
const board = (page: Page) => page.getByRole('region', { name: 'Chuỗi cùng bạn' });
const button = (page: Page, name: string) => board(page).getByRole('button', { name, exact: true });
test.use({ actionTimeout: 10_000, navigationTimeout: 20_000 });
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
      for (const [name, page] of [['A', a], ['B', b]] as const) {
        page.on('response', r => {
          const path = new URL(r.url()).pathname;
          if (path.startsWith('/v1/diligence') && !path.includes('/avatar')) console.info(name, path, r.status());
        });
      }
      console.info('Connected synthetic learners');
      await a.setViewportSize({ width: 390, height: 844 });
      await b.setViewportSize({ width: 320, height: 640 });
      await a.goto('/ban-be');
      const quest = a.getByRole('region', { name: 'Bạn và Mai' });
      await expect(quest.getByRole('heading', { name: 'Bạn và Mai' })).toBeVisible();
      if (!on) { await expect(board(a)).toHaveCount(0); return; }
      await quest.screenshot({ path: info.outputPath('avatar-before.png') });
      const saveAvatar = async (page: Page, glasses: boolean) => {
        await page.goto('/ho-so/nhan-vat');
        if (glasses) {
          await page.locator('.chibi-avatar-tab').filter({ hasText: /^Phụ kiện$/ }).click();
          await page.getByRole('checkbox', { name: 'Kính tròn', exact: true }).check();
        } else {
          await page.locator('.chibi-avatar-option').filter({ hasText: /^Nữ$/ }).click();
        }
        const saved = page.waitForResponse(r => r.url().endsWith('/v1/me/avatar') && r.request().method() === 'PUT');
        await page.getByRole('button', { name: 'Lưu làm ảnh đại diện' }).click();
        expect((await saved).status()).toBe(204);
        await expect(page).toHaveURL(/\/ho-so$/);
        await expect(page.locator('.profile-identity').getByRole('status')).toHaveText('Đã lưu thay đổi ảnh đại diện.');
      };
      await saveAvatar(a, true);
      await saveAvatar(b, false);
      console.info('Both profile portraits saved');
      await a.goto('/ban-be');
      await expect(quest.locator('.avatar img')).toBeVisible();
      await quest.screenshot({ path: info.outputPath('avatar-friend-after.png') });
      await button(a, 'Mời cùng giữ chuỗi').click();
      await expect(board(a).getByText(/Chờ bạn đồng ý/)).toBeVisible();
      await b.goto('/ban-be');
      await expect(button(b, 'Đồng ý')).toBeVisible();
      await expect(board(b).getByText('1 lời mời mới', { exact: true })).toBeVisible();
      await expect(board(b).getByText(/xác nhận hôm nay/i)).toHaveCount(0);
      await expect(board(b).locator('li .avatar img')).toHaveCount(0);
      await board(b).screenshot({ path: info.outputPath('consent-390.png') });
      await button(b, 'Đồng ý').click();
      await expect(count(b)).toHaveText('0 ngày cùng học');
      expect(await board(b).getByText('1 lời mời mới', { exact: true }).count()).toBe(0);
      console.info('Invite accepted; shared count 0');
      await a.emulateMedia({ reducedMotion: 'reduce' });
      await b.emulateMedia({ reducedMotion: 'reduce' });
      const session = async (page: Page, verified: boolean) => {
        const proof = verified ? page.waitForResponse(
          r => r.url().endsWith('/v1/diligence/finish') && r.request().method() === 'POST', { timeout: 75_000 }
        ).catch(() => null) : Promise.resolve(null);
        await page.goto('/bai-hoc/u1l2'); // có đoạn nghe/nói không đưa vào bằng chứng chung
        const step = async () => {
          const title = await page.locator('#ct-ex-q').textContent({ timeout: 2_000 }).catch(() => '');
          console.info('Lesson step preview', title?.replace(/\s+/g, ' ').slice(0, 70));
        };
        await solveLesson(page, VI, new Map(), step);
        console.info('Lesson completed; waiting for proof:', verified);
        if (verified) {
          const response = await proof;
          expect(response, 'No Gateway finish response after the real lesson').toBeTruthy();
          if (!response) throw new Error('No Gateway finish response');
          expect(response.status(), await response.text()).toBe(200);
          expect(await response.json()).toEqual({ recorded: true });
        }
        return Number(await page.getByTestId('xp-count').textContent());
      };
      const xpFirst = await session(a, true);
      expect(xpFirst).toBeGreaterThan(0);
      await expect(count(b)).toHaveText('0 ngày cùng học');
      await expect(board(b).getByText('Hôm nay: Bạn ấy đã học', { exact: true })).toBeVisible({ timeout: 21_000 });
      await board(b).screenshot({ path: info.outputPath('verified-alone-320.png') });
      expect(await session(b, true)).toBe(xpFirst);
      await b.goto('/ban-be');
      await expect(count(b)).toHaveText('1 ngày cùng học');
      console.info('Both completed; shared count 1');
      await expect(board(b).locator('li .avatar img')).toHaveCount(1);
      await expect(board(b).getByText('Hôm nay: Cả hai đã học', { exact: true })).toBeVisible();
      const { violations } = await new AxeBuilder({ page: b }).include('section[aria-label="Chuỗi cùng bạn"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations).toEqual([]);
      await board(b).screenshot({ path: info.outputPath('verified-days-320.png') });
      await a.goto('/ban-be');
      await expect(count(a)).toHaveText('1 ngày cùng học');
      await expect(board(a).locator('li .avatar img')).toHaveCount(1);
      await board(a).screenshot({ path: info.outputPath('verified-test-390.png') });

      for (const locale of ['vi', 'en'] as const) {
        if (locale === 'en') {
          await b.goto('/cai-dat/ngon-ngu'); await b.getByRole('radio', { name: /English/ }).check(); await b.goto('/ban-be');
        }
        const panel = b.getByRole('region', { name: locale === 'vi' ? 'Chuỗi cùng bạn' : 'Friend Streak' });
        for (const width of [320, 390, 1440]) {
          await b.setViewportSize({ width, height: 840 });
          await expect(panel.locator('li .avatar img')).toHaveCount(1);
          expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        }
      }
      await b.goto('/cai-dat/ngon-ngu'); await b.getByRole('radio', { name: /Tiếng Việt/ }).check(); await b.goto('/ban-be');
      const imgs = board(b).locator('li .avatar img');
      await expect(imgs).toHaveCount(1);
      const old = (await imgs.first().getAttribute('src'))!;
      await mai.context.setOffline(true);
      await expect(imgs).toHaveCount(0);
      await mai.context.setOffline(false);
      await expect(imgs).toHaveCount(1);
      expect(await b.evaluate(async url => await fetch(url).then(() => false, () => true), old)).toBe(true);
      // Lan xóa ảnh từ phiên riêng. Mai vẫn mở thẻ: bỏ ảnh cũ, giữ chữ cái và chuỗi.
      await socialRequest('/v1/me/avatar', 'DELETE', lan.accessToken);
      await expect(imgs).toHaveCount(0, { timeout: 20_000 });
      await expect(count(b)).toHaveText('1 ngày cùng học');

      // Làm cùng bài khi đã có vé nhưng mất mạng trước khi hoàn tất.
      await b.emulateMedia({ reducedMotion: 'reduce' });
      const offlineFinishes: string[] = [];
      const observeFinish = (r: import('@playwright/test').Request) => {
        if (r.url().endsWith('/v1/diligence/finish')) offlineFinishes.push(r.method());
      };
      b.on('request', observeFinish);
      const ticket = b.waitForResponse(r => r.url().endsWith('/v1/diligence/start') && r.request().method() === 'POST', { timeout: 18_000 });
      await b.goto('/bai-hoc/u1l2');
      expect((await (await ticket).json())?.run).toBeTruthy();
      await mai.context.setOffline(true);
      await solveLesson(b, VI);
      expect(Number(await b.getByTestId('xp-count').textContent())).toBe(xpFirst);
      await mai.context.setOffline(false);
      await b.goto('/ban-be');
      await expect(count(b)).toHaveText('1 ngày cùng học');
      expect(offlineFinishes).toEqual([]);
      b.off('request', observeFinish);
      await button(a, 'Tùy chọn chuỗi với Mai').click();
      await button(a, 'Dừng và xóa chuỗi').click();
      await expect(count(a)).toHaveCount(0);
      // Không bấm Refresh ở B: kiểm tra tự thu hồi bảng và ảnh ở phiên kia.
      await expect(count(b)).toHaveCount(0, { timeout: 21_000 });
      await expect(imgs).toHaveCount(0);
      await expect(button(b, 'Mời cùng giữ chuỗi')).toBeVisible();
      const hits: string[] = [];
      b.on('request', r => { if (/\/v1\/diligence\/(start|finish)$/.test(r.url())) hits.push(r.url()); });
      expect(await session(b, false)).toBe(xpFirst);
      expect(hits).toEqual([]);
      await button(a, 'Mời cùng giữ chuỗi').click();
      await b.goto('/ban-be');
      await expect(board(b).getByText('1 lời mời mới', { exact: true })).toBeVisible();
      await button(b, 'Đồng ý').click();
      await expect(count(b)).toHaveText('0 ngày cùng học');
      await expect(board(b).getByText('1 lời mời mới', { exact: true })).toHaveCount(0);
      await expect(board(b).getByText('Hôm nay: Chưa ai xác nhận', { exact: true })).toBeVisible();
    } finally { await mai.context.close(); }
  } finally { await lan.context.close(); }
});
