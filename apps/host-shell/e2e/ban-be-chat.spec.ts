import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { connectLearners, sendChatText, socialLearner } from './ban-be-helpers';

test('người học chưa đủ 18 tuổi vẫn vào lộ trình sau khi khai tuổi ở Tin nhắn', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'luồng chat chạy ở Pixel 7');
  const { page, context } = await socialLearner(browser, baseURL, 'Người học mới', { declareAge: false });
  try {
    await page.goto('/tin-nhan');
    await page.getByLabel('Năm sinh').selectOption(String(new Date().getFullYear() - 15));
    await page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(page.getByText('Tính năng này dành cho người từ 18 tuổi')).toBeVisible();
    await expect(page.getByText('Bạn vẫn học bài, luyện nói và làm nhiệm vụ như bình thường.')).toBeVisible();
    await page.reload();
    await expect(page.getByText('Tính năng này dành cho người từ 18 tuổi')).toBeVisible();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Lộ trình A1', exact: true })).toBeVisible();
  } finally {
    await context.close();
  }
});

test('hai bạn trưởng thành mở chat từ màn Bạn bè và nhận tin ngoại tuyến theo thứ tự', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'luồng chat chạy ở Pixel 7');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  test.setTimeout(90_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      await lan.page.goto('/ban-be');
      await lan.page.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
      await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
      await sendChatText(lan.page, 'Chào Mai, học cùng nhé');

      await mai.page.goto(lan.page.url());
      await expect(mai.page.getByText('Chào Mai, học cùng nhé', { exact: true })).toBeVisible();
      await sendChatText(mai.page, 'Ừ, bắt đầu thôi');
      await expect(lan.page.getByText('Ừ, bắt đầu thôi', { exact: true })).toBeVisible();

      await lan.context.setOffline(true);
      await expect(lan.page.getByText('Bạn đang ngoại tuyến. Tin sẽ gửi khi có mạng.')).toBeVisible();
      const queued = ['Câu ôn tập số 1', 'Câu ôn tập số 2', 'Câu ôn tập số 3'];
      const composer = lan.page.getByRole('textbox', { name: 'Nhập tin nhắn…' });
      for (const text of queued) {
        await composer.fill(text);
        await composer.press('Enter');
        await expect(lan.page.getByText(text, { exact: true })).toBeVisible();
      }
      await expect(mai.page.getByText(/^Câu ôn tập số [123]$/)).toHaveCount(0);
      await lan.context.setOffline(false);
      await expect(mai.page.getByText(/^Câu ôn tập số [123]$/)).toHaveText(queued);
      await mai.page.reload();
      await expect(mai.page.getByText(/^Câu ôn tập số [123]$/)).toHaveText(queued);

      const upload = fileURLToPath(new URL('../public/icons/icon-192.png', import.meta.url));
      await lan.page.getByLabel('Chọn ảnh', { exact: true }).setInputFiles(upload);
      const picture = mai.page.getByRole('img', { name: 'Ảnh đã gửi' });
      await expect(picture).toBeVisible();
      await expect.poll(() => picture.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);

      const textToRecall = queued[2];
      const outgoing = lan.page.getByRole('listitem').filter({ hasText: textToRecall });
      await outgoing.getByRole('button', { name: 'Thu hồi', exact: true }).click();
      await expect(mai.page.getByText(textToRecall, { exact: true })).toHaveCount(0);
      await expect(mai.page.getByText('Tin đã thu hồi', { exact: true })).toBeVisible();
      await lan.page.getByRole('button', { name: 'Hoàn tác', exact: true }).click();
      await expect(mai.page.getByText(textToRecall, { exact: true })).toBeVisible();
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});
