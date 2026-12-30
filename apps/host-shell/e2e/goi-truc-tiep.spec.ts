import { expect, test, type Page } from '@playwright/test';

test.use({
  serviceWorkers: 'block',
  launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] },
});

const sessionId = 'b34a64af-26cd-439a-b3a8-d6f3c548c784';
const tutorText = 'Chào bạn, mình cùng học tiếng Việt nhé!';
const learnerText = 'Chào Cu Tít!';

async function mockLive(page: Page, { enabled = true, disconnect = false, wordsFailures = 0 } = {}) {
  const events = { sessions: 0, ends: 0, audio: 0, photos: 0, transcripts: [] as unknown[] };
  await page.route(/^https?:\/\/[^/]+/, async (route) => {
    const url = new URL(route.request().url());
    if (['localhost', '127.0.0.1'].includes(url.hostname)) await route.fallback();
    else await route.abort();
  });
  await page.route('**/v1/live/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    let json: unknown;
    if (path.endsWith('/status')) {
      json = { enabled, remainingSeconds: enabled ? 600 : 0, maxCallSeconds: 300 };
    } else if (path.endsWith('/session')) {
      events.sessions++;
      json = {
        sessionId, token: 'test-only', url: 'wss://call.invalid/live', model: 'test-model',
        maxSeconds: 300, expiresAt: new Date(Date.now() + 300_000).toISOString(), heartbeatSeconds: 10,
      };
    } else if (path.endsWith('/end')) {
      events.ends++;
      json = { usedSeconds: 3, remainingSeconds: 597 };
    } else if (path.endsWith('/words')) {
      events.transcripts.push(route.request().postDataJSON());
      if (events.transcripts.length <= wordsFailures) {
        await route.fulfill({ status: 503, json: { error: 'live_unavailable' } });
        return;
      }
      json = { newWords: [{ vi: 'tiếng Việt', en: 'Vietnamese' }] };
    } else {
      await route.fulfill({ status: 204 });
      return;
    }
    await route.fulfill({ json });
  });
  await page.routeWebSocket('wss://call.invalid/live?*', (socket) => {
    socket.onMessage((data) => {
      const { setup, realtimeInput } = JSON.parse(String(data));
      if (setup) {
        if (disconnect) {
          void socket.close({ code: 1011, reason: 'Giả lập lỗi nối' });
          return;
        }
        socket.send(JSON.stringify({ setupComplete: {} }));
      }
      if (realtimeInput?.audio && events.audio++ === 0) {
        socket.send(JSON.stringify({ serverContent: {
          inputTranscription: { text: learnerText },
          outputTranscription: { text: tutorText },
          turnComplete: true,
        } }));
      }
      if (realtimeInput?.video?.mimeType === 'image/jpeg') events.photos++;
    });
  });
  return events;
}

const agree = (page: Page) => page.getByRole('button', { name: 'Đồng ý, gọi', exact: true }).click();
const start = (page: Page) => page.getByRole('button', { name: 'Bắt đầu gọi' }).click();
const oldConsent = (page: Page) => page.getByRole('button', { name: 'Đồng ý, ghi âm' });

test('cờ tắt: màn và đồng ý gọi theo lượt như cũ', async ({ page }) => {
  const events = await mockLive(page, { enabled: false });
  await page.goto('/goi-thoai');
  await expect(page.getByTestId('turn-rule')).toHaveText('Mỗi câu nói = 1 lượt');
  await start(page);
  await expect(oldConsent(page)).toBeVisible();
  await expect(page.getByText(/Gọi trực tiếp/)).toHaveCount(0);
  expect(events.sessions).toBe(0);
});

