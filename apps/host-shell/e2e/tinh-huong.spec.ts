import { expect, test, type Page } from '@playwright/test';
import { answerDialogue, finishUnit1Dialogue } from './lesson-helpers';
import { openChapters } from './path-sheets';

/**
 * Dự án 2 Task 3 — Tình huống kịch bản rẽ nhánh cuối unit (không AI, offline).
 * Ba kịch bản đã duyệt (24/12/2026) nên hiện ở bản phát hành, không cần khóa xem nháp.
 * Luật ẩn kịch bản chưa duyệt được kiểm bằng dữ liệu giả ở visibility.test.ts và dialogues.test.mjs.
 */
const rec = { best: 1, times: 1, at: new Date().toISOString() };

async function seedUnit1Done4(page: Page, dialect?: 'south') {
  await page.addInitScript(
    ({ rec, dialect }) => {
      if (sessionStorage.getItem('e2e.seeded')) return;
      sessionStorage.setItem('e2e.seeded', '1');
      localStorage.setItem('becutit.progress', JSON.stringify({ state: { lessons: { u1l1: rec, u1l2: rec, u1l3: rec, u1l4: rec }, lessonsDone: 4 }, version: 1 }));
      if (dialect) {
        const saved = JSON.parse(localStorage.getItem('becutit.learner') ?? '{"state":{},"version":0}');
        saved.state.preferences = { ...saved.state.preferences, dialect };
        localStorage.setItem('becutit.learner', JSON.stringify(saved));
      }
    },
    { rec, dialect }
  );
}

test.describe('Tình huống cuối unit', () => {
  test('bản phát hành: kịch bản đã duyệt hiện, unit 1 là 4/5, “Học tiếp” mở bài tình huống; nút quay lại về lộ trình', async ({ page }) => {
    await seedUnit1Done4(page);
    await page.goto('/');
    const unit1 = (await openChapters(page)).getByRole('button', { name: /^Chào hỏi & xưng hô/ });
    await expect(unit1).toContainText('4 / 5 chặng');
    await page.keyboard.press('Escape');
    const resume = page.getByRole('link', { name: /^Học tiếp/ }).first();
    await expect(resume).toHaveAttribute('href', '/bai-hoc/u1l5');
    await resume.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Nhập vai: Hàng xóm' })).toBeVisible();
    await page.getByRole('button', { name: 'Đóng bài học' }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('làm hết tình huống unit 1 (xưng hô sai được gợi ý) → xong bài, +XP, unit 5/5', async ({ page }) => {
    await seedUnit1Done4(page);
    await page.goto('/bai-hoc/u1l5');

    // chọn xưng hô sai ở nút đầu: đánh dấu câu đã chọn, nhận gợi ý đúng, vẫn đi tiếp
    const wrong = page.getByRole('button', { name: 'Tôi chào bà.' });
    await wrong.click();
    await expect(wrong).toHaveAttribute('data-result', 'wrong');
    await expect(page.getByRole('button', { name: 'Cháu chào bác ạ!' })).toHaveAttribute('data-result', 'right');
    await expect(page.getByRole('status')).toContainText('cháu – bác');
    const next = page.getByRole('button', { name: 'Tiếp →' });
    await expect(next).toHaveCSS('color', 'rgb(255, 255, 255)');
    await next.click();
    await answerDialogue(page, ['Cháu tên là Mai ạ.']);
    await page.getByRole('button', { name: 'Bác có khỏe không ạ?' }).click();
    await expect(page.getByRole('status')).toContainText('Xưng hô đúng');
    await next.click();
    await answerDialogue(page, ['Cháu chào bác, tạm biệt bác ạ!']);

    await expect(page.getByRole('heading', { name: 'Hoàn thành tình huống!' })).toBeVisible();
    await expect(page.getByText('Xưng hô đúng ngay lần đầu: 1/2')).toBeVisible();
    // Nút không dính sát dòng chú thích phía trên.
    expect(await page.getByRole('button', { name: 'Xem tổng kết' }).evaluate((button) => button.getBoundingClientRect().top - button.previousElementSibling!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(8);
    await page.getByRole('button', { name: 'Xem tổng kết' }).click();
    await expect(page.getByRole('heading', { name: /^Xong bài “Nhập vai: Hàng xóm”/ })).toBeVisible();
    await expect(page.getByText(/^\+\d+ XP$/)).toBeVisible();
    await page.getByRole('link', { name: 'Về lộ trình' }).click();
    const completed = (await openChapters(page)).getByRole('button', { name: /^Chào hỏi & xưng hô/ });
    await expect(completed.getByText('5 / 5 chặng')).toBeVisible();
  });

  test('câu không hợp: hiện sai rồi mới tới màn làm lại; “Làm lại” chữ trắng, về câu đầu', async ({ page }) => {
    await seedUnit1Done4(page);
    await page.goto('/bai-hoc/u1l5');
    await answerDialogue(page, ['Cháu chào bác ạ!']);
    const wrong = page.getByRole('button', { name: 'Không biết.' });
    await wrong.click();
    await expect(wrong).toHaveAttribute('data-result', 'wrong');
    await page.getByRole('button', { name: 'Tiếp →' }).click();
    const retry = page.getByRole('button', { name: 'Làm lại' });
    await expect(retry).toHaveCSS('color', 'rgb(255, 255, 255)');
    await retry.click();
    await expect(page.getByRole('button', { name: 'Cháu chào bác ạ!' })).toBeEnabled();
  });

  test('người học miền Nam thấy thơm/trái; nút nghe đủ 44 px, không chọn đáp án, màn không tràn ngang', async ({ page }) => {
    await seedUnit1Done4(page, 'south');
    await page.goto('/bai-hoc/u2l5');
    await expect(page.getByRole('button', { name: 'Em chào chị ạ. Em muốn mua thơm.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Bà ơi, bán cho tôi trái thơm.' })).toBeVisible();
    await expect(page.getByText(/dứa/)).toHaveCount(0);
    const listen = page.getByRole('button', { name: /^Nghe câu/ });
    await expect(listen).toHaveCount(4); // lời dẫn + 3 lựa chọn
    for (const button of await listen.all()) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
      await button.click();
    }
    await expect(page.getByRole('status')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });

  test('nút “Luyện với Cu Tít” dẫn tới chat theo tình huống (?tinh-huong=sc5)', async ({ page }) => {
    await seedUnit1Done4(page);
    await page.goto('/bai-hoc/u1l5');
    await finishUnit1Dialogue(page);
    await page.getByRole('button', { name: 'Luyện với Cu Tít' }).click();
    await expect(page).toHaveURL(/\/hoi-thoai\?tinh-huong=sc5$/);
  });
});
