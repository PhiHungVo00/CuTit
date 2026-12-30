import { expect, test, type Page } from '@playwright/test';
import { connectLearners, socialLearner } from './ban-be-helpers';

test.use({ launchOptions: { args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] } });

type NegotiationEvent = {
  operation: 'local' | 'remote';
  before: RTCSignalingState;
  after?: RTCSignalingState;
  kind?: RTCSdpType;
};
type IceEvents = {
  emitted: number;
  applied: number;
  errors: { name: string; remoteKind?: RTCSdpType }[];
  gatheringErrors: number[];
  descriptions: NegotiationEvent[];
};
const activeSocket = new WeakMap<Page, () => boolean>();
const requireTurnRelay = process.env.E2E_CALL_ICE_POLICY === 'relay';

async function observeMedia(page: Page) {
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== '/ws') return;
    let accepted = false;
    activeSocket.set(page, () => accepted && !socket.isClosed());
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload === 'string' && JSON.parse(payload).t === 'hello_ok') accepted = true;
    });
  });
  await page.addInitScript((forceRelay) => {
    const connections: RTCPeerConnection[] = [];
    const localDescriptionErrors: string[] = [];
    const iceEvents = new WeakMap<RTCPeerConnection, IceEvents>();
    Object.assign(window, { cutitTestPeers: connections, cutitTestLocalErrors: localDescriptionErrors, cutitTestIceEvents: iceEvents });
    const setLocal: (description?: RTCLocalSessionDescriptionInit) => Promise<void> = RTCPeerConnection.prototype.setLocalDescription;
    RTCPeerConnection.prototype.setLocalDescription = async function (description?: RTCLocalSessionDescriptionInit) {
      const event: NegotiationEvent = { operation: 'local', before: this.signalingState, kind: description?.type };
      iceEvents.get(this)?.descriptions.push(event);
      try {
        await setLocal.call(this, description);
        event.after = this.signalingState;
        event.kind ??= this.localDescription?.type;
      } catch (error) {
        localDescriptionErrors.push(error instanceof Error ? error.name : 'UnknownError');
        throw error;
      }
    };
    const setRemote: (description: RTCSessionDescriptionInit) => Promise<void> = RTCPeerConnection.prototype.setRemoteDescription;
    RTCPeerConnection.prototype.setRemoteDescription = async function (description: RTCSessionDescriptionInit) {
      const event: NegotiationEvent = { operation: 'remote', before: this.signalingState, kind: description.type };
      iceEvents.get(this)?.descriptions.push(event);
      await setRemote.call(this, description);
      event.after = this.signalingState;
    };
    const addCandidate: (candidate?: RTCIceCandidateInit | null) => Promise<void> = RTCPeerConnection.prototype.addIceCandidate;
    RTCPeerConnection.prototype.addIceCandidate = async function (candidate?: RTCIceCandidateInit | null) {
      const events = iceEvents.get(this);
      const remoteKind = this.remoteDescription?.type;
      try {
        await addCandidate.call(this, candidate);
        if (events && candidate?.candidate) events.applied++;
      } catch (error) {
        events?.errors.push({ name: error instanceof Error ? error.name : 'UnknownError', remoteKind });
        throw error;
      }
    };
    window.RTCPeerConnection = new Proxy(window.RTCPeerConnection, {
      construct(target, args) {
        if (forceRelay) {
          const config = args[0] as RTCConfiguration | undefined;
          const iceServers = (config?.iceServers ?? []).flatMap((server) => {
            const urls = [server.urls].flat().filter((url) => /^turns?:/i.test(url));
            return urls.length ? [{ ...server, urls }] : [];
          });
          args[0] = { ...config, iceServers, iceTransportPolicy: 'relay' };
        }
        const connection = Reflect.construct(target, args) as RTCPeerConnection;
        const events: IceEvents = { emitted: 0, applied: 0, errors: [], gatheringErrors: [], descriptions: [] };
        iceEvents.set(connection, events);
        connection.addEventListener('icecandidate', ({ candidate }) => {
          if (candidate?.candidate) events.emitted++;
        });
        connection.addEventListener('icecandidateerror', ({ errorCode }) => events.gatheringErrors.push(errorCode));
        connections.push(connection);
        return connection;
      }
    });
  }, requireTurnRelay);
}

