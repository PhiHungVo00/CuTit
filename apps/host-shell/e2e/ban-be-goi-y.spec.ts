import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

const SHOTS = process.env.E2E_SHOTS;
async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  mkdirSync(SHOTS, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SHOTS, `goi-y-${name}.png`), animations: 'disabled' });
}

/** Ảnh đại diện thật (webp có sẵn trong kho) để kiểm cả đường đọc ảnh cạnh lời mời và gợi ý */
const portrait = (file: string) => readFileSync(fileURLToPath(new URL(`../../../packages/ui/assets/${file}.webp`, import.meta.url))).toString('base64');
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Lan là bạn của Mai; Mai là bạn của Nam, Hoa và Tú; Tú đang mời Lan. */
test('kết bạn: lời mời đến và người có thể quen', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'một cỡ máy là đủ, cỡ 320 tự đặt khung');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(180_000);
  const people: Awaited<ReturnType<typeof socialLearner>>[] = [];
  const learner = async (name: string, photo?: string) => {
    const p = await socialLearner(browser, baseURL, name);
    people.push(p);
    if (photo) await socialRequest('/v1/me/avatar', 'PUT', p.accessToken, { image: portrait(photo) });
    return p;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai', 'cast/mai');
    const nam = await learner('Nam', 'cutit/cutit-khen');
    const hoa = await learner('Hoa', 'cast/ba-nam');
    const tu = await learner('Tú', 'cutit/cutit-chao');

    // Chưa có bạn: Cu Tít chào, gửi link mời là việc chính
    const { page } = lan;
    await page.goto('/ban-be');
    await expect(page.getByRole('button', { name: 'Gửi link mời' })).toBeVisible({ timeout: 15_000 });
    await shot(page, '1-chua-co-ban');

    await connectLearners(lan, mai);
    await connectLearners(mai, nam);
    await connectLearners(mai, hoa);
    await connectLearners(tu, mai);
    await socialRequest('/v1/friends/requests', 'POST', tu.accessToken, { handle: lan.handle });

    await page.goto('/ban-be');
    const friend = page.getByRole('region', { name: 'Bạn và Mai' });
    await expect(friend).toBeVisible({ timeout: 15_000 });
    const suggestions = page.getByRole('region', { name: 'Những người bạn có thể biết' });
    const requests = page.getByRole('region', { name: 'Lời mời kết bạn · 1' });
    const fromTu = requests.getByRole('listitem').filter({ hasText: 'Tú' });
    await expect(fromTu.getByText('Mai là bạn chung')).toBeVisible();
    await expect(fromTu.locator('img')).toBeVisible();
    await expect(suggestions.getByRole('listitem')).toHaveCount(2);
    await expect(suggestions.getByText('Mai là bạn chung')).toHaveCount(2);
    await expect(suggestions.locator('img')).toHaveCount(2);
    await expect(friend.locator('img')).toBeVisible();
    await shot(page, '2-tab-ban-be');

    // Người và nút của một hàng không đè nhau; phần ít dùng nằm sau ⋯
    await expect(friend.getByRole('button', { name: 'Hủy kết bạn' })).toHaveCount(0);
    await friend.getByRole('button', { name: 'Tùy chọn với Mai' }).click();
    await expect(friend.getByRole('button', { name: 'Hủy kết bạn' })).toBeVisible();
    await friend.scrollIntoViewIfNeeded();
    await shot(page, '3-tuy-chon-ban');
    await friend.getByRole('button', { name: 'Tùy chọn với Mai' }).click();

    // Chấp nhận xong nhắn tin được ngay tại chỗ, danh sách bạn tự có thêm người
    await fromTu.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
    await expect(fromTu.getByRole('link', { name: 'Nhắn tin' })).toHaveAttribute('href', /^\/tin-nhan\/ban-be\/[0-9a-f-]{36}$/);
    await expect(page.getByRole('region', { name: 'Bạn và Tú' })).toBeVisible();
    await page.evaluate(() => scrollTo(0, 0));
    await shot(page, '4-da-chap-nhan');

    // Một lần bấm là mời, bấm nhầm thì hủy ngay; ảnh vẫn đứng đó sau khi mời
    const namCard = suggestions.getByRole('listitem').filter({ hasText: 'Nam' });
    await namCard.getByRole('button', { name: 'Thêm bạn', exact: true }).click();
    await expect(namCard.getByText('Đã gửi lời mời')).toBeVisible();
    await namCard.getByRole('button', { name: 'Hủy lời mời' }).click();
    await namCard.getByRole('button', { name: 'Thêm bạn', exact: true }).click();
    await expect(namCard.getByText('Đã gửi lời mời')).toBeVisible();
    await expect(namCard.locator('img')).toBeVisible();
    await suggestions.scrollIntoViewIfNeeded();
    await shot(page, '5-da-gui-loi-moi');

    // Hoa thấy Lan, Nam và Tú trong màn Thêm bạn, máy hẹp không tràn
    const forHoa = hoa.page.getByRole('region', { name: 'Những người bạn có thể biết' }).getByRole('listitem');
    await hoa.page.goto('/ban-be/tim');
    await expect(forHoa).toHaveCount(3, { timeout: 15_000 });
    await expect(forHoa.locator('img')).toHaveCount(2);
    await shot(hoa.page, '6-them-ban');
    await hoa.page.setViewportSize({ width: 320, height: 640 });
    expect(await fits(hoa.page), 'không tràn ngang ở 320 px').toBe(true);
    await shot(hoa.page, '7-them-ban-320');
    await hoa.page.getByLabel('Tìm bạn', { exact: true }).scrollIntoViewIfNeeded();
    await shot(hoa.page, '8-tim-bang-ten-hoac-ma-320');

    await suggestions.getByRole('button', { name: 'Bỏ gợi ý Hoa' }).click();
    await expect(suggestions.getByRole('listitem')).toHaveCount(1);
    await nam.page.goto('/ban-be');
    const fromLan = nam.page.getByRole('region', { name: /^Lời mời kết bạn/ }).getByRole('listitem').filter({ hasText: 'Lan' });
    await fromLan.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
    await expect(nam.page.getByRole('region', { name: 'Bạn và Lan' })).toBeVisible();

    await page.goto('/ban-be/tim');
    await expect(page.getByLabel('Tìm bạn', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/Chưa có ai để gợi ý/), 'đã mời và đã bỏ thì không gợi ý lại').toBeVisible();

    // Lan đã bỏ Hoa thì Hoa cũng không còn thấy Lan; công tắc riêng tư nằm cùng màn
    await hoa.page.reload();
    await expect(forHoa).toHaveCount(2);
    await expect(forHoa.filter({ hasText: 'Lan' })).toHaveCount(0);
    await hoa.page.getByText('Ai tìm được mình?').click();
    const allow = hoa.page.getByRole('switch', { name: 'Gợi ý mình cho người khác' });
    await expect(allow).toBeChecked();
    const saved = hoa.page.waitForResponse((r) => r.url().endsWith('/v1/chat/settings') && r.request().method() === 'PUT');
    await allow.click();
    expect((await saved).ok()).toBe(true);
    await shot(hoa.page, '9-cong-tac-rieng-tu-320');

    // Tab Bạn bè ở 320 px: lời mời, hàng bạn, dải gợi ý
    await tu.page.setViewportSize({ width: 320, height: 640 });
    await socialRequest('/v1/friends/requests', 'POST', nam.accessToken, { handle: tu.handle });
    await tu.page.goto('/ban-be');
    const buttons = tu.page.getByRole('region', { name: 'Lời mời kết bạn · 1' }).getByRole('listitem').getByRole('button');
    await expect(buttons).toHaveCount(2);
    const [yes, no] = [(await buttons.nth(0).boundingBox())!, (await buttons.nth(1).boundingBox())!];
    expect(Math.abs(yes.y - no.y), 'hai nút vẫn cùng một hàng ở 320 px').toBeLessThan(2);
    expect(Math.min(yes.height, no.height)).toBeGreaterThanOrEqual(44);
    await expect(tu.page.getByRole('region', { name: 'Bạn và Mai' })).toBeVisible();
    expect(await fits(tu.page), 'tab Bạn bè không tràn ngang ở 320 px').toBe(true);
    await shot(tu.page, '10-tab-ban-be-320');

    await page.goto('/ban-be');
    await page.getByRole('button', { name: 'Gửi link mời' }).click();
    await expect(page.getByTestId('friend-invite-code')).toBeVisible();
    await page.getByRole('button', { name: 'Nhập mã mời' }).scrollIntoViewIfNeeded();
    await shot(page, '11-link-moi');
  } finally {
    await Promise.all(people.map((p) => p.context.close()));
  }
});
