import { expect, test } from '@playwright/test';
import { connectLearners, sendChatText, socialLearner } from './ban-be-helpers';

test('nhóm ba người: bạn mới không thấy tin cũ, chủ nhóm chuyển quyền khi rời', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'luồng nhóm dùng ba hồ sơ Chrome ở Pixel 7');
  test.setTimeout(90_000);
  const learners: Awaited<ReturnType<typeof socialLearner>>[] = [];
  const learner = async (name: string) => {
    const entry = await socialLearner(browser, baseURL, name);
    learners.push(entry);
    return entry;
  };

  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    const nam = await learner('Nam');
    await connectLearners(lan, mai);
    await connectLearners(lan, nam);

    await lan.page.goto('/tin-nhan/moi');
    await lan.page.getByLabel('Tên nhóm').fill('Nhóm học nguyên âm');
    await lan.page.getByRole('checkbox', { name: 'Mai' }).check();
    await lan.page.getByRole('button', { name: 'Tạo nhóm' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
    const groupURL = lan.page.url();
    const olderText = 'Tin nhắn trước khi Nam vào nhóm';
    const newerText = 'Cả ba cùng học bài mới';
    await sendChatText(lan.page, olderText);
    await mai.page.goto(groupURL);
    await expect(mai.page.getByText(olderText, { exact: true })).toBeVisible();

    await lan.page.getByRole('button', { name: 'Thông tin nhóm' }).click();
    await lan.page.getByRole('button', { name: 'Thêm thành viên' }).click();
    await lan.page.getByRole('checkbox', { name: 'Nam' }).check();
    await lan.page.getByRole('button', { name: 'Thêm vào nhóm' }).click();
    const members = lan.page.getByRole('list', { name: '3 thành viên' });
    await expect(members.getByText('Nam', { exact: true })).toBeVisible();
    await lan.page.getByRole('button', { name: 'Quay lại' }).click();
    await sendChatText(lan.page, newerText);
    await nam.page.goto(groupURL);
    await expect(nam.page.getByText(newerText, { exact: true })).toBeVisible();
    await expect(nam.page.getByText(olderText, { exact: true })).toHaveCount(0);

    await lan.page.getByRole('button', { name: 'Thông tin nhóm' }).click();
    await lan.page.getByRole('button', { name: 'Rời nhóm', exact: true }).click();
    await lan.page.getByLabel('Người kế nhiệm').selectOption({ label: 'Mai' });
    await lan.page.getByRole('button', { name: 'Có, rời nhóm' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan$/);
    await mai.page.reload();
    await mai.page.getByRole('button', { name: 'Thông tin nhóm' }).click();
    const remaining = mai.page.getByRole('list', { name: '2 thành viên' });
    await expect(remaining.getByRole('listitem').filter({ hasText: 'Mai' })).toContainText('Chủ nhóm');
    await expect(remaining.getByText('Lan', { exact: true })).toHaveCount(0);
  } finally {
    await Promise.all(learners.map(({ context }) => context.close()));
  }
});
