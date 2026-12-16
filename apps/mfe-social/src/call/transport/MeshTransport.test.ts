import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CallJoinInfo } from '@vietlearning/contracts/api';
import { FIRST_OFFER_WAIT_MS, MeshTransport } from './MeshTransport';
import { FakePc, flush } from './fakePc';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const info: CallJoinInfo = { mode: 'mesh', iceServers: [{ urls: 'stun:stun.example.org' }], maxParticipants: 6 };
const track = (kind: 'audio' | 'video') => ({ kind, stop: vi.fn(), enabled: true, getSettings: () => ({ height: 720 }) });
const local = (video = false) => {
  const tracks = [track('audio'), ...(video ? [track('video')] : [])];
  return { getTracks: () => tracks, getAudioTracks: () => [tracks[0]], getVideoTracks: () => tracks.slice(1) } as unknown as MediaStream;
};

function network(n: number) {
  const listeners = new Map<string, Set<(from: string, d: Record<string, unknown>) => void>>();
  const pcs: { owner: string; peer: string; pc: FakePc }[] = [];
  const transports = Array.from({ length: n }, (_, i) => {
    const me = id(i + 1);
    listeners.set(me, new Set());
    return new MeshTransport({
      selfId: me,
      send: (to, data) => queueMicrotask(() => listeners.get(to)?.forEach((fn) => fn(me, data))),
      onSignal: (fn) => {
        listeners.get(me)!.add(fn);
        return () => void listeners.get(me)!.delete(fn);
      },
      createPc: (_cfg, peerId) => {
        const pc = new FakePc();
        pcs.push({ owner: me, peer: peerId, pc });
        return pc;
      }
    });
  });
  return { transports, pcs, ids: transports.map((_, i) => id(i + 1)) };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('MeshTransport', () => {
  it('6 người => 15 kết nối (30 đầu RTCPeerConnection), tất cả thương lượng xong', async () => {
    const net = network(6);
    for (const t of net.transports) await t.join(info, local());
    for (const t of net.transports) t.setParticipants(net.ids);
    await flush(400);
    expect(net.pcs).toHaveLength(30);
    expect(net.pcs.every((p) => p.pc.signalingState === 'stable')).toBe(true);
    expect(new Set(net.pcs.map((p) => [p.owner, p.peer].sort().join('|'))).size).toBe(15);
  });

  it('ném lỗi nếu thông tin vào cuộc gọi không phải mesh', async () => {
    const net = network(2);
    await expect(net.transports[0]!.join({ mode: 'sfu', url: 'wss://x.example', token: 't', roomName: 'r' }, local())).rejects.toThrow();
  });

  it('một cặp failed => restartIce đúng 1 lần; 15 giây vẫn lỗi => báo không ổn, cặp khác không bị ảnh hưởng', async () => {
    const net = network(3);
    for (const t of net.transports) await t.join(info, local());
    for (const t of net.transports) t.setParticipants(net.ids);
    await flush(200);
    const a = net.transports[0]!;
    const seen: { userId: string; state: string }[][] = [];
    a.on('participants', (p) => seen.push(p));
    const ab = net.pcs.find((p) => p.owner === id(1) && p.peer === id(2))!.pc;
    const ac = net.pcs.find((p) => p.owner === id(1) && p.peer === id(3))!.pc;
    ab.setConn('failed');
    ab.setConn('failed');
    expect(ab.restartIceCalls).toBe(1);
    expect(ac.restartIceCalls).toBe(0);
    await vi.advanceTimersByTimeAsync(15_000);
    const last = seen.at(-1)!;
    expect(last.find((x) => x.userId === id(2))?.state).toBe('unstable');
    expect(last.find((x) => x.userId === id(3))?.state).not.toBe('unstable');
    expect(ac.closed).toBe(false);
    // tự lành: nối lại được thì hết "không ổn"
    ab.setConn('connected');
    expect(seen.at(-1)!.find((x) => x.userId === id(2))?.state).toBe('connected');
  });

  it('setQuality áp chính sách lên sender (thoại + video)', async () => {
    const net = network(2);
    const t = net.transports[0]!;
    await t.join(info, local(true));
    t.setParticipants(net.ids);
    await flush(50);
    t.setQuality(2);
    const [audio, video] = net.pcs[0]!.pc.senders;
    expect(audio!.params.encodings[0]).toMatchObject({ maxBitrate: 32_000 });
    expect(video!.params.encodings[0]).toMatchObject({ maxBitrate: 600_000, maxFramerate: 24, scaleResolutionDownBy: 2 });
    t.setQuality(6);
    expect(video!.params.encodings[0]).toMatchObject({ maxBitrate: 120_000, maxFramerate: 10, scaleResolutionDownBy: 720 / 160 });
  });

  it('đổi camera: thay track hình ở mọi kết nối, không đụng track tiếng, không thương lượng lại (lỗi #4)', async () => {
    const net = network(3);
    const t = net.transports[0]!;
    await t.join(info, local(true));
    net.transports.forEach((x) => void x.join(info, local(true)));
    net.transports.forEach((x) => x.setParticipants(net.ids));
    await flush(80);
    const mine = net.pcs.filter((p) => p.owner === net.ids[0]);
    const offersBefore = mine.map((p) => p.pc.localDescription?.sdp);
    const back = track('video');
    await t.replaceVideoTrack(back as unknown as MediaStreamTrack);
    for (const { pc } of mine) {
      expect(pc.senders.find((x) => x.track.kind === 'video')!.track).toBe(back);
      expect(pc.senders.find((x) => x.track.kind === 'audio')!.track.kind).toBe('audio');
    }
    expect(mine.map((p) => p.pc.localDescription?.sdp)).toEqual(offersBefore);
  });

  it('đếm giây đi qua relay mỗi 5 giây và báo qua sự kiện stats (tổng cộng dồn)', async () => {
    const net = network(2);
    const t = net.transports[0]!;
    const stats: number[] = [];
    t.on('stats', (s) => stats.push(s.relaySeconds));
    await t.join(info, local());
    t.setParticipants(net.ids);
    await flush(50);
    const pc = net.pcs[0]!.pc;
    pc.stats = new Map<string, Record<string, unknown>>([
      ['T', { type: 'transport', selectedCandidatePairId: 'P' }],
      ['P', { type: 'candidate-pair', localCandidateId: 'L' }],
      ['L', { type: 'local-candidate', candidateType: 'relay' }]
    ]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(stats.at(-1)).toBe(10);
  });

  it('offer tới trước khi bên nhận biết người gửi (call.state chậm): giữ lại rồi phát lại, hai bên không kẹt', async () => {
    const net = network(2);
    for (const t of net.transports) await t.join(info, local());
    net.transports[0]!.setParticipants(net.ids); // id nhỏ (impolite) gửi offer trước
    await flush(100);
    net.transports[1]!.setParticipants(net.ids); // bên kia mới biết sau
    await flush(200);
    expect(net.pcs).toHaveLength(2);
    expect(net.pcs.every((p) => p.pc.signalingState === 'stable')).toBe(true);
    expect(net.pcs.some((p) => p.pc.remoteDescription?.type === 'offer')).toBe(true);
    expect(net.pcs.some((p) => p.pc.remoteDescription?.type === 'answer')).toBe(true);
  });

  it('vào nhóm đồng thời: mỗi cặp chỉ MỘT bên gửi offer đầu (impolite), bên kia trả answer có track của mình', async () => {
    const net = network(3);
    for (const t of net.transports) await t.join(info, local());
    for (const t of net.transports) t.setParticipants(net.ids); // cả ba biết nhau cùng lúc
    await flush(400);
    expect(net.pcs).toHaveLength(6);
    for (const { owner, peer, pc } of net.pcs) {
      expect(pc.signalingState).toBe('stable');
      expect(pc.senders, `${owner}→${peer} phải gửi tiếng`).toHaveLength(1);
      const sentOffer = pc.offersMade > 0;
      expect(sentOffer, `${owner}↔${peer}: chỉ id nhỏ gửi offer`).toBe(owner < peer);
      expect(pc.offersMade).toBeLessThanOrEqual(1);
      expect(pc.rollbacks).toBe(0);
    }
  });

  it('bên impolite không bao giờ gửi offer: sau 5000 bên polite tự gửi, cặp vẫn nối được', async () => {
    const net = network(2);
    for (const t of net.transports) await t.join(info, local());
    net.transports[1]!.setParticipants(net.ids); // chỉ bên polite (id lớn) biết người kia
    await flush(100);
    const polite = net.pcs[0]!.pc;
    expect(polite.senders).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(FIRST_OFFER_WAIT_MS);
    await flush(50);
    expect(polite.senders).toHaveLength(1);
    expect(polite.localDescription?.type).toBe('offer');
  });

  it('leave(): đóng mọi kết nối, dừng bộ đếm, không tạo kết nối mới sau đó', async () => {
    const net = network(3);
    for (const t of net.transports) await t.join(info, local());
    for (const t of net.transports) t.setParticipants(net.ids);
    await flush(100);
    net.transports[0]!.leave();
    expect(net.pcs.filter((p) => p.owner === id(1)).every((p) => p.pc.closed)).toBe(true);
    net.transports[0]!.setParticipants(net.ids);
    expect(net.pcs.filter((p) => p.owner === id(1))).toHaveLength(2);
  });
});
