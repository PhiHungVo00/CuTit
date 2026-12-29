import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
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

/** Lan là bạn của Mai; Mai là bạn của Nam và Hoa; Tú đang mời Lan. */
test('kết bạn: lời mời đến và người có thể quen', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'một cỡ máy là đủ, cỡ 320 tự đặt khung');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần fixture Host bật chat');
  test.setTimeout(150_000);
  const people: Awaited<ReturnType<typeof socialLearner>>[] = [];
  const learner = async (name: string) => {
    const p = await socialLearner(browser, baseURL, name);
    people.push(p);
    return p;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    const nam = await learner('Nam');
    const hoa = await learner('Hoa');
    const tu = await learner('Tú');
    await connectLearners(lan, mai);
    await connectLearners(mai, nam);
    await connectLearners(mai, hoa);
    await socialRequest('/v1/friends/requests', 'POST', tu.accessToken, { handle: lan.handle });

    const { page } = lan;
    await page.goto('/ban-be');
    await expect(page.getByRole('region', { name: 'Bạn và Mai' })).toBeVisible({ timeout: 15_000 });
    const suggestions = page.getByRole('region', { name: 'Gợi ý cho bạn' });
    const requests = page.getByRole('region', { name: 'Lời mời kết bạn' });
    await expect(requests.getByRole('listitem').filter({ hasText: 'Tú' })).toBeVisible();
    await expect(suggestions.getByRole('listitem')).toHaveCount(2);
    await expect(suggestions.getByText('1 bạn chung')).toHaveCount(2);
    await shot(page, '1-tab-ban-be');
    await suggestions.scrollIntoViewIfNeeded();
    await shot(page, '1b-goi-y-sau-danh-sach-ban');

    // Hoa thấy cả Lan và Nam trong màn Thêm bạn, máy hẹp không tràn
    const forHoa = hoa.page.getByRole('region', { name: 'Gợi ý cho bạn' }).getByRole('listitem');
    await hoa.page.goto('/ban-be/tim');
    await expect(forHoa).toHaveCount(2, { timeout: 15_000 });
    await shot(hoa.page, '2-them-ban');
    await hoa.page.setViewportSize({ width: 320, height: 640 });
    expect(await hoa.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'không tràn ngang ở 320 px').toBe(true);
    await shot(hoa.page, '3-them-ban-320');

    // một lần bấm là mời; bên kia thấy ngay ở tab Bạn bè, chấp nhận xong danh sách bạn tự cập nhật
    const namRow = suggestions.getByRole('listitem').filter({ hasText: 'Nam' });
    await namRow.getByRole('button', { name: 'Mời', exact: true }).click();
    await expect(namRow.getByText('Đã gửi lời mời')).toBeVisible();
    await suggestions.getByRole('button', { name: 'Bỏ gợi ý Hoa' }).click();
    await expect(suggestions.getByRole('listitem')).toHaveCount(1);
    await nam.page.goto('/ban-be');
    const fromLan = nam.page.getByRole('region', { name: 'Lời mời kết bạn' }).getByRole('listitem').filter({ hasText: 'Lan' });
    await fromLan.getByRole('button', { name: 'Chấp nhận', exact: true }).click();
    await expect(nam.page.getByRole('region', { name: 'Bạn và Lan' })).toBeVisible();

    await page.goto('/ban-be/tim');
    await expect(page.getByLabel('Tên bạn (handle)')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('region', { name: 'Lời mời kết bạn' }).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('region', { name: 'Gợi ý cho bạn' }), 'đã mời và đã bỏ thì không gợi ý lại').toHaveCount(0);

    // Lan đã bỏ Hoa thì Hoa cũng không còn thấy Lan; công tắc riêng tư nằm cùng màn
    await hoa.page.reload();
    await expect(forHoa).toHaveCount(1);
    await expect(forHoa).toContainText('Nam');
    const allow = hoa.page.getByRole('switch', { name: 'Gợi ý mình cho người khác' });
    await expect(allow).toBeChecked();
    const saved = hoa.page.waitForResponse((r) => r.url().endsWith('/v1/chat/settings') && r.request().method() === 'PUT');
    await allow.click();
    expect((await saved).ok()).toBe(true);
    await shot(hoa.page, '4-cong-tac-rieng-tu-320');
    await tu.page.setViewportSize({ width: 320, height: 640 });
    await socialRequest('/v1/friends/requests', 'POST', hoa.accessToken, { handle: tu.handle });
    await tu.page.goto('/ban-be');
    await expect(tu.page.getByRole('region', { name: 'Lời mời kết bạn' }).getByRole('listitem')).toHaveCount(1);
    const wants = await tu.page.getByText('Muốn kết bạn với bạn').boundingBox();
    expect(wants!.height, 'câu lời mời không bị bóp thành cột chữ ở 320 px').toBeLessThan(30);
    await shot(tu.page, '5-loi-moi-320');

    await page.goto('/ban-be');
    await page.getByRole('button', { name: 'Tạo mã mời', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Gửi link mời' })).toBeVisible();
    await page.getByRole('button', { name: 'Gửi link mời' }).scrollIntoViewIfNeeded();
    await shot(page, '6-link-moi');
  } finally {
    await Promise.all(people.map((p) => p.context.close()));
  }
});
