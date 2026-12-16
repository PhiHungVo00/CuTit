import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';

// Cả Host và Gateway phải chủ động bật thử nghiệm. Dữ liệu thật từ lần seed mặc định trên PGlite tạm.
const enabled = process.env.VITE_CHAT_ENABLED === 'true' &&
  process.env.VITE_FRIEND_CHALLENGES_ENABLED === 'true' && process.env.FRIEND_CHALLENGES_ENABLED === 'true';
const region = (page: Page) => page.getByRole('region', { name: 'Thử thách từ vựng' });
const tap = (page: Page, name: string) => region(page).getByRole('button', { name, exact: true }).click();

async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(await region(page).evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
}

async function answer(page: Page, at: number) {
  const questions = [];
  for (let n = 1; n <= 5; n++) {
    await expect(region(page).getByText('Câu ' + n + '/5 · Chọn nghĩa tiếng Anh')).toBeVisible();
    const radios = region(page).getByRole('radio');
    await expect(radios).toHaveCount(4);
    questions.push([await region(page).locator('h3').innerText(), ...await region(page).locator('fieldset label').allInnerTexts()]);
    await radios.nth(at).check();
    await noOverflow(page);
    await tap(page, n === 5 ? 'Nộp bài' : 'Câu tiếp');
  }
  return questions;
}

test('hai người chơi bất đồng bộ, ghim cùng đề và chỉ thấy điểm khi đủ hai bài', async ({ browser, baseURL }, info) => {
  test.skip(!enabled, 'cần VITE_CHAT_ENABLED, VITE_FRIEND_CHALLENGES_ENABLED và FRIEND_CHALLENGES_ENABLED');
  test.skip(info.project.name !== 'pixel-7', 'hai hồ sơ riêng 390 và 320 px trong cùng một ca');
  test.setTimeout(90_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      const a = lan.page, b = mai.page;
      const eventCalls: string[] = [];
      a.on('request', (req) => { if (req.url().includes('/v1/private-events')) eventCalls.push(req.url()); });
      await a.setViewportSize({ width: 390, height: 844 });
      await b.setViewportSize({ width: 320, height: 640 });
      await a.goto('/ban-be');
      await tap(a, 'Mời cùng chơi');
      await expect(region(a).getByText('Đang chờ Mai nhận lời.')).toBeVisible();
      await b.goto('/ban-be');
      await expect(region(b).getByText('Lan mời bạn cùng chơi.')).toBeVisible();
      await noOverflow(b);
      await region(b).screenshot({ path: info.outputPath('invite-320.png') });
      await tap(b, 'Nhận lời');
      await expect(region(b).getByRole('radio')).toHaveCount(4);
      await region(b).screenshot({ path: info.outputPath('quiz-320.png') });
      const { violations } = await new AxeBuilder({ page: b }).include('section[aria-label="Thử thách từ vựng"]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(violations).toEqual([]);
      const first = await answer(b, 0);
      await expect(region(b).getByText('Đã nộp. Đang chờ Lan.')).toBeVisible();
      await b.reload();
      await expect(region(b).getByText('Đã nộp. Đang chờ Lan.')).toBeVisible();
      await tap(a, 'Cập nhật');
      await expect(region(a).getByRole('radio')).toHaveCount(4);
      await region(a).screenshot({ path: info.outputPath('quiz-390.png') });
      expect(await answer(a, 1)).toEqual(first);
      const summary = region(a).getByText(/^Bạn: [0-5]\/5 · Mai: [0-5]\/5$/);
      await expect(summary).toBeVisible();
      const [mine, theirs] = (await summary.innerText()).match(/[0-5]\/5/g)!;
      await noOverflow(a);
      await region(a).screenshot({ path: info.outputPath('result-390.png') });
      await tap(b, 'Cập nhật');
      await expect(region(b).getByText('Bạn: ' + theirs + ' · Lan: ' + mine)).toBeVisible();
      await noOverflow(b);
      await region(b).screenshot({ path: info.outputPath('result-320.png') });
      if (process.env.VITE_PRIVATE_EVENTS_ENABLED !== 'true') {
        await expect(a.getByRole('region', { name: 'Sự kiện nhóm' })).toHaveCount(0);
        expect(eventCalls).toEqual([]);
      }
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});

test('bản thường không lộ thử thách và không gọi API dù có bạn', async ({ browser, baseURL }, info) => {
  test.skip(process.env.VITE_FRIEND_CHALLENGES_ENABLED === 'true' || info.project.name !== 'pixel-7', 'đối chứng cờ tắt');
  test.setTimeout(60_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  try {
    const mai = await socialLearner(browser, baseURL, 'Mai');
    try {
      await connectLearners(lan, mai);
      const calls: string[] = [];
      lan.page.on('request', (req) => {
        if (req.url().includes('/v1/friend-challenges') ||
          (process.env.VITE_PRIVATE_EVENTS_ENABLED !== 'true' && req.url().includes('/v1/private-events'))) calls.push(req.url());
      });
      await lan.page.goto('/ban-be');
      await expect(lan.page.getByRole('heading', { name: 'Bạn và Mai' })).toBeVisible();
      await expect(region(lan.page)).toHaveCount(0);
      if (process.env.VITE_PRIVATE_EVENTS_ENABLED !== 'true') {
        await expect(lan.page.getByRole('region', { name: 'Sự kiện nhóm' })).toHaveCount(0);
      }
      expect(calls).toEqual([]);
    } finally {
      await mai.context.close();
    }
  } finally {
    await lan.context.close();
  }
});
