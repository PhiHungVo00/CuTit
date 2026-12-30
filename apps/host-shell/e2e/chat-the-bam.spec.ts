import { expect, test, type Page } from '@playwright/test';

/**
 * KT0: thẻ bấm được trong chat tự do, chạy với Gateway THẬT + gia sư giả lập
 * (chào => gợi ý trả lời; "đố vui" => trắc nghiệm).
 */
const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Tin nhắn' }).fill(text);
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
};

const fits = (page: Page) =>
  page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    small: [...document.querySelectorAll('.chat-chips button, section.chat-bub button')]
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map((el) => el.textContent)
  }));

test('chạm một gợi ý gửi câu đó; chạm đáp án trắc nghiệm hiện kết quả và mở lại vẫn nhớ', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/hoi-thoai');
  await say(page, 'Xin chào!');
  const chips = page.getByRole('group', { name: 'Gợi ý trả lời' });
  await expect(chips.getByRole('button')).toHaveCount(3, { timeout: 20_000 });
  // thẻ nạp lười hiện sau chữ: khung chat vẫn phải cuộn tới để thấy ngay
  await expect(chips.getByRole('button').last()).toBeInViewport({ ratio: 1 });
  expect(await fits(page)).toEqual({ overflow: 0, small: [] });
  await chips.getByRole('button', { name: 'Hôm nay mình hơi mệt.' }).click();
  await expect(page.getByRole('log').getByText('Hôm nay mình hơi mệt.').first()).toBeVisible();
  await expect(chips).toHaveCount(0);

  await say(page, 'Đố vui thanh điệu nhé');
  const quiz = page.locator('section.chat-bub', { hasText: 'Từ nào có dấu nặng?' });
  await expect(quiz.getByRole('button')).toHaveCount(3, { timeout: 20_000 });
  expect(await fits(page)).toEqual({ overflow: 0, small: [] });
  const turn = page.waitForResponse((r) => r.url().includes('/v1/chat/turn'));
  await quiz.getByRole('button', { name: 'bán' }).click();
  await expect(quiz.getByRole('status')).toContainText('Chưa đúng.');
  await expect(quiz.getByRole('button').first()).toBeDisabled();

  // lượt trả lời chỉ được lưu sau khi Cu Tít đáp xong
  await (await turn).finished();
  await page.waitForTimeout(1500);
  // mở lại cuộc từ lịch sử (vào lại /hoi-thoai là cuộc mới)
  await page.reload();
  await page.getByRole('button', { name: 'Lịch sử trò chuyện' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Xin chào!/ }).first().click();
  await expect(quiz.getByRole('status')).toContainText('Chưa đúng.', { timeout: 20_000 });
});

test('đáp án ngắn nằm cùng hàng; chọn đúng hiện lời khen và giải thích cả khi giảm chuyển động', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/hoi-thoai');
  await say(page, 'Đố vui thanh điệu nhé');
  const quiz = page.getByRole('region', { name: 'Luyện tập nhanh' });
  await expect(quiz.getByRole('heading', { name: 'Từ nào có dấu nặng?' })).toBeVisible({ timeout: 20_000 });
  const tops = await quiz.getByRole('button').evaluateAll(buttons => buttons.map(b => b.getBoundingClientRect().top));
  expect(tops).toHaveLength(3);
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(1);
  expect(await fits(page)).toEqual({ overflow: 0, small: [] });
  await quiz.getByRole('button', { name: 'bạn', exact: true }).click();
  const feedback = quiz.getByRole('status');
  await expect(feedback).toContainText('Đúng rồi!');
  await expect(feedback).toContainText('Dấu nặng là dấu chấm nằm dưới chữ a');
  await expect(feedback.locator(':scope > div')).toHaveCSS('animation-name', 'none');
  const splitWords = await quiz.locator('button [lang=vi]').evaluateAll(words => words.filter(word => {
    const range = document.createRange();
    range.selectNodeContents(word);
    return range.getClientRects().length > 1;
  }).map(word => word.textContent));
  expect(splitWords).toEqual([]);
});
