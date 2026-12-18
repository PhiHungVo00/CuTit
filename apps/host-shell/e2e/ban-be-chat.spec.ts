import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { sendChatText, socialLearner } from './ban-be-helpers';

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
      await mai.page.goto('/ban-be');
      await mai.page.getByRole('button', { name: 'Tạo mã mời', exact: true }).click();
      const inviteCode = mai.page.getByTestId('friend-invite-code');
      await expect(inviteCode).toHaveText(/^[A-Z0-9]{4}-?[A-Z0-9]{4}$/);
      await lan.page.goto('/moi');
      await lan.page.getByLabel('Mã mời của bạn bè').fill(await inviteCode.innerText());
      await lan.page.getByRole('button', { name: 'Kết bạn', exact: true }).click();
      await expect(lan.page.getByText('Đã kết bạn với Mai!', { exact: true })).toBeVisible();
      await lan.page.goto('/ban-be');
      await lan.page.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
      await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
      const conversation = lan.page.url();
      await mai.page.goto('/tin-nhan');
      const unread = mai.page.getByText('1 tin chưa đọc', { exact: true });
      await sendChatText(lan.page, 'Chào Mai, học cùng nhé');
      const chatLink = mai.page.getByRole('link', { name: /Lan.*Chào Mai/ });
      await expect(unread).toBeVisible();
      const read = mai.page.waitForResponse((response) => response.url().endsWith('/read') && response.request().method() === 'POST');
      await chatLink.click();
      await expect(mai.page).toHaveURL(conversation);
      await expect(mai.page.getByText('Chào Mai, học cùng nhé', { exact: true })).toBeVisible();
      expect((await read).ok()).toBe(true);
      await mai.page.getByRole('button', { name: 'Quay lại', exact: true }).click();
      await expect(chatLink).toBeVisible();
      await expect(unread).toHaveCount(0);
      await chatLink.click();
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
      const input = lan.page.getByLabel('Chọn ảnh', { exact: true });
      const pictures = mai.page.getByRole('img', { name: 'Ảnh đã gửi' });
      const decoded = (image: HTMLImageElement) => image.complete && image.naturalWidth > 0;
      await input.setInputFiles(upload);
      await expect(pictures).toHaveCount(1);
      await expect.poll(() => pictures.first().evaluate(decoded)).toBe(true);

      // WebView cũ không có API bitmap: vẫn gửi ảnh đã vẽ/nén, người nhận mở được.
      await lan.page.evaluate(() => Object.defineProperty(window, 'createImageBitmap', { value: undefined, configurable: true }));
      const messages = mai.page.getByRole('list', { name: 'Danh sách tin nhắn' }).getByRole('listitem');
      const before = await messages.count();
      expect(before).toBeGreaterThan(0);
      await input.setInputFiles(upload);
      await expect(messages).toHaveCount(before + 1);
      // Người đọc cuộn tới tin mới thì ảnh mới yêu cầu URL có chữ ký.
      await messages.last().scrollIntoViewIfNeeded();
      await expect(pictures).toHaveCount(2);
      await expect.poll(() => pictures.nth(1).evaluate(decoded)).toBe(true);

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

test('tìm bạn bằng handle, chấp nhận lời mời, báo cáo và chặn qua giao diện', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'luồng chat chạy ở Pixel 7');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  const contexts: Array<Awaited<ReturnType<typeof socialLearner>>['context']> = [];
  const learner = async (name: string, declareAge = true) => {
    const result = await socialLearner(browser, baseURL, name, { declareAge });
    contexts.push(result.context);
    return result;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    const an = await learner('An', false);
    await an.page.goto('/tin-nhan');
    await an.page.getByLabel('Năm sinh').selectOption(String(new Date().getFullYear() - 15));
    await an.page.getByRole('button', { name: 'Lưu', exact: true }).click();
    await expect(an.page.getByText('Tính năng này dành cho người từ 18 tuổi')).toBeVisible();

    await lan.page.goto('/ban-be/tim');
    const handle = lan.page.getByLabel('Tên bạn (handle)');
    const send = lan.page.getByRole('button', { name: 'Gửi lời mời', exact: true });
    await handle.fill(an.handle);
    await send.click();
    await expect(lan.page.getByText('Không tìm thấy người này. Kiểm tra lại tên bạn.')).toBeVisible();
    await handle.fill(mai.handle);
    await send.click();
    await expect(lan.page.getByText(/^Đã gửi lời mời\./)).toBeVisible();

    await mai.page.goto('/ban-be/tim');
    await mai.page.getByRole('button', { name: 'Lời mời đến (1)', exact: true }).click();
    const request = mai.page.getByRole('listitem').filter({ hasText: 'Lan' });
    await request.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
    await expect(mai.page.getByText('Đã chấp nhận Lan.', { exact: true })).toBeVisible();
    await mai.page.goto('/ban-be');
    await mai.page.getByRole('link', { name: 'Nhắn tin với Lan' }).click();
    await expect(mai.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
    await lan.page.goto(mai.page.url());
    const composer = lan.page.getByRole('textbox', { name: 'Nhập tin nhắn…' });
    await expect(composer).toBeVisible();
    await sendChatText(mai.page, 'Tin nhắn thử chức năng báo cáo');
    const menu = mai.page.getByRole('button', { name: 'Chặn hoặc báo cáo', exact: true });
    const panel = mai.page.getByRole('dialog', { name: 'Chặn hoặc báo cáo' });
    await menu.click();
    await panel.getByRole('button', { name: 'Báo cáo', exact: true }).click();
    await panel.getByRole('radio', { name: 'Làm phiền, quảng cáo' }).check();
    await panel.getByRole('button', { name: 'Gửi báo cáo', exact: true }).click();
    await expect(panel.getByText('Cảm ơn bạn. Chúng mình sẽ xem xét báo cáo này.')).toBeVisible();
    await panel.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await menu.click();
    await panel.getByRole('button', { name: 'Chặn người này', exact: true }).click();
    await panel.getByRole('button', { name: 'Có, chặn', exact: true }).click();
    await expect(mai.page).toHaveURL(/\/tin-nhan$/);
    await mai.page.goto('/ban-be');
    await expect(mai.page.getByRole('button', { name: 'Tạo mã mời', exact: true })).toBeVisible();
    await expect(mai.page.getByRole('link', { name: 'Nhắn tin với Lan' })).toHaveCount(0);
    await composer.fill('Thử gửi sau khi bị chặn');
    await composer.press('Enter');
    await expect(lan.page.getByRole('alert').filter({ hasText: 'Không gửi được tin cho người này.' })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
