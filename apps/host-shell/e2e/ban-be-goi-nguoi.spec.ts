import { expect, test } from '@playwright/test';
import { connectLearners, socialLearner, socialRequest } from './ban-be-helpers';

type CallAudioWindow = Window & { ctMusic?: HTMLMediaElement; ctRing?: HTMLMediaElement; ctHeard?: boolean };

test('mời khi mở nguội Tin nhắn: giữ cuộc gọi trước khi tải màn nhận, không chờ chấm góp ý', async ({ browser, baseURL }) => {
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản có bật chat');
  test.setTimeout(60_000);
  const lan = await socialLearner(browser, baseURL, 'Lan');
  const mai = await socialLearner(browser, baseURL, 'Mai');
  // Trình duyệt mới chưa cache module. Giữ màn nhận lại đến khi khung đã đến socket của màn chat.
  const cold = await browser.newContext({ baseURL, locale: 'vi-VN', storageState: await mai.context.storageState(), serviceWorkers: 'block' });
  let resume!: () => void;
  const loaded = new Promise<void>((resolve) => { resume = resolve; });
  try {
    await mai.context.close();
    const friend = await connectLearners(lan, mai);
    const { id } = await socialRequest<{ id: string }>('/v1/chat/conversations', 'POST', lan.accessToken, { peerFriendshipId: friend.id });
    const page = await cold.newPage();
    // Chỉ quan sát phần tử phát thật, không thay play() bằng một kết quả thành công giả.
    await page.addInitScript(() => {
      const nativePlay = HTMLMediaElement.prototype.play;
      const w = window as CallAudioWindow;
      HTMLMediaElement.prototype.play = function () {
        if (this.src.includes('/audio/nhac/')) w.ctMusic = this;
        if (this.src.includes('/audio/sfx/thong-bao.')) {
          w.ctRing = this;
          this.addEventListener('playing', () => { w.ctHeard = true; }, { once: true });
        }
        return nativePlay.call(this);
      };
    });
    const sound = () => page.evaluate(() => {
      const { ctMusic: music, ctRing: ring, ctHeard: heard } = window as CallAudioWindow;
      return { music: !!music && !music.paused && music.currentTime > 0, ringing: !!ring && !ring.paused, heard: !!heard };
    });
    // Phản hồi có thể không tải được; việc nhận cuộc gọi không phụ thuộc vào nó.
    await page.route('**/FeedbackDot-*.js', (route) => route.abort());
    await page.route('**/IncomingCallHost-*.js', async (route) => { await loaded; await route.continue(); });
    const socket = page.waitForEvent('websocket', { predicate: (s) => new URL(s.url()).pathname === '/ws' });
    const ready = socket.then((s) => s.waitForEvent('framereceived', ({ payload }) =>
      typeof payload === 'string' && JSON.parse(payload).t === 'hello_ok'));
    await page.goto('/tin-nhan/' + id, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('textbox', { name: 'Nhập tin nhắn…' })).toBeVisible();
    await ready;
    const nextFrame = async (type: string) => (await socket).waitForEvent('framereceived', ({ payload }) =>
      typeof payload === 'string' && JSON.parse(payload).t === type);
    const start = async () => {
      const frame = nextFrame('call.invite');
      const result = await socialRequest<{ callId: string }>('/v1/calls', 'POST', lan.accessToken, { conversationId: id, kind: 'voice' });
      await frame;
      return result.callId;
    };
    const stop = async (callId: string) => {
      const end = nextFrame('call.end');
      await socialRequest('/v1/calls/' + callId + '/leave', 'POST', lan.accessToken);
      await end;
    };
    const dialog = page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
    const id1 = await start();
    await expect(dialog).toHaveCount(0);
    resume();
    await expect(dialog).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Trả lời' })).toBeVisible();
    expect(await sound()).toEqual({ music: false, ringing: false, heard: false });
    await stop(id1);
    await expect(dialog).toHaveCount(0);
    // Sau một lần chạm thật: chuông thay nhạc trong lúc chờ, từ chối trả loa về nhạc.
    await page.getByRole('textbox', { name: 'Nhập tin nhắn…' }).click();
    await expect.poll(sound).toEqual({ music: true, ringing: false, heard: false });
    await start();
    await expect(dialog).toHaveCount(1);
    await expect.poll(sound).toMatchObject({ music: false, heard: true });
    await dialog.getByRole('button', { name: 'Từ chối' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(sound).toEqual({ music: true, ringing: false, heard: true });
  } finally {
    resume();
    await cold.close();
    await mai.context.close();
    await lan.context.close();
  }
});
