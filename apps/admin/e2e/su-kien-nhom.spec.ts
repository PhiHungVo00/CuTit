import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { AdminEvent } from '@vietlearning/contracts/api/private-event';
import { ADMIN_PORT, GATEWAY_PORT } from '../playwright.config';
import { openNav } from './helpers';

// Bản phát hành bật cờ này (phat-hanh.yml) còn CI thường thì không, nên ca chạy ở workflow su-kien-thach-dau-smoke.yml.
const eventsOn = process.env.VITE_PRIVATE_EVENTS_ENABLED === 'true';
const shots = process.env.E2E_EVENT_SHOTS;
const admin = `http://localhost:${ADMIN_PORT}`;

const words: Array<[string, string[], number]> = [
  ['cà tím', ['carrot', 'eggplant', 'pumpkin', 'cabbage'], 1],
  ['chợ', ['market', 'school', 'river', 'kitchen'], 0],
  ['bao nhiêu', ['where', 'who', 'how much', 'when'], 2],
  ['cảm ơn', ['sorry', 'goodbye', 'hello', 'thank you'], 3],
  ['bà ngoại', ['maternal grandmother', 'younger sister', 'uncle', 'teacher'], 0],
];
const questions = words.map(([prompt, options, correct]) => ({ prompt, options, correct }));
const event = (id: string, title: string, state: AdminEvent['state'], mine: boolean, day: string): AdminEvent => ({
  id, title, state, mine, version: 16, questions, startsAt: `${day}T12:00:00.000Z`, endsAt: `${day}T14:00:00.000Z`,
});

async function mockEvents(page: Page) {
  const events = [
    event('11111111-1111-4111-8111-111111111111', 'Tối thứ Bảy đi chợ quê', 'pending', false, '2099-12-19'),
    event('22222222-2222-4222-8222-222222222222', 'Ôn từ cuối tuần', 'approved', false, '2099-12-20'),
    event('33333333-3333-4333-8333-333333333333', 'Bữa cơm nhà bà', 'draft', true, '2099-12-21'),
  ];
  const writes: string[] = [];
  await page.route(`http://localhost:${GATEWAY_PORT}/**`, (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = {
      'access-control-allow-origin': admin, 'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, OPTIONS',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const send = (json: unknown, status = 200) => route.fulfill({ json, status, headers });
    if (path.endsWith('/auth/refresh')) return send({ accessToken: 'fixture-admin', expiresIn: 600 });
    if (path.endsWith('/session')) return send({ userIdShort: 'owner001', roles: ['owner'] });
    if (path.endsWith('/queue')) return send({ items: [], nextCursor: null, pendingCount: 0 });
    if (path.endsWith('/content/items')) return send({ items: [], total: 0 });
    if (path.endsWith('/private-events') && request.method() === 'GET') return send({ version: 16, events });
    const target = events.find((e) => path.endsWith(`/private-events/${e.id}`));
    if (target && request.method() === 'POST') {
      const { action } = request.postDataJSON() as { action: string };
      writes.push(`${target.id} ${action}`);
      target.state = action === 'approve' ? 'approved' : action === 'publish' ? 'scheduled' : 'pending';
      return send(target);
    }
    return send({ error: 'not_found' }, 404);
  });
  return writes;
}

test('màn Sự kiện nhóm: xem đề, duyệt và chỉ phát hành sau khi xác nhận; không tràn ở 320 px', async ({ page }) => {
  test.skip(!eventsOn, 'cần VITE_PRIVATE_EVENTS_ENABLED');
  if (shots) await mkdir(shots, { recursive: true });
  const capture = async (name: string) => {
    if (shots) await page.screenshot({ path: resolve(shots, name), fullPage: true, animations: 'disabled', scale: 'css' });
  };
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 1280, height: 860 });
  const writes = await mockEvents(page);
  await page.goto(admin);
  const skipGuide = page.getByRole('button', { name: 'Bỏ qua', exact: true });
  await skipGuide.click();
  await openNav(page, 'Người học', 'Sự kiện nhóm');
  await expect(page.getByText('Tối thứ Bảy đi chợ quê')).toBeVisible();
  await page.getByText('Xem đề và đáp án').first().click();
  await expect(page.getByText('✓ eggplant').first()).toBeVisible();
  await capture('su-kien-1-may-tinh-1280.png');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await capture(`su-kien-2-dien-thoai-${width}.png`);
  }

  await page.getByRole('button', { name: 'Duyệt đề', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Phát hành cho mọi nhóm', exact: true })).toHaveCount(2);
  await page.getByRole('button', { name: 'Phát hành cho mọi nhóm', exact: true }).first().click();
  expect(writes).toEqual(['11111111-1111-4111-8111-111111111111 approve']);
  await page.getByRole('button', { name: 'Xác nhận phát hành', exact: true }).click();
  await expect(page.getByText('Đã lên lịch').first()).toBeVisible();
  expect(writes).toEqual([
    '11111111-1111-4111-8111-111111111111 approve', '11111111-1111-4111-8111-111111111111 publish',
  ]);
});
