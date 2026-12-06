import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

async function observeMedia(page: Page) {
  await page.addInitScript(() => {
    const connections: RTCPeerConnection[] = [];
    const localDescriptionErrors: string[] = [];
    Object.assign(window, { cutitTestPeers: connections, cutitTestLocalErrors: localDescriptionErrors });
    const setLocal = RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription = async function (description?: RTCLocalSessionDescriptionInit) {
      try {
        await setLocal.call(this, description);
      } catch (error) {
        localDescriptionErrors.push(error instanceof Error ? error.name : 'UnknownError');
        throw error;
      }
    };
    window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
      construct(target, args) {
        const connection = Reflect.construct(target, args) as RTCPeerConnection;
        connections.push(connection);
        return connection;
      }
    });
  });
}

async function readCallMedia(page: Page) {
  return page.evaluate(async () => {
    const { cutitTestPeers, cutitTestLocalErrors } = window as Window & {
      cutitTestPeers: RTCPeerConnection[];
      cutitTestLocalErrors: string[];
    };
    const connections = await Promise.all(cutitTestPeers.map(async (peer) => {
      const stats = await peer.getStats();
      return {
        connection: peer.connectionState,
        ice: peer.iceConnectionState,
        signal: peer.signalingState,
        local: peer.localDescription?.type,
        remote: peer.remoteDescription?.type,
        sendingAudio: peer.getSenders().some(({ track }) => track?.kind === 'audio'),
        audioBytes: [...stats.values()].filter((row) => row.type === 'inbound-rtp' && row.kind === 'audio')
          .reduce((sum, row) => sum + (row.bytesReceived ?? 0), 0)
      };
    }));
    return { connections, localDescriptionErrors: cutitTestLocalErrors };
  });
}

test('hai bạn gọi thoại, nhận audio hai chiều và gọi lại được sau khi kết thúc', async ({ browser, baseURL }, info) => {
  test.skip(info.project.name !== 'pixel-7', 'luồng gọi chạy ở Pixel 7');
  test.skip(process.env.VITE_CHAT_ENABLED !== 'true', 'cần bản Host Shell build với VITE_CHAT_ENABLED=true');
  test.setTimeout(90_000);
  const contexts: Array<Awaited<ReturnType<typeof socialLearner>>['context']> = [];
  const learner = async (name: string) => {
    const result = await socialLearner(browser, baseURL, name);
    contexts.push(result.context);
    await observeMedia(result.page);
    return result;
  };
  try {
    const lan = await learner('Lan');
    const mai = await learner('Mai');
    await connectLearners(lan, mai);
    await lan.page.goto('/ban-be');
    await lan.page.getByRole('link', { name: 'Nhắn tin với Mai' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
    const conversation = lan.page.url();
    await mai.page.goto(conversation);

    // App gắn màn gọi đến sau 6 giây. Chờ lần kiểm điều kiện của chính màn đó trước khi gọi.
    await expect.poll(() => mai.page.evaluate(() => performance.getEntriesByType('resource')
      .filter(({ name }) => name.endsWith('/v1/chat/settings')).length), { timeout: 15_000 }).toBeGreaterThanOrEqual(2);

    async function startVoice() {
      await lan.page.getByRole('button', { name: 'Gọi thoại', exact: true }).click();
      await lan.page.getByRole('button', { name: 'Bắt đầu gọi', exact: true }).click();
      const invitation = mai.page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
      await expect(invitation).toContainText('Lan đang gọi thoại cho bạn');
      return invitation;
    }

    const invitation = await startVoice();
    await invitation.getByRole('button', { name: 'Trả lời' }).click();
    await mai.page.getByRole('button', { name: 'Vào cuộc gọi' }).click();
    let media: Awaited<ReturnType<typeof readCallMedia>>[] = [];
    try {
      await expect.poll(async () => {
        media = await Promise.all([readCallMedia(lan.page), readCallMedia(mai.page)]);
        return media.map(({ connections }) => connections.some(({ connection, audioBytes }) => connection === 'connected' && audioBytes > 0));
      }, { timeout: 20_000 }).toEqual([true, true]);
    } finally {
      await info.attach('trang-thai-webrtc', { body: JSON.stringify(media), contentType: 'application/json' });
    }
    await lan.page.getByRole('button', { name: 'Kết thúc cuộc gọi', exact: true }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan$/);
    await expect(mai.page.getByText('Cuộc gọi đã kết thúc.', { exact: true })).toBeVisible();
    await mai.page.getByRole('button', { name: 'Quay lại tin nhắn' }).click();
    await lan.page.locator(`a[href="${new URL(conversation).pathname}"]`).click();
    const next = await startVoice();
    await next.getByRole('button', { name: 'Từ chối' }).click();
    await expect(lan.page.getByText('Cuộc gọi bị từ chối.', { exact: true })).toBeVisible();
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});
