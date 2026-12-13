import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';
import { installFakeMicStartHook } from './fake-mic';

/**
 * TẠM THỜI (QT-DT-THAT-NHOM1, PR #163): chụp ảnh trước/sau cho người dùng duyệt giao diện, chạy trên GitHub Actions
 * (.github/workflows/chup-anh-pr163.yml). XÓA tệp này cùng workflow trước khi gộp PR.
 * Chỉ chạy khi có CHUP_ANH=<thư mục lưu ảnh>; e2e thường bỏ qua.
 */
const OUT = process.env.CHUP_ANH ?? '';
test.skip(!OUT, 'chỉ chạy khi chụp ảnh PR #163');
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } });

async function shot(page: Page, name: string) {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

test('Cu Tít: gọi video', async ({ page }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'chỉ chụp ở Pixel 7');
  test.setTimeout(90_000);
  await installFakeMicStartHook(page);
  await page.goto('/goi-thoai?video=1');
  await page.getByRole('button', { name: 'Gọi video' }).click();
  await page.getByRole('button', { name: 'Đồng ý, ghi âm' }).click();
  await expect(page.getByLabel('Hình camera của bạn')).toBeVisible({ timeout: 30_000 });
  await shot(page, '1-cu-tit-goi-video');
  const flip = page.getByRole('button', { name: 'Đổi camera' });
  if (await flip.count()) {
    await flip.first().click();
    await shot(page, '2-cu-tit-sau-khi-bam-doi-camera');
  }
  // Toàn màn hình kiểu Zalo: chạm vào giữa hình ⇒ ẩn nút (chỉ bản PR có khung này; main không bấm gì)
  if (await page.locator('.vcall').count()) {
    await page.mouse.click(206, 460);
    await shot(page, '7-cu-tit-cham-an-nut');
  }
});

test('Bạn bè: gọi video', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'chỉ chụp ở Pixel 7');
  test.setTimeout(120_000);
  const contexts: Awaited<ReturnType<typeof socialLearner>>['context'][] = [];
  const ready = new WeakMap<Page, () => boolean>();
  const learner = async (name: string) => {
    const r = await socialLearner(browser, baseURL, name);
    contexts.push(r.context);
    r.page.on('websocket', (ws) => {
      if (new URL(ws.url()).pathname !== '/ws') return;
      let ok = false;
      ready.set(r.page, () => ok && !ws.isClosed());
      ws.on('framereceived', ({ payload }) => {
        if (typeof payload === 'string' && payload.includes('"hello_ok"')) ok = true;
      });
    });
    return r;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    await connectLearners(lan, mai);
    await lan.page.goto('/ban-be');
    await lan.page.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
    await mai.page.goto(lan.page.url());
    await expect.poll(() => mai.page.evaluate(() => {
      const res = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
      const inc = res.find(({ name }) => /\/IncomingCallHost-[^/]+\.js$/.test(name));
      return !!inc && res.some(({ name, startTime }) => name.endsWith('/v1/chat/settings') && startTime >= inc.responseEnd);
    }), { timeout: 15_000 }).toBe(true);
    await expect.poll(() => ready.get(mai.page)?.() ?? false, { timeout: 15_000 }).toBe(true);

    await lan.page.getByRole('button', { name: 'Gọi video', exact: true }).click();
    await lan.page.getByRole('button', { name: 'Bắt đầu gọi', exact: true }).click();
    const invitation = mai.page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
    await expect(invitation).toBeVisible({ timeout: 20_000 });
    await shot(mai.page, '3-ban-be-cuoc-goi-den');
    await invitation.getByRole('button', { name: 'Trả lời' }).click();
    await mai.page.getByRole('button', { name: 'Vào cuộc gọi' }).click();
    await expect(lan.page.getByRole('group', { name: 'Điều khiển cuộc gọi' })).toBeVisible({ timeout: 20_000 });
    await expect(mai.page.getByRole('group', { name: 'Điều khiển cuộc gọi' })).toBeVisible({ timeout: 20_000 });
    await mai.page.waitForTimeout(3000);
    await shot(lan.page, '4-ban-be-dang-goi-video-nguoi-goi');
    await shot(mai.page, '5-ban-be-dang-goi-video-nguoi-nghe');
    const flip = lan.page.getByRole('button', { name: 'Đổi camera' });
    if (await flip.count()) {
      await flip.first().click();
      await shot(lan.page, '6-ban-be-sau-khi-bam-doi-camera');
    }
    if (await lan.page.locator('.vcall').count()) {
      await lan.page.mouse.click(206, 520);
      await shot(lan.page, '8-ban-be-cham-an-nut');
    }
  } finally {
    for (const c of contexts) await c.close();
  }
});