test('đồng ý → nối → hiện phụ đề hai bên → tổng kết có từ mới', async ({ page }) => {
  const events = await mockLive(page);
  await page.goto('/goi-thoai');
  await start(page);
  await agree(page);
  const captions = page.getByRole('log', { name: 'Phụ đề' });
  await expect(captions.getByText(learnerText)).toBeVisible();
  await expect(captions.getByText(tutorText)).toBeVisible();
  await expect(page.getByTestId('live-time')).toHaveText(/Còn [0-5]:\d\d/);
  await expect(page.getByRole('button', { name: /nói chậm lại/i })).toHaveCount(0);
  await page.getByRole('button', { name: 'Gác máy' }).click();
  await expect(page.getByRole('heading', { name: /1 lượt/ })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Từ mới (1)' }).getByText('tiếng việt', { exact: true })).toBeVisible();
  await expect.poll(() => events.ends).toBe(1);
  expect(events.transcripts).toEqual([{ turns: [{ role: 'user', text: learnerText }, { role: 'assistant', text: tutorText }] }]);
});

test('tìm từ lỗi 503 hai lần → báo lỗi, thử lại thủ công → có từ', async ({ page }) => {
  const events = await mockLive(page, { wordsFailures: 2 });
  await page.goto('/goi-thoai');
  await start(page);
  await agree(page);
  await expect(page.getByRole('log', { name: 'Phụ đề' }).getByText(tutorText)).toBeVisible();
  await page.getByRole('button', { name: 'Gác máy' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Đang tìm từ mới…$/ })).toBeVisible();
  await expect(page.getByText('Chưa lấy được từ mới.')).toBeVisible();
  await expect(page.getByText(/Giỏi lắm/)).toHaveCount(0);
  expect(events.transcripts).toHaveLength(2);
  const retry = page.getByRole('button', { name: 'Thử lại', exact: true });
  const box = await retry.boundingBox();
  expect(box?.width).toBeGreaterThanOrEqual(44);
  expect(box?.height).toBeGreaterThanOrEqual(44);
  await retry.click();
  await expect(page.getByRole('region', { name: 'Từ mới (1)' }).getByText('tiếng việt', { exact: true })).toBeVisible();
  expect(events.transcripts).toHaveLength(3);
});

test('chọn gọi cách cũ → hỏi đồng ý ghi âm như thường', async ({ page }) => {
  const events = await mockLive(page);
  await page.goto('/goi-thoai');
  await start(page);
  await page.getByRole('button', { name: 'Gọi cách cũ' }).click();
  await expect(oldConsent(page)).toBeVisible();
  expect(events.sessions).toBe(0);
});

test('lỗi WebSocket khi nối → báo chuyển cách cũ trước khi mở micro', async ({ page }) => {
  const events = await mockLive(page, { disconnect: true });
  await page.goto('/goi-thoai');
  await start(page);
  await agree(page);
  await expect(page.getByTestId('live-fallback')).toHaveText('Gọi trực tiếp chưa nối được, mình gọi theo cách cũ nhé.');
  await expect(oldConsent(page)).toBeVisible();
  await expect.poll(() => events.ends).toBe(1);
  expect(events.audio).toBe(0);
});

test('gọi video gửi hình và ngừng gửi khi tắt camera', async ({ page }) => {
  const events = await mockLive(page);
  await page.goto('/goi-thoai?video=1');
  await page.getByRole('button', { name: 'Gọi video' }).click();
  await expect(page.getByRole('dialog')).toContainText('mỗi giây một hình');
  await agree(page);
  await expect(page.getByLabel('Hình camera của bạn')).toBeVisible();
  await expect.poll(() => events.photos).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Tắt camera' }).click();
  await expect(page.getByLabel('Hình camera của bạn')).toHaveCount(0);
  const photos = events.photos;
  const audio = events.audio;
  // Chờ qua một chu kỳ chụp trong lúc luồng thoại còn chạy.
  await expect.poll(() => events.audio).toBeGreaterThan(audio + 30);
  expect(events.photos).toBe(photos);
  await page.getByRole('button', { name: 'Gác máy' }).click();
  await expect.poll(() => events.ends).toBe(1);
});