async function readCallMedia(page: Page) {
  return page.evaluate(async () => {
    const { cutitTestPeers, cutitTestLocalErrors, cutitTestIceEvents } = window as unknown as {
      cutitTestPeers: RTCPeerConnection[];
      cutitTestLocalErrors: string[];
      cutitTestIceEvents: WeakMap<RTCPeerConnection, IceEvents>;
    };
    const connections = await Promise.all(cutitTestPeers.map(async (peer) => {
      const report = await peer.getStats();
      const stats = [...report.values()];
      const selectedCandidateTypes = stats.filter((row) => row.type === 'transport' && row.selectedCandidatePairId)
        .map((row) => {
          const pair = report.get(row.selectedCandidatePairId);
          return {
            local: report.get(pair?.localCandidateId)?.candidateType as string | undefined,
            remote: report.get(pair?.remoteCandidateId)?.candidateType as string | undefined
          };
        });
      return {
        connection: peer.connectionState,
        ice: peer.iceConnectionState,
        gathering: peer.iceGatheringState,
        signal: peer.signalingState,
        local: peer.localDescription?.type,
        remote: peer.remoteDescription?.type,
        localCandidates: stats.filter((row) => row.type === 'local-candidate').length,
        remoteCandidates: stats.filter((row) => row.type === 'remote-candidate').length,
        candidatePairs: stats.filter((row) => row.type === 'candidate-pair').map(({ state }) => state),
        selectedCandidateTypes,
        iceEvents: cutitTestIceEvents.get(peer),
        sendingAudio: peer.getSenders().some(({ track }) => track?.kind === 'audio'),
        audioBytes: stats.filter((row) => row.type === 'inbound-rtp' && row.kind === 'audio')
          .reduce((sum, row) => sum + (row.bytesReceived ?? 0), 0)
      };
    }));
    return { connections, localDescriptionErrors: cutitTestLocalErrors };
  });
}

function hasIncomingAudio({ connection, audioBytes, selectedCandidateTypes }: Awaited<ReturnType<typeof readCallMedia>>['connections'][number]) {
  return connection === 'connected' && audioBytes > 0 &&
    (!requireTurnRelay || selectedCandidateTypes.some(({ local, remote }) => local === 'relay' && remote === 'relay'));
}

async function waitForIncomingCallSetup(page: Page) {
  // Cổng Tin nhắn có thể kiểm hơn một lần khi client được gắn phiên. Chờ chính chunk gọi đến kiểm xong.
  await expect.poll(() => page.evaluate(() => {
    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const incoming = resources.find(({ name }) => /\/IncomingCallHost-[^/]+\.js$/.test(name));
    return !!incoming && resources.some(({ name, startTime }) => name.endsWith('/v1/chat/settings') && startTime >= incoming.responseEnd);
  }), { timeout: 15_000 }).toBe(true);
  await expect.poll(() => activeSocket.get(page)?.() ?? false, { timeout: 15_000 }).toBe(true);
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

    await waitForIncomingCallSetup(mai.page);

    async function startVoice() {
      await lan.page.getByRole('button', { name: 'Gọi thoại', exact: true }).click();
      await lan.page.getByRole('button', { name: 'Bắt đầu gọi', exact: true }).click();
      const invitation = mai.page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
      await expect(invitation.getByText('Lan', { exact: true })).toBeVisible();
      await expect(invitation.getByText('Cuộc gọi thoại đến', { exact: true })).toBeVisible();
      return invitation;
    }

    const invitation = await startVoice();
    await invitation.getByRole('button', { name: 'Trả lời' }).click();
    await mai.page.getByRole('button', { name: 'Vào cuộc gọi' }).click();
    let media: Awaited<ReturnType<typeof readCallMedia>>[] = [];
    try {
      await expect.poll(async () => {
        media = await Promise.all([readCallMedia(lan.page), readCallMedia(mai.page)]);
        return media.map(({ connections }) => connections.some(hasIncomingAudio));
      }, { timeout: 20_000 }).toEqual([true, true]);
    } finally {
      await info.attach('trang-thai-webrtc', { body: JSON.stringify(media), contentType: 'application/json' });
    }
    await lan.page.getByRole('button', { name: 'Kết thúc cuộc gọi', exact: true }).click();
    // Tự cúp máy thì ở lại màn kết thúc (còn báo cáo được cuộc gọi), bấm mới về tin nhắn.
    await lan.page.getByRole('button', { name: 'Quay lại tin nhắn' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan$/);
    await expect(mai.page.getByText('Cuộc gọi đã kết thúc.', { exact: true })).toBeVisible();
    await mai.page.getByRole('button', { name: 'Quay lại tin nhắn' }).click();
    await lan.page.locator(`a[href="${new URL(conversation).pathname}"]`).click();
    const next = await startVoice();
    await next.getByRole('button', { name: 'Từ chối' }).click();
    await expect(lan.page.getByText('Cuộc gọi bị từ chối.', { exact: true })).toBeVisible();
  } finally {
    for (const context of contexts) await context.close();
  }
});

