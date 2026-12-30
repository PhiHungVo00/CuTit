import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

/** #608: chặn rồi vào Cài đặt › Quyền riêng tư › Người đã chặn để bỏ chặn, sau đó kết bạn lại được. */
test('bỏ chặn người đã chặn từ Cài đặt', async ({ browser, baseURL }, info) => {
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      // userId nằm trong claim `sub` của token truy cập
      const maiId = (JSON.parse(Buffer.from(mai.accessToken.split('.')[1]!, 'base64url').toString()) as { sub: string }).sub;
      await socialRequest(`/v1/chat/blocks/${maiId}`, 'PUT', lan.accessToken);
      const { page } = lan;
      await page.setViewportSize(info.project.use.viewport!);
      await page.goto('/cai-dat/quyen-rieng-tu');
      const entry = page.getByRole('link', { name: 'Người đã chặn', exact: true });
      await expect(entry).toBeVisible();
      if (process.env.ANH_DIR) await page.screenshot({ path: `${process.env.ANH_DIR}/loi-vao-${info.project.name}.png` });
      await entry.click();
      await expect(page.getByRole('heading', { name: 'Người đã chặn', exact: true })).toBeVisible();
      await expect(page.getByRole('button', { name: 'Bỏ chặn Mai' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (process.env.ANH_DIR) await page.screenshot({ path: `${process.env.ANH_DIR}/da-chan-${info.project.name}.png` });
      await page.getByRole('button', { name: 'Bỏ chặn Mai' }).click();
      await expect(page.getByText('Đã bỏ chặn Mai.')).toBeVisible();
      await expect(page.getByText('Bạn chưa chặn ai.')).toBeVisible();
      if (process.env.ANH_DIR) await page.screenshot({ path: `${process.env.ANH_DIR}/da-bo-chan-${info.project.name}.png` });
      await page.reload();
      await expect(page.getByText('Bạn chưa chặn ai.')).toBeVisible();
      await connectLearners(lan, mai);
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});
