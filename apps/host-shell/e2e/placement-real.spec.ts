import { expect, test, type Locator, type Page, type Route } from '@playwright/test';
import { PlacementNextResponseSchema } from '@vietlearning/contracts/api/endpoints';

const placement = '**/v1/placement/next';
const response = (page: Page) => page.waitForResponse((r) => r.url().endsWith('/v1/placement/next') && r.request().method() === 'POST');
const profile = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('becutit.learner') ?? '{}').state?.profile);

async function chooseCard(radio: Locator) {
  // Người dùng chạm cả thẻ nhãn được thiết kế phủ lên radio, không chạm trực tiếp input trang trí.
  await radio.locator('..').click();
  await expect(radio).toBeChecked();
}

async function enterPlacement(page: Page, language: 'vi' | 'en') {
  await page.goto('/bat-dau');
  await chooseCard(page.locator(`input[name="uilang"][value="${language}"]`));
  const en = language === 'en';
  await chooseCard(page.getByRole('radio', { name: en ? /Travelling in Vietnam/ : /Du lịch Việt Nam/ }));
  await page.getByRole('button', { name: en ? 'Next →' : 'Tiếp →' }).click();
  await chooseCard(page.getByRole('radio', { name: 'English', exact: true }));
  await page.getByRole('button', { name: en ? 'Next →' : 'Tiếp →' }).click();
  await chooseCard(page.getByRole('radio', { name: en ? /Southern/ : /Miền Nam/ }));
  await page.getByRole('button', { name: en ? 'Next →' : 'Tiếp →' }).click();
  await page.getByRole('button', { name: en ? 'I know a little' : 'Tôi đã biết một chút' }).click();
  const pending = response(page);
  await page.getByRole('button', { name: en ? /Take the placement test/ : /Làm bài xếp lớp/ }).click();
  const r = await pending;
  expect(r.status()).toBe(200);
  const step = PlacementNextResponseSchema.parse(await r.json());
  expect(step.finished).toBe(false);
  expect(step.question?.index).toBe(1);
  await expect(page.getByRole('heading', { name: en ? step.question!.promptEn || step.question!.prompt : step.question!.prompt })).toBeVisible();
  return { step, sessionId: r.request().postDataJSON().sessionId as string };
}

test('real placement uses Gateway questions and assigned level (VI), no client-derived result', async ({ page }) => {
  let { step } = await enterPlacement(page, 'vi');
  let answered = 0;
  while (!step.finished && answered < 12) {
    const q = step.question!;
    const pending = response(page);
    await page.getByRole('group', { name: 'Lựa chọn' }).getByRole('button', { name: q.options[0], exact: true }).click();
    const r = await pending;
    expect(r.status()).toBe(200);
    expect(r.request().postDataJSON().answer).toEqual({ questionId: q.id, choice: 0 });
    step = PlacementNextResponseSchema.parse(await r.json());
    answered++;
  }
  expect(answered).toBeGreaterThanOrEqual(8);
  expect(step.finished).toBe(true);
  expect(step.assignedLevel).toBeGreaterThanOrEqual(1);
  expect(step.assignedLevel).toBeLessThanOrEqual(6);
  const level = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'][step.assignedLevel! - 1];
  await expect(page.getByRole('heading', { name: `Trình độ của bạn: ${level}` })).toBeVisible();
  expect((await profile(page))?.onboarded ?? false).toBe(false);
  await page.getByRole('button', { name: 'Bắt đầu học' }).click();
  await expect(page).toHaveURL(/\/$/);
  expect(await profile(page)).toMatchObject({ level: step.assignedLevel, onboarded: true, goal: 'travel', nativeLang: 'en', dialect: 'south', skipIntro: true });
});

test('real placement survives offline, timeout and actual stale HTTP 409 (EN)', async ({ page }) => {
  test.setTimeout(75_000); // includes the client's real 10-second timeout, no synthetic response.
  const { step, sessionId } = await enterPlacement(page, 'en');
  const q = step.question!;
  const choose = () => page.getByRole('group', { name: 'Choices' }).getByRole('button', { name: q.options[0], exact: true }).click();
  const alert = page.getByRole('alert');
  const retry = async () => {
    const pending = response(page);
    await alert.getByRole('button', { name: 'Try again' }).click();
    const r = await pending;
    expect(r.status()).toBe(200);
    expect(r.request().postDataJSON()).toEqual({ sessionId });
    expect(PlacementNextResponseSchema.parse(await r.json()).question).toEqual(q);
    await expect(alert).toHaveCount(0);
    await expect(page.getByRole('heading', { name: q.promptEn || q.prompt })).toBeVisible();
  };

  await page.route(placement, (route) => route.abort('internetdisconnected'), { times: 1 });
  await choose();
  await expect(alert).toContainText('No internet connection. This part needs the network; please try again when you are online.');
  await retry();

  let held: Route | undefined;
  await page.route(placement, (route) => { held = route; }, { times: 1 });
  await choose();
  await expect(alert).toContainText('The server is responding slowly. Please try again.', { timeout: 15_000 });
  expect(held).toBeDefined();
  // The browser's AbortController already expired this request; release the test-held route.
  await held!.abort('failed').catch(() => undefined);
  await retry();

  // Deliberate stale answer fault, not a mocked response: the real Gateway rejects the mismatching question id.
  await page.route(placement, (route) => {
    const body = route.request().postDataJSON();
    return route.continue({ postData: { ...body, answer: { ...body.answer, questionId: 'p999' } } });
  }, { times: 1 });
  const conflict = response(page);
  await choose();
  expect((await conflict).status()).toBe(409);
  await expect(alert).toContainText('This test session has expired. Please start over.');
  expect((await profile(page))?.onboarded ?? false).toBe(false);
  const restart = response(page);
  await alert.getByRole('button', { name: 'Start over' }).click();
  const r = await restart;
  expect(r.status()).toBe(200);
  expect(r.request().postDataJSON().sessionId).not.toBe(sessionId);
  expect(PlacementNextResponseSchema.parse(await r.json()).question?.index).toBe(1);
  await expect(alert).toHaveCount(0);
});