test('ba bạn gọi thoại, mỗi người nhận âm thanh từ hai người còn lại', async ({ browser, baseURL }, info) => {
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
    const nam = await learner('Nam');
    await connectLearners(lan, mai);
    await connectLearners(lan, nam);

    await lan.page.goto('/tin-nhan/moi');
    await lan.page.getByLabel('Tên nhóm').fill('Nhóm luyện nói');
    await lan.page.getByRole('checkbox', { name: 'Mai' }).check();
    await lan.page.getByRole('checkbox', { name: 'Nam' }).check();
    await lan.page.getByRole('button', { name: 'Tạo nhóm' }).click();
    await expect(lan.page).toHaveURL(/\/tin-nhan\/[a-f0-9-]{36}$/i);
    const groupURL = lan.page.url();
    const callees = [mai.page, nam.page];
    await Promise.all(callees.map(async (page) => {
      await page.goto(groupURL);
      await expect(page.getByRole('heading', { name: 'Nhóm luyện nói' })).toBeVisible();
      await waitForIncomingCallSetup(page);
    }));

    await lan.page.getByRole('button', { name: 'Gọi thoại', exact: true }).click();
    await lan.page.getByRole('button', { name: 'Bắt đầu gọi', exact: true }).click();
    const join = async (page: Page) => {
      const invitation = page.getByRole('alertdialog', { name: 'Cuộc gọi đến' });
      await expect(invitation.getByText('Lan', { exact: true })).toBeVisible();
      await expect(invitation.getByText('Cuộc gọi thoại đến', { exact: true })).toBeVisible();
      await invitation.getByRole('button', { name: 'Trả lời' }).click();
      await page.getByRole('button', { name: 'Vào cuộc gọi' }).click();
    };
    if (process.env.E2E_GROUP_JOIN === 'sequential') {
      // Đối chứng chẩn đoán. Lượt mặc định vẫn kiểm hai người nhận tham gia đồng thời.
      await join(mai.page);
      let twoPeers: Awaited<ReturnType<typeof readCallMedia>>[] = [];
      try {
        await expect.poll(async () => {
          twoPeers = await Promise.all([lan.page, mai.page].map(readCallMedia));
          return twoPeers.every(({ connections }) => connections.some(hasIncomingAudio));
        }, { timeout: 15_000 }).toBe(true);
      } finally {
        await info.attach('trang-thai-webrtc-truoc-nguoi-thu-ba', { body: JSON.stringify(twoPeers), contentType: 'application/json' });
      }
      await join(nam.page);
    } else {
      await Promise.all(callees.map(join));
    }

    let media: Awaited<ReturnType<typeof readCallMedia>>[] = [];
    try {
      await expect.poll(async () => {
        media = await Promise.all([lan.page, ...callees].map(readCallMedia));
        return media.map(({ connections }) => connections.filter(hasIncomingAudio).length);
      }, { timeout: 25_000 }).toEqual([2, 2, 2]);
    } finally {
      await info.attach('trang-thai-webrtc', { body: JSON.stringify(media), contentType: 'application/json' });
    }
    // Mỗi cặp chỉ một bên gửi offer đầu: không có offer đụng độ (rollback ngầm) làm ICE kẹt và mất tiếng khi vào đồng thời
    for (const { connections } of media)
      for (const connection of connections) {
        const events = connection.iceEvents?.descriptions ?? [];
        expect(events.filter(({ operation, kind }) => operation === 'local' && kind === 'offer').length).toBeLessThanOrEqual(1);
        expect(events.filter(({ operation, before, kind }) => operation === 'remote' && kind === 'offer' && before !== 'stable')).toHaveLength(0);
      }

    const namInCall = lan.page.getByRole('listitem', { name: 'Nam', exact: true });
    await expect(namInCall).toBeVisible();
    if (process.env.E2E_GROUP_EXIT === 'close-tab') {
      const an = await learner('An');
      await connectLearners(nam, an);
      const activeCall = nam.page.url();
      await nam.page.close();
      const reopened = await nam.context.newPage();
      const callAn = async () => {
        await reopened.goto('/ban-be');
        await reopened.getByRole('link', { name: 'Nhắn tin với An' }).click();
        await reopened.getByRole('button', { name: 'Gọi thoại', exact: true }).click();
        const call = reopened.waitForResponse((response) => response.url().endsWith('/v1/calls') && response.request().method() === 'POST');
        await reopened.getByRole('button', { name: 'Bắt đầu gọi', exact: true }).click();
        return call;
      };
      const response = await callAn();
      const status = response.status();
      const error = response.ok() ? undefined : ((await response.json()) as { error?: string }).error;
      const namStillInGroup = await namInCall.isVisible();
      let afterLeavingOldCall: number | undefined;
      if (error === 'call_busy') {
        // Đối chứng: vào lại từ URL cũ, gác rõ ràng rồi thử gọi người đang rảnh.
        await reopened.goto(activeCall);
        await reopened.getByRole('button', { name: 'Vào cuộc gọi' }).click();
        await reopened.getByRole('button', { name: 'Kết thúc cuộc gọi', exact: true }).click();
        await expect(namInCall).toHaveCount(0);
        afterLeavingOldCall = (await callAn()).status();
      }
      await info.attach('thoat-tab-va-goi-lai', {
        body: JSON.stringify({ status, error, namStillInGroup, afterLeavingOldCall }),
        contentType: 'application/json'
      });
      await expect(lan.page.getByRole('listitem', { name: 'Mai', exact: true })).toBeVisible();
      expect(status, 'Nam phải gọi được một người đang rảnh sau khi thoát').toBe(200);
      await expect(namInCall).toHaveCount(0);
      return;
    }
    await nam.page.getByRole('button', { name: 'Kết thúc cuộc gọi', exact: true }).click();
    await expect(namInCall).toHaveCount(0);
    await expect(lan.page.getByRole('listitem', { name: 'Mai', exact: true })).toBeVisible();
  } finally {
    for (const context of contexts) await context.close();
  }
});
