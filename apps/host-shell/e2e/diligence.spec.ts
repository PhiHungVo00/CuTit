import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';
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
      const quest = a.getByRole('region', { name: 'Bạn và Mai' });
      await expect(quest.getByRole('heading', { name: 'Bạn và Mai' })).toBeVisible();
      const peerPhoto = quest.locator('.avatar img');
      await expect(peerPhoto).toHaveCount(0);
      await quest.screenshot({ path: info.outputPath('avatar-before.png') });
      const putSample = async (page: Page, token: string, color: string, letter: string) => {
        const image = await page.evaluate(({ color, letter }) => {
          const canvas = document.createElement('canvas');
          canvas.width = canvas.height = 160;
          const ctx = canvas.getContext('2d')!;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, 160, 160);
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 90px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(letter, 80, 84);
          return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
        }, { color, letter });
        await socialRequest('/v1/me/avatar', 'PUT', token, { image });
      };
      await putSample(a, lan.accessToken, '#496759', 'L');
      await putSample(b, mai.accessToken, '#985639', 'M');
      await a.reload();
      await expect(peerPhoto).toBeVisible();
      await expect(peerPhoto).toHaveJSProperty('complete', true);
      const old = (await peerPhoto.getAttribute('src'))!;
      await lan.context.setOffline(true);
      await expect(peerPhoto).toHaveCount(0);
      await lan.context.setOffline(false);
      await expect(peerPhoto).toBeVisible();
      await expect(peerPhoto).not.toHaveAttribute('src', old);
      expect(await a.evaluate(async url => await fetch(url).then(() => false, () => true), old)).toBe(true);
      await quest.screenshot({ path: info.outputPath('avatar-friend-after.png') });
      await a.getByRole('button', { name: 'Hủy kết bạn', exact: true }).first().scrollIntoViewIfNeeded();
      if (!on) {
        await expect(region(a)).toHaveCount(0);
        await a.screenshot({ path: info.outputPath('friends-before.png'), fullPage: true });
        return;
      }
      await expect(button(a, join)).toBeVisible();
      await region(a).screenshot({ path: info.outputPath('consent-390.png') });
      await button(a, join).click();
      await expect(region(a).getByText(/Chưa có kết quả chung/)).toBeVisible();
      await b.goto('/ban-be');
      await button(b, join).click();
      await expect(region(b).getByText('0 XP', { exact: true })).toHaveCount(2);
      const rankedPhotos = region(b).locator('.avatar-rank img');
      await expect(rankedPhotos).toHaveCount(2);
      await expect(rankedPhotos.nth(1)).toHaveJSProperty('complete', true);
      const finish = a.waitForResponse(r => r.url().endsWith('/v1/diligence/finish') && r.request().method() === 'POST');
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
      await expect(rankedPhotos).toHaveCount(2);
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
        const proof = a.waitForResponse(r => r.url().endsWith('/v1/diligence/finish') && r.request().method() === 'POST');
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
      await a.route('**/v1/diligence/compare', route => route.fulfill({ status: 503, json: {} }));
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText(/Tạm dừng xếp hạng/)).toBeVisible();
      await expect(region(a).getByRole('listitem')).toHaveCount(0);
      await a.unroute('**/v1/diligence/compare');
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText((xp + 30) + ' XP', { exact: true })).toBeVisible();
      await a.route('**/v1/diligence/compare', route => route.fulfill({ status: 503, json: {} }));
      await button(a, 'Cập nhật').click();
      await expect(region(a).getByText(/Tạm dừng xếp hạng/)).toBeVisible();
      await button(a, 'Ngừng chia sẻ').click();
      await expect(button(a, join)).toBeVisible();
      await expect(region(b).getByText(/Chưa có kết quả chung/)).toBeVisible({ timeout: 22_000 });
      await expect(region(b).getByRole('listitem')).toHaveCount(0);
      await expect(rankedPhotos).toHaveCount(0);
      const stillFriend = b.getByRole('region', { name: 'Bạn và Lan' });
      await expect(stillFriend.locator('.avatar img')).toBeVisible();
      await stillFriend.getByRole('button', { name: 'Hủy kết bạn', exact: true }).click();
      await stillFriend.getByRole('button', { name: 'Có, hủy kết bạn', exact: true }).click();
      await expect(stillFriend).toHaveCount(0);
    } finally { await mai.context.close(); }
  } finally { await lan.context.close(); }
});
