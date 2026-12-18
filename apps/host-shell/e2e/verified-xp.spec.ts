import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';
import { solveLesson, VI } from './lesson-helpers';

const on = process.env.VITE_CHAT_ENABLED === 'true' && process.env.VITE_DILIGENCE_ENABLED === 'true' &&
  process.env.CHAT_ENABLED === 'true' && process.env.DILIGENCE_ENABLED === 'true';
const region = (page: Page) => page.getByRole('region', { name: 'Chăm chỉ' });
const button = (page: Page, name: string) => region(page).getByRole('button', { name, exact: true });
const join = 'Tham gia cùng bạn bè';

test('Chăm chỉ: bạn bè đồng ý, học thật, đối chiếu XP và rút quyền', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'mở hai hồ sơ riêng ở 320 và 390');
  test.setTimeout(150_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      const a = lan.page, b = mai.page;
      await a.setViewportSize({ width: 390, height: 844 });
      await b.setViewportSize({ width: 320, height: 640 });
      await a.goto('/ban-be');
      await expect(a.getByRole('heading', { name: 'Bạn và Mai' })).toBeVisible();
      await a.getByRole('button', { name: 'Hủy kết bạn', exact: true }).first().scrollIntoViewIfNeeded();
      if (!on) {
        await expect(region(a)).toHaveCount(0);
        await a.screenshot({ path: info.outputPath('friends-before.png'), fullPage: true });
        await a.setViewportSize({ width: 1280, height: 900 });
        await a.screenshot({ path: info.outputPath('friends-before-1280.png'), fullPage: true, animations: 'disabled' });
        return;
      }
      await expect(button(a, join)).toBeVisible();
      await region(a).screenshot({ path: info.outputPath('consent-390.png') });
      await button(a, join).click();
      await expect(region(a).getByText(/Chưa có kết quả chung/)).toBeVisible();
      await b.goto('/ban-be');
      await button(b, join).click();
      await expect(region(b).getByText('0 XP', { exact: true })).toHaveCount(2);
      const finish = a.waitForResponse(r => r.url().endsWith('/v1/diligence/xp/finish') && r.request().method() === 'POST');
      await a.goto('/bai-hoc/u1l1');
      await solveLesson(a, VI);
      const proof = await finish;
      expect(proof.status(), await proof.text()).toBe(200);
      const { xp } = await proof.json();
      expect(xp).toBeGreaterThan(0);
      await expect(a.getByTestId('xp-count')).toHaveText(String(xp));
      await button(b, 'Cập nhật').click();
      await expect(region(b).getByText(xp + ' XP', { exact: true })).toBeVisible();
      await expect(region(b).getByRole('listitem').first()).toContainText('Lan');
      expect(await region(b).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      await region(b).screenshot({ path: info.outputPath('verified-xp-320.png') });
      await button(b, 'Chuỗi đã xác minh').click();
      await expect(region(b).getByText('1 ngày', { exact: true })).toBeVisible();
      await region(b).screenshot({ path: info.outputPath('verified-days-320.png') });
      const { violations } = await new AxeBuilder({ page: b }).include('section[aria-label="Chăm chỉ"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations).toEqual([]);
      await a.goto('/ban-be');
      await expect(region(a).getByText(xp + ' XP', { exact: true })).toBeVisible();
      await region(a).scrollIntoViewIfNeeded();
      await a.screenshot({ path: info.outputPath('friends-after.png'), fullPage: true });
      // Các bài vượt được chấm theo bộ câu hỏi chung; lần sau trả lời từ phản hồi thật lần đầu.
      await a.goto('/kiem-tra/u1');
      const memory = new Map<string, string>();
      let passed = false;
      for (let n = 0; n < 4 && !passed; n++) {
        const proof = a.waitForResponse(r => r.url().endsWith('/v1/diligence/xp/finish') && r.request().method() === 'POST');
        await a.getByRole('button', { name: n ? 'Thử lại' : 'Bắt đầu kiểm tra' }).click();
        await solveLesson(a, { ...VI, summary: /Kiểm tra vượt/ }, memory);
        const result = await proof;
        expect(result.status(), await result.text()).toBe(200);
        passed = /Bạn đã vượt unit/.test(await a.getByRole('status').filter({ hasText: /%/ }).innerText());
        expect((await result.json()).xp).toBe(passed ? 30 : 0);
      }
      expect(passed).toBe(true);
      await a.goto('/ban-be');
      await expect(region(a).getByText((xp + 30) + ' XP', { exact: true })).toBeVisible();
      await region(a).screenshot({ path: info.outputPath('verified-test-390.png') });
      await a.setViewportSize({ width: 1280, height: 900 });
      await region(a).screenshot({ path: info.outputPath('friends-after-1280.png'), animations: 'disabled' });
      await a.setViewportSize({ width: 390, height: 844 });
      await a.route('**/v1/diligence/xp/compare', route => route.fulfill({ status: 503, json: {} }));
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText(/Tạm dừng xếp hạng/)).toBeVisible();
      await expect(region(a).getByRole('listitem')).toHaveCount(0);
      await a.unroute('**/v1/diligence/xp/compare');
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText((xp + 30) + ' XP', { exact: true })).toBeVisible();
      await a.route('**/v1/diligence/xp/compare', route => route.fulfill({ status: 503, json: {} }));
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText(/Tạm dừng xếp hạng/)).toBeVisible();
      await button(a, 'Ngừng chia sẻ').click();
      await expect(button(a, join)).toBeVisible();
      await expect(region(b).getByText(/Chưa có kết quả chung/)).toBeVisible({ timeout: 22_000 });
      await expect(region(b).getByRole('listitem')).toHaveCount(0);
    } finally { await mai.context.close(); }
  } finally { await lan.context.close(); }
});

test('Thông báo quyền riêng tư đúng VI/EN; không tràn và chỉ hiện khi bật', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7');
  for (const uiLanguage of ['vi', 'en'] as const) {
    const context = await browser.newContext({ baseURL, locale: uiLanguage === 'vi' ? 'vi-VN' : 'en-US' });
    try {
      const page = await context.newPage();
      await page.addInitScript(lang => {
        localStorage.setItem('becutit.learner', JSON.stringify({
          version: 1, state: { seenLead: 1, profile: { onboarded: true, level: 1 }, preferences: { uiLanguage: lang } }
        }));
        localStorage.setItem('becutit.device', JSON.stringify({ version: 1, state: { reducedMotion: true, seenBubbleIntro: true } }));
      }, uiLanguage);
      await page.goto('/cai-dat/quyen-rieng-tu');
      await expect(page.getByRole('main')).toContainText(uiLanguage === 'vi' ? 'Bạn đã đồng ý gửi gì' : 'What you agreed to send');
      const text = page.getByText(uiLanguage === 'vi' ? 'Khi dùng Chuỗi cùng bạn và đã đồng ý gửi giọng nói,' :
        'When you use Friend Streak and have agreed to send your voice,', { exact: false });
      if (on) await expect(text).toBeVisible();
      else await expect(text).toHaveCount(0);
      for (const width of [320, 390, 1280]) {
        await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
        await page.evaluate(() => document.fonts.ready);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        if (on) expect(await text.evaluate(el => parseFloat(getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(12);
        if (width !== 320) await page.screenshot({ path: info.outputPath(`privacy-${uiLanguage}-${on ? 'after' : 'before'}-${width}.png`), fullPage: true, animations: 'disabled' });
      }
    } finally { await context.close(); }
  }
});
