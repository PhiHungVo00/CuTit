import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';
import { solveLesson, VI } from './lesson-helpers';

const enabled = ['VITE_CHAT_ENABLED','VITE_DILIGENCE_ENABLED','CHAT_ENABLED','DILIGENCE_ENABLED'].every(k => process.env[k] === 'true');
const region = (page: Page, en = false) => page.getByRole('region', { name: en ? 'Friend Streak' : 'Chuỗi cùng bạn' });
type Learner = Awaited<ReturnType<typeof socialLearner>>;
test('compact Friend Streak: five real pairs, two locales, keyboard and withdrawal', async ({ browser, baseURL }, info) => {
  test.skip(!enabled || info.project.name !== 'pixel-7');
  test.setTimeout(210_000);
  const people: Learner[] = [];
  const add = async (name: string) => {
    const p = await socialLearner(browser, baseURL, name);
    people.push(p);
    return p;
  };
  const decide = (u: Learner, id: string, action: string, revision: string | null = null) =>
    socialRequest<{ revision: string }>('/v1/diligence/choice', 'POST', u.accessToken,
      { friendshipId: id, action, revision, policy: 'friends-together-v1' });
  try {
    const lan = await add('Lan');
    const page = lan.page;
    const board = region(page);
    await page.setViewportSize({ width: 390, height: 844 });
    for (const name of ['Mai','An','Bảo Nguyễn','Vy','Ngọc']) {
      const peer = await add(name);
      const friend = await connectLearners(lan, peer);
      if (name === 'Mai') {
        await page.goto('/ban-be');
        await expect(board.getByRole('button', { name: 'Mời cùng giữ chuỗi' })).toBeVisible();
        await board.screenshot({ path: info.outputPath('compact-empty.png') });
        await peer.page.goto('/ho-so/nhan-vat');
        await peer.page.locator('.chibi-avatar-option').filter({ hasText: /^Nữ$/ }).click();
        await peer.page.getByRole('button', { name: 'Lưu làm ảnh đại diện' }).click();
        await expect(peer.page).toHaveURL(/\/ho-so$/);
        await expect(peer.page.locator('img[data-profile-photo="true"]')).toBeVisible();
      }
      if (name === 'Ngọc') await decide(peer, friend.id, 'invite');
      else {
        const invite = await decide(lan, friend.id, 'invite');
        await decide(peer, friend.id, 'accept', invite.revision);
      }
    }
    await page.goto('/ban-be');
    const invitation = board.getByRole('listitem').filter({ hasText: 'Ngọc' });
    await expect(invitation.getByRole('button', { name: 'Đồng ý' })).toBeVisible();
    await expect(invitation.getByTestId('paired-streak-days')).toHaveCount(0);
    await expect(invitation.locator('.avatar img')).toHaveCount(0);
    await board.screenshot({ path: info.outputPath('compact-pending.png') });
    await invitation.getByRole('button', { name: 'Đồng ý' }).click();
    await expect(board.getByTestId('paired-streak-days')).toHaveCount(5);
    for (const p of [page, people[1]!.page]) {
      await p.emulateMedia({ reducedMotion: 'reduce' });
      const receipt = p.waitForResponse(r => r.url().endsWith('/v1/diligence/finish') && r.request().method() === 'POST');
      await p.goto('/bai-hoc/u1l2');
      await solveLesson(p, VI);
      expect(await (await receipt).json()).toEqual({ recorded: true });
    }
    await page.goto('/ban-be');
    await expect(board.getByText('1 ngày cùng học', { exact: true })).toBeVisible();
    await expect(board.locator('.avatar img')).toHaveCount(1);
    await board.screenshot({ path: info.outputPath('compact-after-390.png') });
    const row = board.getByRole('listitem').filter({ hasText: 'Mai' });
    const menu = row.getByRole('button', { name: 'Tùy chọn chuỗi với Mai' });
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(row.getByRole('button', { name: 'Giữ chuỗi' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
    await expect(row.getByRole('button', { name: 'Dừng và xóa chuỗi' })).toHaveCount(0);
    for (const en of [false,true]) {
      if (en) {
        await page.goto('/cai-dat/ngon-ngu');
        await page.getByRole('radio', { name: /English/ }).check();
        await page.goto('/ban-be');
      }
      const section = region(page, en);
      for (const width of [320,390,1440]) {
        await page.setViewportSize({ width, height: 844 });
        await expect(section.getByTestId('paired-streak-days')).toHaveCount(5);
        expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        const options = section.getByRole('button', { name: en ? /^Streak options with / : /^Tùy chọn chuỗi với / });
        for (const b of await options.all()) {
          const area = await b.boundingBox();
          expect(area?.width).toBeGreaterThanOrEqual(44);
          expect(area?.height).toBeGreaterThanOrEqual(44);
        }
        const { violations } = await new AxeBuilder({ page }).include('section[aria-label="' + (en ? 'Friend Streak' : 'Chuỗi cùng bạn') + '"]')
          .withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']).analyze();
        expect(violations).toEqual([]);
      }
    }
    await page.getByRole('button', { name: 'Streak options with Mai' }).click();
    await region(page, true).screenshot({ path: info.outputPath('compact-withdraw.png') });
    await page.getByRole('button', { name: 'End and erase streak' }).click();
    await expect(region(page, true).getByTestId('paired-streak-days')).toHaveCount(4);
    await people[1]!.page.goto('/ban-be');
    await expect(region(people[1]!.page).getByTestId('paired-streak-days')).toHaveCount(0);
  } finally { await Promise.all(people.map(p => p.context.close())); }
});
