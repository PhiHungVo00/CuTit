import { test, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { connectLearners, sendChatText, signInSocialLearner, socialLearner } from './ban-be-helpers';

test('tin chờ còn sau khi mở lại, tách theo tài khoản và gửi đúng thứ tự dù mất phản hồi', async ({ browser, baseURL }, info) => {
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
      const conversation = lan.page.url();
      const messagePath = new RegExp(`/v1/chat/conversations/${conversation.split('/').at(-1)}/messages$`);
      await mai.page.goto(conversation);

      const imageFile = fileURLToPath(new URL('../public/icons/icon-192.png', import.meta.url));
      const chooseImage = lan.page.getByLabel('Chọn ảnh', { exact: true });
      const pictures = mai.page.getByRole('img', { name: 'Ảnh đã gửi' });
      // Lần đầu xử lý ảnh cần tải bộ nén ảnh. Tải qua một lượt gửi thật trước khi mô phỏng mất mạng.
      await chooseImage.setInputFiles(imageFile);
      await expect(pictures).toHaveCount(1);
      const texts = ['Tin chờ số 1', 'Tin chờ số 2', 'Tin chờ số 3'];
      const pending = /^Tin chờ số [123]$/;
      await lan.context.setOffline(true);
      await expect(lan.page.getByText('Bạn đang ngoại tuyến. Tin sẽ gửi khi có mạng.')).toBeVisible();
      const composer = lan.page.getByRole('textbox', { name: 'Nhập tin nhắn…' });
      for (const body of texts) {
        await composer.fill(body);
        await composer.press('Enter');
        await expect(lan.page.getByText(body, { exact: true })).toBeVisible();
      }
      await chooseImage.setInputFiles(imageFile);
      await expect(lan.page.getByText('Ảnh', { exact: true })).toBeVisible();
      await lan.page.close();

      // Sau mở lại, cho phép tải app và thông tin chat, tiếp tục mô phỏng đường gửi tin bị gián đoạn.
      let sending: 'hold' | 'allow' | 'drop-response' = 'hold';
      const attempts: { body?: string; kind: string; clientMsgId: string }[] = [];
      await lan.context.route(messagePath, async (route) => {
        if (route.request().method() !== 'POST') return route.continue();
        const payload = route.request().postDataJSON() as (typeof attempts)[number];
        attempts.push(payload);
        if (sending === 'hold') return route.abort();
        if (sending === 'drop-response' && payload.body === texts[0]) {
          sending = 'allow';
          const response = await route.fetch();
          expect(response.ok()).toBe(true);
          return route.abort();
        }
        return route.continue();
      });
      await lan.context.setOffline(false);
      const reopened = await lan.context.newPage();
      await reopened.goto(conversation);
      await expect(reopened.getByText(pending)).toHaveText(texts);
      await expect(reopened.getByText('Ảnh', { exact: true })).toBeVisible();
      await expect(mai.page.getByText(pending)).toHaveCount(0);

      // Hai tài khoản đều là thành viên của cùng cuộc trò chuyện trên cùng hồ sơ trình duyệt.
      await signInSocialLearner(reopened, mai.handle);
      sending = 'allow';
      attempts.length = 0;
      await reopened.goto(conversation);
      await sendChatText(reopened, 'Mai gửi từ tài khoản vừa chuyển sang');
      await expect(reopened.getByText(pending)).toHaveCount(0);
      await expect(reopened.getByText('Ảnh', { exact: true })).toHaveCount(0);
      expect(attempts.map(({ body }) => body)).toEqual(['Mai gửi từ tài khoản vừa chuyển sang']);

      sending = 'drop-response';
      attempts.length = 0;
      await signInSocialLearner(reopened, lan.handle);
      await reopened.goto(conversation);
      await expect(mai.page.getByText(pending)).toHaveText(texts, { timeout: 20_000 });
      await expect(pictures).toHaveCount(2, { timeout: 20_000 });
      await expect.poll(() => pictures.last().evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
      const sendingOrder = attempts.map(({ kind, body }) => kind === 'text' ? body : kind);
      expect(sendingOrder).toEqual([texts[0], ...texts, 'image']);
      expect(attempts[0].clientMsgId).toBe(attempts[1].clientMsgId);
      await mai.page.reload();
      await expect(mai.page.getByText(pending)).toHaveText(texts);
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});
