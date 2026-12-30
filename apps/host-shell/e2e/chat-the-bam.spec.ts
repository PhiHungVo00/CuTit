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

test('mẫu sẵn và đáp án quiz dài tự xuống dòng ở 320px không tràn ngang; nút nổi khối; cờ chuỗi có sprite', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const longOption = 'Chào cô buổi sáng, chúc cô ngày vui ạ!';
  await page.route('**/v1/chat/turn', async (route) => {
    const events = [
      { type: 'token', text: 'Thử chọn câu lịch sự nhé!' },
      {
        type: 'blocks',
        blocks: [{
          id: 'quiz-long-1',
          type: 'quiz_choice',
          title: 'Luyện tập nhanh',
          payload: {
            prompt: 'Khi gặp cô giáo buổi sáng, bạn nên nói câu nào?',
            options: [longOption, 'Chào cô ạ, chúc cô khỏe mạnh.'],
            answerIndex: 0,
            reason: 'Câu đầy đủ kính ngữ.'
          }
        }]
      },
      {
        type: 'done',
        turnId: 'e2055b6c-c0bb-478b-aa32-000000000099',
        reply: 'Thử chọn câu lịch sự nhé!',
        completedTasks: [],
        mock: false
      }
    ];
    await route.fulfill({ headers: { 'content-type': 'text/event-stream' }, body: events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join('') });
  });
  await page.goto('/hoi-thoai');
  await expect(page.locator('.chat-sample')).toHaveCount(0);
  await expect(page.locator('.chat-actions')).toHaveCount(0);
  await expect(page.locator('.chat-hello-card')).toBeVisible();
  await expect(page.locator('.chat-pick')).toBeVisible();
  await expect(page.locator('.chat-chips .chat-chip')).toHaveCount(2);
  await expect(page.locator('.chat-chips .chat-chip').first()).toHaveCSS('white-space', 'normal');
  for (const sel of ['.chat-tools button', '.chat-chips .chat-chip', '.chat-btn.plus']) {
    await expect(page.locator(sel).first()).not.toHaveCSS('box-shadow', 'none');
  }
  await expect(page.locator('.cu-screen.fill symbol#cu-flag')).toHaveCount(1);
  expect(await fits(page)).toEqual({ overflow: 0, small: [] });
  await say(page, 'Đố câu dài');
  const longBtn = page.getByRole('button', { name: longOption });
  await expect(longBtn).toBeVisible({ timeout: 20_000 });
  await expect(longBtn).toHaveCSS('white-space', 'normal');
  expect(await fits(page)).toEqual({ overflow: 0, small: [] });
});
