import { randomBytes } from 'node:crypto';
import { expect, type Browser, type Page } from '@playwright/test';
import { GATEWAY_PORT } from '../playwright.config';
import { WELCOME_SEEN_STATE } from './welcome-state';

const password = 'mat-khau-e2e-9x';

export async function signInSocialLearner(page: Page, handle: string) {
  await page.goto('/dang-nhap');
  await page.getByLabel('Tên đăng nhập').fill(handle);
  await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
  await page.locator('form').getByRole('button', { name: 'Đăng nhập', exact: true }).click();
  await expect(page).toHaveURL(/\/ho-so$/);
}

export async function socialRequest<T>(path: string, method: string, token?: string, body?: unknown): Promise<T> {
  const response = await fetch(`http://localhost:${GATEWAY_PORT}${path}`, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(token ? { authorization: `Bearer ${token}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  expect(response.ok, `${method} ${path}: HTTP ${response.status}`).toBe(true);
  return response.status === 204 ? (undefined as T) : (await response.json()) as T;
}

export async function socialLearner(browser: Browser, baseURL: string | undefined, displayName: string, options: { declareAge?: boolean } = {}) {
  const handle = `nhom.${randomBytes(5).toString('hex')}`;
  const { accessToken } = await socialRequest<{ accessToken: string }>('/v1/auth/register', 'POST', undefined, { username: handle, password });
  await socialRequest('/v1/friends/profile', 'PUT', accessToken, { displayName });
  if (options.declareAge !== false) {
    await socialRequest('/v1/me/age', 'PUT', accessToken, { birthYear: 1990 });
    await socialRequest('/v1/chat/handle', 'PUT', accessToken, { handle });
  }
  const context = await browser.newContext({ storageState: WELCOME_SEEN_STATE, baseURL, locale: 'vi-VN' });
  try {
    const page = await context.newPage();
    await signInSocialLearner(page, handle);
    return { page, context, handle, accessToken };
  } catch (error) {
    await context.close();
    throw error;
  }
}

export async function connectLearners(from: Awaited<ReturnType<typeof socialLearner>>, to: Awaited<ReturnType<typeof socialLearner>>) {
  await socialRequest('/v1/friends/requests', 'POST', from.accessToken, { handle: to.handle });
  const { requests } = await socialRequest<{ requests: { id: string }[] }>('/v1/friends/requests', 'GET', to.accessToken);
  expect(requests).toHaveLength(1);
  return socialRequest<{ id: string }>(`/v1/friends/requests/${requests[0].id}/accept`, 'POST', to.accessToken);
}

export async function sendChatText(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Nhập tin nhắn…' }).fill(text);
  const response = page.waitForResponse((response) => /\/v1\/chat\/conversations\/[^/]+\/messages$/.test(response.url()) && response.request().method() === 'POST');
  await page.getByRole('button', { name: 'Gửi', exact: true }).click();
  expect((await response).ok()).toBe(true);
}
