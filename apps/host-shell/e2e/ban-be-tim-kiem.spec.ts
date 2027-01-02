import { expect, test } from '@playwright/test';
import { socialLearner } from './ban-be-helpers';

/** Một ô tìm bạn: người lạ chỉ hiện sau khi tự bật "tìm theo tên"; gõ không dấu vẫn ra. */
test('tìm bạn theo tên không dấu sau khi người kia bật công tắc', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'chỉ chạy ở pixel-7');
  const suffix = Date.now().toString(36).slice(-5);
  const hung = await socialLearner(browser, baseURL, `Phi Hùng ${suffix}`);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    await lan.page.goto('/ban-be/tim');
    const box = lan.page.getByLabel('Tìm bạn', { exact: true });
    await box.fill(`hung ${suffix}`);
    await expect(lan.page.getByText(/^Không thấy ai tên này/)).toBeVisible();

    await hung.page.goto('/ban-be/tim');
    await hung.page.getByText('Ai tìm được mình?').click();
    const allow = hung.page.getByRole('switch', { name: 'Cho người khác tìm mình theo tên' });
    await expect(allow).not.toBeChecked();
    await allow.click();
    await expect(allow).toBeChecked();
    await expect(allow).toBeEnabled();

    await box.fill(`hung ${suffix} `);
    await box.fill(`Hung ${suffix}`);
    const row = lan.page.getByRole('listitem').filter({ hasText: `Phi Hùng ${suffix}` });
    await row.getByRole('button', { name: 'Kết bạn', exact: true }).click();
    await expect(row.getByText('Đã gửi lời mời')).toBeVisible();
    if (process.env.ANH_TIM_BAN) await lan.page.screenshot({ path: process.env.ANH_TIM_BAN });
  } finally {
    await hung.context.close();
    await lan.context.close();
  }
});
