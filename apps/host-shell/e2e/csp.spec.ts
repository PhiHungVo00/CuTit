import { expect, test, type Page } from '@playwright/test';

/**
 * CSP của bản web (kế hoạch SaaS S4.3): `vite preview` gửi đúng header mà Cloudflare Pages đọc từ dist/_headers.
 * Các ca e2e khác cũng chạy dưới CSP này; ở đây kiểm riêng những vi phạm âm thầm (ảnh, chữ, âm thanh bị chặn không làm đỏ ca nào).
 */
const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = seen;
    document.addEventListener('securitypolicyviolation', (e) => seen.push(`${e.violatedDirective} ${e.blockedURI}`));
  });
});

test('CSP: mở các màn chính không có gì bị chặn', async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of ['/', '/luyen-tap-chung', '/phong-thanh', '/ghep-cau', '/hoi-thoai', '/goi-thoai', '/van-hoa', '/xung-ho', '/ban-be', '/ho-so', '/ho-so/nhan-vat', '/dang-nhap', '/cai-dat', '/quyen-rieng-tu', '/dieu-khoan', '/tinh-trang']) {
    const response = await page.goto(path);
    if (path === '/') expect(response?.headers()['content-security-policy']).toContain("default-src 'none'");
    await expect(page.locator('#root')).not.toBeEmpty();
    await page.waitForLoadState('networkidle');
    expect(await violations(page), path).toEqual([]);
  }
});

test('CSP: nạp được bộ thu âm từ Blob, chặn script nội tuyến và máy chủ lạ', async ({ page }) => {
  await page.goto('/');
  // Script nội tuyến của chính app (gắn giao diện trước lần vẽ đầu) vẫn chạy
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await page.evaluate(async () => {
    const url = URL.createObjectURL(new Blob(['registerProcessor("csp-e2e", class extends AudioWorkletProcessor { process() { return false; } });'], { type: 'application/javascript' }));
    await new OfflineAudioContext(1, 128, 44100).audioWorklet.addModule(url);
  });
  expect(await violations(page)).toEqual([]);

  const ran = await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__injected = true';
    document.head.append(script);
    return '__injected' in window;
  });
  expect(ran).toBe(false);
  await expect(page.evaluate(() => fetch('https://example.com/'))).rejects.toThrow();
  expect((await violations(page)).map((v) => v.split(' ')[0])).toEqual(['script-src-elem', 'connect-src']);
});
