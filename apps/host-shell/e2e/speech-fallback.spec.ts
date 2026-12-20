import { expect, test } from '@playwright/test';

test.use({ serviceWorkers: 'block' });

test('Nghe thử phát gói chung khi trình duyệt không có Web Speech', async ({ page }) => {
  const sample = 'Xin chào, mình là Bé Cu Tít. Hôm nay mình cùng học tiếng Việt nhé!';
  const hash = 'a'.repeat(64);
  await page.addInitScript(() => Reflect.deleteProperty(window, 'speechSynthesis'));
  await page.route('**/audio/packs/chung-*.json', (route) =>
    route.fulfill({ json: { items: { [sample]: hash } }, headers: { 'access-control-allow-origin': '*' } }));
  // WAV PCM 16-bit, mono, 8000 Hz, 0,1 giây im lặng.
  const wav = Buffer.alloc(44 + 1600);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8000, 24);
  wav.writeUInt32LE(16000, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(1600, 40);
  await page.route(`**/audio/${hash}.wav`, (route) => route.fulfill({ body: wav, contentType: 'audio/wav' }));
  await page.goto('/cai-dat/hoc');
  expect(await page.evaluate(() => typeof window.speechSynthesis)).toBe('undefined');
  const audio = page.waitForResponse((response) => response.url().endsWith(`/audio/${hash}.wav`) && response.ok());
  await page.getByRole('button', { name: /Nghe thử/ }).click();
  await audio;
  await expect(page.getByText(/Không phát được giọng đọc|Máy chưa có giọng đọc tiếng Việt/)).toHaveCount(0);
});
