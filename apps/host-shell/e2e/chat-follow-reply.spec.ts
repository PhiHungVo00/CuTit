import { expect, test, type Locator, type Page } from '@playwright/test';

const scrollTop = (box: Locator) => box.evaluate((el) => el.scrollTop);

async function beginChat(page: Page, roleplay: boolean) {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  let count = 0;
  await page.addInitScript(() => {
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (this.parentElement?.getAttribute('role') === 'log' && typeof options === 'object' && options.block === 'end') {
        const doc = this.ownerDocument.documentElement;
        doc.dataset.qaLogScroll = String(Number(doc.dataset.qaLogScroll ?? '0') + 1);
      }
      return scroll.call(this, options);
    };
  });
  await page.route('**/v1/chat/turn', async (route) => {
    const n = ++count;
    const reply = `Trả lời mẫu ${n}. ` + 'Mỗi ngày một câu tiếng Việt, luyện vài lượt để quen âm. '.repeat(10);
    if (n === 4) await wait;
    const events = [
      { type: 'token', text: reply },
      { type: 'done', turnId: `e2055b6c-c0bb-478b-aa32-${String(n).padStart(12, '0')}`, reply, completedTasks: [], mock: false }
    ];
    await route.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
  });
  await page.goto(roleplay ? '/nhap-vai' : '/hoi-thoai');
  if (roleplay) await page.getByRole('button', { name: /Gọi món ở quán phở/ }).click();
  const log = page.getByRole('log');
  await expect(log).toBeVisible();
  const input = page.getByLabel('Tin nhắn');
  const box = roleplay
    ? page.locator(await page.locator('.shell.has-tabs').count() ? 'main' : 'html')
    : log;
  const send = async (n: number) => {
    await input.fill(`Lời chào ${n}`);
    await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  };
  const reply = (n: number) => log.getByText(new RegExp(`^Trả lời mẫu ${n}\\.`));
  return { release, log, input, box, send, reply };
}

for (const roleplay of [false, true]) {
  const screen = roleplay ? 'nhập vai' : 'Cu Tít';
  test(`Chat ${screen}: trả lời mới không kéo khỏi tin đang đọc, gửi mới thì theo đuôi`, async ({ page }) => {
    const { release, log, box, send, reply } = await beginChat(page, roleplay);

    try {
      for (let i = 1; i <= 3; i++) {
        await send(i);
        await expect(reply(i)).toBeVisible(); // lời trả lời đã đến, dù không nằm trong khung cuộn
      }
      await expect.poll(() => scrollTop(box)).toBeGreaterThan(80);
      const fourth = page.waitForRequest('**/v1/chat/turn');
      await send(4);
      await fourth;
      // Cuộn về nội dung cũ khi người dùng đã gửi nhưng câu trả lời vẫn đang chờ.
      if (roleplay) {
        await box.evaluate((el) => { el.scrollTop = 0; });
      } else {
        await log.press('Home');
        await expect(log).toBeFocused();
      }
      await expect.poll(() => scrollTop(box)).toBe(0);
      // Cho sự kiện cuộn được xử lý trước khi phát câu trả lời giả.
      await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
      const implicitScrolls = await page.locator('html').getAttribute('data-qa-log-scroll');
      release();
      await expect(reply(4)).toBeVisible();
      await expect(page.locator('main .sr-only[aria-live="polite"]').filter({ hasText: 'Trả lời mẫu 4.' })).toHaveCount(1);
      await expect.poll(() => scrollTop(box)).toBe(0);
      expect(await page.locator('html').getAttribute('data-qa-log-scroll')).toBe(implicitScrolls);
      if (!roleplay) {
        await expect(log).toBeFocused();
        await log.press('End');
        await expect.poll(() => scrollTop(box)).toBeGreaterThan(80);
        await box.evaluate((el) => { el.scrollTop = 0; });
      }
      await send(5); // chủ động gửi lại tới lượt mới
      await expect(reply(5)).toBeVisible();
      await expect.poll(() => scrollTop(box)).toBeGreaterThan(80);
      if (!roleplay) {
        await expect(page.getByLabel('Tin nhắn')).toBeInViewport({ ratio: 1 });
        expect(await page.locator('main').evaluate((el) => el.scrollTop)).toBe(0);
      }
    } finally {
      release();
    }
  });
}
