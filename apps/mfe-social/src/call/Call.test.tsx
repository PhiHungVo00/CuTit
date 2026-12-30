import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axe from 'axe-core';
import { learnerStore } from '@vietlearning/state';
import { isAudioBusy } from '@vietlearning/shared/audio/focus';
import type { CallJoinInfo, CallParticipant } from '@vietlearning/contracts/api';
import { CallScreen, type CallScreenProps } from './CallScreen';
import { IncomingCall } from './IncomingCall';
import { getActiveCall, setActiveCall } from './activeCall';
import { FakeSfuTransport, FakeTransport } from './transport/FakeTransport';
import type { TransportFactory } from './transport/createTransport';
import type { MediaDeps } from './usePermissions';
import { cMsg } from './i18n';
import { conv, eligibleMe, fakeClient, ids } from '../test/fakeClient';
import type { SocialRest } from '../client/types';

afterEach(() => {
  cleanup();
  setActiveCall(null);
  learnerStore.getState().reset();
  vi.useRealTimers();
});

const CALL = '99999999-9999-4999-8999-999999999999';
const meshInfo: CallJoinInfo = { mode: 'mesh', iceServers: [{ urls: 'stun:stun.example.org' }], maxParticipants: 6 };
const sfuInfo: CallJoinInfo = { mode: 'sfu', url: 'wss://sfu.example.org', token: 'tok', roomName: 'room' };
const P = (userId: string, displayName: string, state: CallParticipant['state'] = 'joined'): CallParticipant => ({ userId, displayName, state });

const mkTrack = (kind: 'audio' | 'video') => ({ kind, enabled: true, stop: vi.fn() });
function mkStream(video = false) {
  const tracks = [mkTrack('audio'), ...(video ? [mkTrack('video')] : [])];
  return { tracks, stream: { removeTrack: (t: never) => tracks.splice(tracks.indexOf(t), 1), addTrack: (t: never) => tracks.push(t), getTracks: () => tracks, getAudioTracks: () => tracks.filter((x) => x.kind === 'audio'), getVideoTracks: () => tracks.filter((x) => x.kind === 'video') } as unknown as MediaStream };
}
const domErr = (name: string) => Object.assign(new Error(name), { name });

interface Setup {
  rest?: Partial<SocialRest>;
  media?: Partial<MediaDeps>;
  props?: Partial<CallScreenProps>;
  mode?: 'mesh' | 'sfu';
  video?: boolean;
}
function setup(o: Setup = {}) {
  const info = o.mode === 'sfu' ? sfuInfo : meshInfo;
  const local = mkStream(o.video);
  const transport = o.mode === 'sfu' ? new FakeSfuTransport() : new FakeTransport();
  const factory: TransportFactory = vi.fn(async () => transport);
  const native = { startCallService: vi.fn(), stopCallService: vi.fn() };
  const media: MediaDeps = { getUserMedia: vi.fn(async () => local.stream), emptyStream: () => mkStream().stream, ...o.media };
  const f = fakeClient({
    me: async () => eligibleMe,
    joinCall: async () => ({ join: info, participants: [P(ids.u1, 'Minh'), P(ids.u2, 'Lan')] }),
    startCall: async () => ({ callId: CALL, join: info }),
    ...o.rest
  });
  const ui = render(
    <MemoryRouter initialEntries={['/goi/' + CALL]}>
      <Routes>
        <Route path="/goi/:id" element={<CallScreen client={f.client} selfId={ids.u1} callId={CALL} native={native} media={media} createTransport={factory} {...o.props} />} />
        <Route path="/tin-nhan" element={<p>danh sách chat</p>} />
      </Routes>
    </MemoryRouter>
  );
  return { ...f, ...ui, local, transport, factory, native, media };
}
const begin = async () => {
  fireEvent.click(await screen.findByRole('button', { name: /Vào cuộc gọi|Bắt đầu gọi|Join call|Start call/ }));
};
const activeUi = async () => await screen.findByRole('group', { name: /Điều khiển cuộc gọi|Call controls/ });

// ---- Bộ test HỢP ĐỒNG: màn gọi chỉ dùng giao diện CallTransport => chạy với bản mesh giả VÀ bản SFU giả ----
describe.each([
  ['FakeTransport (mesh)', 'mesh'],
  ['FakeSfuTransport (sfu)', 'sfu']
] as const)('CallScreen với %s', (_n, mode) => {
  it('vào cuộc gọi: xin micro SAU khi bấm, nối transport, bật dịch vụ nền đúng một lần, báo người trong cuộc', async () => {
    const s = setup({ mode });
    expect(s.media.getUserMedia).not.toHaveBeenCalled(); // quyền xin đúng lúc, không xin khi vừa mở màn
    await begin();
    await activeUi();
    expect(s.media.getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(s.transport.joins).toBe(1);
    expect(s.transport.joinedWith?.mode).toBe(mode);
    expect(s.native.startCallService).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('listitem', { name: 'Lan' })).toBeTruthy();
    if (mode === 'mesh') expect(s.transport.peers).toEqual([ids.u1, ids.u2]);
    else expect(s.transport.peers).toEqual([]); // SFU: màn gọi không phụ thuộc kiểu danh sách người
  });

  it('kết thúc: dừng MỌI track, rời transport, gửi call.leave, tắt dịch vụ nền, gỡ nghe khung; không rò', async () => {
    const s = setup({ mode, video: true, props: { video: true } });
    await begin();
    await activeUi();
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    await screen.findByText('Cuộc gọi đã kết thúc.');
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length === 1)).toBe(true);
    expect(s.transport.leaves).toBe(1);
    expect(s.sent).toContainEqual({ t: 'call.leave', callId: CALL });
    expect(s.native.stopCallService).toHaveBeenCalledTimes(1);
    expect(getActiveCall()).toBeNull();
    // sau khi kết thúc, khung call.state mới không còn ai nghe
    const before = s.transport.peers;
    act(() => s.push({ t: 'call.state', callId: CALL, participants: [P(ids.u1, 'Minh'), P(ids.u3, 'Tom')] }));
    expect(s.transport.peers).toBe(before);
    expect(screen.getByRole('button', { name: 'Báo cáo cuộc gọi' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Quay lại tin nhắn' }));
    await screen.findByText('danh sách chat');
  });

  it('tự cúp khi đã kết nối vẫn mở báo cáo cuộc gọi được', async () => {
    const report = vi.fn(async () => ({ id: '00000000-0000-4000-8000-000000000001' }));
    setup({ mode, rest: { report } });
    await begin();
    await activeUi();
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Báo cáo cuộc gọi' }));
    fireEvent.click(await screen.findByLabelText('Quấy rối, xúc phạm'));
    fireEvent.click(screen.getByRole('button', { name: 'Gửi báo cáo' }));
    await waitFor(() =>
      expect(report).toHaveBeenCalledWith({
        targetType: 'call',
        callId: CALL,
        reportedUserId: ids.u2,
        reason: 'harassment'
      })
    );
  });

  it('mất WebSocket lúc gác máy: vẫn báo máy chủ qua REST leaveCall', async () => {
    const leaveCall = vi.fn(async () => undefined);
    const s = setup({ mode, rest: { leaveCall } });
    await begin();
    await activeUi();
    s.realtime.sendOk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    await screen.findByText('Cuộc gọi đã kết thúc.');
    expect(leaveCall).toHaveBeenCalledWith(CALL);
  });

  it('rời màn (route đổi) giữa cuộc gọi cũng dọn sạch', async () => {
    const s = setup({ mode });
    await begin();
    await activeUi();
    s.unmount();
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length === 1)).toBe(true);
    expect(s.native.stopCallService).toHaveBeenCalledTimes(1);
    expect(s.sent).toContainEqual({ t: 'call.leave', callId: CALL });
  });

  it('call.end từ máy chủ: hiện lý do bằng chữ và dọn dẹp (không gửi call.leave thừa)', async () => {
    const s = setup({ mode });
    await begin();
    await activeUi();
    act(() => s.push({ t: 'call.end', callId: CALL, reason: 'declined' }));
    expect(await screen.findByText('Cuộc gọi bị từ chối.')).toBeTruthy();
    expect(s.transport.leaves).toBe(1);
    expect(s.sent.filter((f) => f.t === 'call.leave')).toHaveLength(0);
  });

  it('báo điều phối âm thanh suốt cuộc gọi (nhạc nền dừng) và nhả khi kết thúc', async () => {
    setup({ mode });
    expect(isAudioBusy()).toBe(false);
    await begin();
    await activeUi();
    expect(isAudioBusy()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    await screen.findByText('Cuộc gọi đã kết thúc.');
    expect(isAudioBusy()).toBe(false);
  });

  it('tắt tiếng đổi track.enabled; bật/tắt camera chỉ hiện khi có camera', async () => {
    const s = setup({ mode, video: true, props: { video: true } });
    s.media.getUserMedia = vi.fn(async () => s.local.stream);
    await begin();
    await activeUi();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt tiếng' }));
    expect(s.local.tracks[0]!.enabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Tắt camera' }));
    expect(s.local.tracks[1]!.enabled).toBe(false);
    expect(screen.getByRole('button', { name: 'Bật camera' })).toBeTruthy();
  });
});

describe('CallScreen: bắt đầu cuộc gọi, ICE, lỗi', () => {
  it('bắt đầu cuộc gọi mới: gọi startCall, lấy ICE mới từ Gateway, báo hết ngân sách TURN nhưng vẫn gọi', async () => {
    const getIceServers = vi.fn(async () => ({ iceServers: [{ urls: 'turn:t.example.org', username: 'u', credential: 'c' }], relayAvailable: false, ttlSec: 3600 }));
    const s = setup({ rest: { getIceServers }, props: { callId: undefined, start: { conversationId: ids.c1, kind: 'voice' } } });
    await begin();
    await activeUi();
    expect(getIceServers).toHaveBeenCalledWith(CALL);
    expect((s.transport.joinedWith as { iceServers: unknown[] }).iceServers[0]).toMatchObject({ urls: 'turn:t.example.org' });
    expect(screen.getByText('Gọi qua mạng này có thể không kết nối được.')).toBeTruthy();
    expect(screen.getByText('Đang đổ chuông…')).toBeTruthy(); // mới có mình mình
  });

  it('người được mời nhấc máy trong lúc người gọi còn chờ ICE: không mất call.state, vẫn nối với người đó', async () => {
    let release!: () => void;
    const getIceServers = vi.fn(() => new Promise<{ iceServers: never[]; relayAvailable: boolean; ttlSec: number }>((res) => (release = () => res({ iceServers: [], relayAvailable: true, ttlSec: 3600 }))));
    const s = setup({ rest: { getIceServers }, props: { callId: undefined, start: { conversationId: ids.c1, kind: 'voice' } } });
    await begin();
    await waitFor(() => expect(getIceServers).toHaveBeenCalled());
    act(() => s.push({ t: 'call.state', callId: CALL, participants: [P(ids.u1, 'Minh'), P(ids.u2, 'Lan')] }));
    await act(async () => release());
    await activeUi();
    expect(s.transport.peers).toEqual([ids.u1, ids.u2]);
    expect(screen.getByRole('listitem', { name: 'Lan' })).toBeTruthy();
  });

  it('rời màn khi startCall còn chờ: cuộc gọi vừa tạo được rời ở máy chủ, không tạo transport', async () => {
    let finish!: () => void;
    const leaveCall = vi.fn(async () => undefined);
    const startCall = vi.fn(() => new Promise<{ callId: string; join: CallJoinInfo }>((res) => (finish = () => res({ callId: CALL, join: meshInfo }))));
    const s = setup({ rest: { startCall, leaveCall }, props: { callId: undefined, start: { conversationId: ids.c1, kind: 'voice' } } });
    await begin();
    await waitFor(() => expect(startCall).toHaveBeenCalled());
    s.unmount();
    await act(async () => finish());
    await waitFor(() => expect(leaveCall).toHaveBeenCalledWith(CALL));
    expect(s.factory).not.toHaveBeenCalled();
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length >= 1)).toBe(true);
  });

  it('rời màn khi đang chờ ICE: không tạo transport (không rò nghe khung/bộ đếm), vẫn rời ở máy chủ', async () => {
    let release!: () => void;
    const leaveCall = vi.fn(async () => undefined);
    const getIceServers = vi.fn(() => new Promise<{ iceServers: never[]; relayAvailable: boolean; ttlSec: number }>((res) => (release = () => res({ iceServers: [], relayAvailable: true, ttlSec: 3600 }))));
    const s = setup({ rest: { getIceServers, leaveCall } });
    await begin();
    await waitFor(() => expect(getIceServers).toHaveBeenCalled());
    s.unmount();
    await act(async () => release());
    await waitFor(() => expect(leaveCall).toHaveBeenCalled());
    expect(s.factory).not.toHaveBeenCalled();
  });

  it.each([
    ['call_full', 'Cuộc gọi đã đủ người (6).'],
    ['call_busy', 'Bạn đang trong một cuộc gọi khác.'],
    ['call_rate', 'Bạn gọi hơi nhiều. Hãy thử lại sau một lúc.']
  ])('lỗi %s: báo rõ bằng chữ, nhả micro, không treo', async (code, text) => {
    const s = setup({ rest: { joinCall: () => Promise.reject(Object.assign(new Error('x'), { status: 409, code })) } });
    await begin();
    expect(await screen.findByText(text)).toBeTruthy();
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length >= 1)).toBe(true);
    expect(s.native.startCallService).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Vào cuộc gọi' })).toBeTruthy(); // thử lại được
  });

  it.each(['age_unknown', 'minor'] as const)('phản hồi tuổi cũ (%s) vẫn hiện nút vào cuộc gọi', async (ineligible) => {
    const joinCall = vi.fn();
    const s = setup({ rest: { me: async () => ({ ...eligibleMe, ineligible }), joinCall } });
    expect(await screen.findByRole('button', { name: 'Vào cuộc gọi' })).toBeTruthy();
    expect(s.media.getUserMedia).not.toHaveBeenCalled();
    expect(joinCall).not.toHaveBeenCalled();
  });

  it('chuỗi vi + en', async () => {
    learnerStore.getState().setPreferences({ uiLanguage: 'en' });
    setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Join call' }));
    expect(await screen.findByRole('button', { name: 'End call' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mute' })).toBeTruthy();
    expect(cMsg('call.accept')).toBe('Answer');
    learnerStore.getState().setPreferences({ uiLanguage: 'vi' });
    expect(cMsg('call.accept')).toBe('Trả lời');
  });

  it('chưa kết nối: bấm quay lại thì rời màn ngay, không dừng ở màn kết thúc', async () => {
    setup();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Quay lại tin nhắn' }))[0]!);
    await screen.findByText('danh sách chat');
    expect(screen.queryByRole('button', { name: 'Báo cáo cuộc gọi' })).toBeNull();
  });

  it('axe-core: điều khiển cuộc gọi đủ nhãn, không vi phạm nghiêm trọng', async () => {
    const s = setup({ video: true, props: { video: true } });
    await begin();
    await activeUi();
    const { violations } = await axe.run(s.container, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'], rules: { 'color-contrast': { enabled: false } } });
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);
  });
});

describe('CallScreen: quyền micro/camera', () => {
  it('micro bị từ chối: hướng dẫn mở Cài đặt, vào được ở chế độ chỉ nghe', async () => {
    const openSettings = vi.fn();
    const empty = mkStream();
    const s = setup({ media: { getUserMedia: vi.fn(() => Promise.reject(domErr('NotAllowedError'))), openSettings, emptyStream: () => empty.stream } });
    await begin();
    expect(await screen.findByText('Chưa có quyền dùng micro')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Mở Cài đặt' }));
    expect(openSettings).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Vào ở chế độ chỉ nghe' }));
    await activeUi();
    expect(s.transport.joins).toBe(1);
    expect(s.transport.local).toBe(empty.stream);
    expect(screen.getByText('Chế độ chỉ nghe: người khác không nghe thấy bạn')).toBeTruthy();
  });

  it('camera bị AR giữ: giải phóng rồi xin lại, được cả hình', async () => {
    const order: string[] = [];
    const v = mkStream(true);
    let n = 0;
    const getUserMedia = vi.fn(async () => {
      order.push('gum');
      if (n++ === 0) throw domErr('NotReadableError');
      return v.stream;
    });
    const releaseCamera = vi.fn(() => void order.push('release'));
    setup({ video: true, props: { video: true }, media: { getUserMedia, releaseCamera } });
    await begin();
    await activeUi();
    expect(order).toEqual(['gum', 'release', 'gum']);
    expect(screen.getByRole('button', { name: 'Tắt camera' })).toBeTruthy();
  });

  it('camera bị từ chối nhưng micro được: vào chỉ có tiếng kèm thông báo', async () => {
    const a = mkStream();
    const getUserMedia = vi.fn(async (c: MediaStreamConstraints) => {
      if (c.video) throw domErr('NotAllowedError');
      return a.stream;
    });
    setup({ video: true, props: { video: true }, media: { getUserMedia } });
    await begin();
    await activeUi();
    expect(screen.getByText('Chưa có quyền camera nên cuộc gọi chỉ có tiếng.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /camera/i })).toBeNull();
  });

  it('5 người trở lên: camera tự tắt, bật tay được', async () => {
    const six = [P(ids.u1, 'Minh'), P(ids.u2, 'A'), P(ids.u3, 'B'), P(ids.f1, 'C'), P(ids.f2, 'D')];
    const s = setup({ video: true, props: { video: true }, rest: { joinCall: async () => ({ join: meshInfo, participants: six }) } });
    await begin();
    await activeUi();
    expect(s.local.tracks[1]!.enabled).toBe(false);
    expect(s.local.tracks[1]!.stop).toHaveBeenCalled();
    expect(screen.getByText(/camera tắt sẵn/)).toBeTruthy();
    const next = mkStream(true);
    vi.mocked(s.media.getUserMedia).mockResolvedValueOnce(next.stream);
    fireEvent.click(screen.getByRole('button', { name: 'Bật camera' }));
    await waitFor(() => expect(s.local.tracks[1]).toBe(next.tracks[1]));
    expect(next.tracks[1]!.enabled).toBe(true);
    expect(s.transport.quality.at(-1)).toBe(5);
  });
});

describe('IncomingCall', () => {
  const invite = { t: 'call.invite' as const, callId: CALL, cid: ids.c1, kind: 'voice' as const, from: { id: ids.u2, displayName: 'Lan' } };
  const mount = (f: ReturnType<typeof fakeClient>) =>
    render(
      <MemoryRouter initialEntries={['/tin-nhan']}>
        <IncomingCall client={f.client} />
        <Routes>
          <Route path="/tin-nhan" element={<p>chat</p>} />
          <Route path="/goi/:id" element={<p>màn gọi</p>} />
        </Routes>
      </MemoryRouter>
    );

  it('trả lời => vào màn gọi; từ chối => call.decline; hết 45 giây tự tắt', async () => {
    const f = fakeClient();
    mount(f);
    act(() => f.push(invite));
    expect(screen.getByText('Lan')).toBeTruthy();
    expect(screen.getByText('Cuộc gọi thoại đến')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(f.sent).toContainEqual({ t: 'call.decline', callId: CALL });
    expect(screen.queryByRole('alertdialog')).toBeNull();

    act(() => f.push(invite));
    fireEvent.click(screen.getByRole('button', { name: 'Trả lời' }));
    expect(await screen.findByText('màn gọi')).toBeTruthy();
  });

  it('từ chối khi mất WebSocket: vẫn báo qua REST declineCall', () => {
    const declineCall = vi.fn(async () => undefined);
    const f = fakeClient({ declineCall });
    f.realtime.sendOk = false;
    mount(f);
    act(() => f.push(invite));
    fireEvent.click(screen.getByRole('button', { name: 'Từ chối' }));
    expect(declineCall).toHaveBeenCalledWith(CALL);
  });

  it('hết 45 giây không ai bấm: tự tắt', () => {
    vi.useFakeTimers();
    const f = fakeClient();
    mount(f);
    act(() => f.push(invite));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(44_000));
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    act(() => void vi.advanceTimersByTime(1_500));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('đang trong cuộc gọi khác: tự từ chối (call_busy phía máy chủ), không đổ chuông', () => {
    setActiveCall('11111111-aaaa-4aaa-8aaa-111111111111');
    const f = fakeClient();
    mount(f);
    act(() => f.push(invite));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(f.sent).toContainEqual({ t: 'call.decline', callId: CALL });
  });

  it('người gọi dập máy (call.end) => lời mời biến mất', () => {
    const f = fakeClient();
    mount(f);
    act(() => f.push(invite));
    act(() => f.push({ t: 'call.end', callId: CALL, reason: 'hangup' }));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});

void waitFor;

// ---- Cầu nối native (Task 16): quyền, nút Kết thúc trên thông báo, loa, giữ báo hiệu khi ra nền ----
describe('CallScreen với cầu nối native', () => {
  function nativeFake() {
    let hang: (() => void) | undefined;
    let route: ((r: string) => void) | undefined;
    const offHang = vi.fn();
    const order: string[] = [];
    const native = {
      startCallService: vi.fn(),
      stopCallService: vi.fn(),
      requestCallPermissions: vi.fn(async () => void order.push('perm')),
      setSpeaker: vi.fn(),
      onHangup: vi.fn((cb: () => void) => ((hang = cb), offHang)),
      onAudioRouteChanged: vi.fn((cb: (r: string) => void) => ((route = cb), () => undefined))
    };
    return { native, order, offHang, hang: () => hang?.(), route: (r: string) => route?.(r) };
  }

  it('xin quyền native SAU khi bấm và TRƯỚC khi lấy micro; thông báo có nút Kết thúc và loại cuộc gọi', async () => {
    const n = nativeFake();
    const local = mkStream();
    const getUserMedia = vi.fn(async () => (n.order.push('media'), local.stream));
    setup({ props: { native: n.native }, media: { getUserMedia } });
    expect(n.native.requestCallPermissions).not.toHaveBeenCalled();
    await begin();
    await activeUi();
    expect(n.order).toEqual(['perm', 'media']);
    expect(n.native.requestCallPermissions).toHaveBeenCalledWith({ video: false });
    expect(n.native.startCallService).toHaveBeenCalledWith(expect.objectContaining({ video: false, hangupLabel: 'Kết thúc cuộc gọi' }));
  });

  it('bấm Kết thúc trên thông báo: dọn như gác máy và dừng ở màn kết thúc', async () => {
    const n = nativeFake();
    const s = setup({ props: { native: n.native } });
    await begin();
    await activeUi();
    act(() => n.hang());
    await screen.findByText('Cuộc gọi đã kết thúc.');
    expect(s.sent).toContainEqual({ t: 'call.leave', callId: CALL });
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length === 1)).toBe(true);
    expect(n.native.stopCallService).toHaveBeenCalledTimes(1);
    expect(n.offHang).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Báo cáo cuộc gọi' })).toBeTruthy();
  });

  it('đổi loa trong/ngoài; hệ thống đổi tuyến thì nút cập nhật theo', async () => {
    const n = nativeFake();
    setup({ props: { native: n.native } });
    await begin();
    await activeUi();
    const btn = () => screen.getByRole('button', { name: 'Loa ngoài' });
    expect(btn().getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(btn());
    expect(n.native.setSpeaker).toHaveBeenCalledWith(true);
    act(() => n.route('speaker'));
    expect(btn().getAttribute('aria-pressed')).toBe('true');
    act(() => n.route('bluetooth'));
    expect(btn().getAttribute('aria-pressed')).toBe('false');
  });

  it('web (không có setSpeaker): không có nút loa', async () => {
    setup();
    await begin();
    await activeUi();
    expect(screen.queryByRole('button', { name: 'Loa ngoài' })).toBeNull();
  });

  it('giữ báo hiệu khi ra nền suốt cuộc gọi, nhả khi kết thúc', async () => {
    const release = vi.fn();
    const hold = vi.fn(() => release);
    const s = setup();
    s.client.realtime.holdBackground = hold;
    await begin();
    await activeUi();
    expect(hold).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    await screen.findByText('Cuộc gọi đã kết thúc.');
    expect(release).toHaveBeenCalledTimes(1);
  });
});

describe('báo hiệu đến sớm', () => {
  it('call.signal đến TRƯỚC khi transport kịp nghe (đang xin ICE) không bị mất, giữ đúng thứ tự', async () => {
    const got: unknown[] = [];
    const sig = (n: number, callId = CALL) => ({ t: 'call.signal' as const, callId, from: ids.u2, data: { n } });
    let push: ((f: ReturnType<typeof sig>) => void) | undefined;
    const factory: TransportFactory = vi.fn(async (_info: unknown, deps: Parameters<TransportFactory>[1]) => {
      deps.onSignal((_from: string, data: Record<string, unknown>) => got.push(data.n));
      return new FakeTransport();
    });
    const s = setup({
      rest: {
        getIceServers: async () => {
          push!(sig(1));
          push!(sig(9, '88888888-8888-4888-8888-888888888888'));
          push!(sig(2));
          return { iceServers: [], relayAvailable: true, ttlSec: 60 };
        }
      },
      props: { createTransport: factory }
    });
    push = (f) => s.push(f);
    await begin();
    await activeUi();
    act(() => s.push(sig(3)));
    expect(got).toEqual([1, 2, 3]);
  });
});

describe('mở thẳng màn gọi (deep link, app mở nguội)', () => {
  it('tự nối WebSocket trước khi vào cuộc gọi (không dựa vào màn chat đã nối)', async () => {
    const s = setup();
    const connect = vi.fn();
    s.client.realtime.connect = connect;
    await begin();
    await activeUi();
    expect(connect).toHaveBeenCalled();
  });
});

describe('chờ WebSocket trước khi vào cuộc gọi', () => {
  it('chưa online thì chưa join (offer/ICE gửi lúc này sẽ mất); online rồi mới join', async () => {
    const joinCall = vi.fn(async () => ({ join: meshInfo, participants: [P(ids.u1, 'Minh'), P(ids.u2, 'Lan')] }));
    const s = setup({ rest: { joinCall } });
    (s.client.realtime as unknown as { state: string }).state = 'connecting';
    const fns = new Set<(x: 'online') => void>();
    s.client.realtime.onState = ((fn: (x: 'online') => void) => (fns.add(fn), () => void fns.delete(fn))) as never;
    await begin();
    await waitFor(() => expect(fns.size).toBe(1));
    expect(joinCall).not.toHaveBeenCalled();
    act(() => fns.forEach((fn) => fn('online')));
    await activeUi();
    expect(joinCall).toHaveBeenCalledTimes(1);
    expect(fns.size).toBe(0);
  });

  it('thông báo dịch vụ nền ghi tên người đang gọi cùng', async () => {
    const s = setup();
    await begin();
    await activeUi();
    expect(s.native.startCallService).toHaveBeenCalledWith(expect.objectContaining({ peerName: 'Lan' }));
  });
});

describe('phiên đổi / bị kết thúc giữa cuộc gọi', () => {
  function sessionFake() {
    let change: ((e: { userId: string | null; reason: string }) => void) | undefined;
    let before: (() => Promise<void>) | undefined;
    const offChange = vi.fn();
    const offBefore = vi.fn();
    return {
      offChange,
      offBefore,
      session: {
        onUserChange: (cb: typeof change) => ((change = cb), offChange),
        onBeforeEnd: (cb: typeof before) => ((before = cb), offBefore)
      },
      change: (userId: string | null, reason: string) => act(() => change?.({ userId, reason })),
      beforeEnd: () => act(async () => void (await before?.()))
    };
  }
  it.each(['switch', 'logout'])('hủy lượt tra tên khi %s, bỏ phản hồi cũ', async mode => {
    const f = sessionFake();
    let resolve!: (c: ReturnType<typeof conv>) => void;
    const getConversation = vi.fn<SocialRest['getConversation']>(() => new Promise(r => { resolve = r; }));
    setup({ rest: { getConversation }, props: { session: f.session, invitedConversationId: ids.c1 } });
    await waitFor(() => expect(getConversation).toHaveBeenCalledOnce());
    if (mode === 'switch') f.change(ids.u3, 'signed-in');
    else await f.beforeEnd();
    expect(getConversation.mock.calls[0]![1]?.aborted).toBe(true);
    await act(async () => resolve(conv({ id: ids.c1 })));
    expect(screen.queryByText('Minh')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Vào cuộc gọi' })).toBeNull();
  });

  async function active() {
    const f = sessionFake();
    const leaveCall = vi.fn(async () => undefined);
    const s = setup({ rest: { leaveCall }, props: { session: f.session } });
    await begin();
    await activeUi();
    return { f, s, leaveCall };
  }

  it.each([
    [null, 'remote-deleted'],
    [null, 'merged-elsewhere'],
    [null, 'signed-out'],
    ['77777777-7777-4777-8777-777777777777', 'signed-in'],
    [ids.u1, 'pending-deletion']
  ])('userId=%s (%s): tắt micro, rời transport, tắt dịch vụ nền, KHÔNG gọi máy chủ bằng phiên mới', async (userId, reason) => {
    const { f, s, leaveCall } = await active();
    f.change(userId, reason);
    await screen.findByText(cMsg('call.endedSession'));
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length === 1)).toBe(true);
    expect(s.transport.leaves).toBe(1);
    expect(s.native.stopCallService).toHaveBeenCalledTimes(1);
    expect(leaveCall).not.toHaveBeenCalled();
    expect(getActiveCall()).toBeNull();
  });

  it('cùng người dùng (vd. vừa khôi phục phiên): cuộc gọi vẫn chạy', async () => {
    const { f, s } = await active();
    f.change(ids.u1, 'recovered');
    expect(s.transport.leaves).toBe(0);
  });

  it('đăng xuất ngay trên máy này: rời cuộc gọi TRƯỚC khi mất phiên (máy chủ không giữ ta trong cuộc gọi)', async () => {
    const { f, s, leaveCall } = await active();
    await f.beforeEnd();
    expect(leaveCall).toHaveBeenCalledTimes(1);
    expect(s.native.stopCallService).toHaveBeenCalledTimes(1);
    expect(s.local.tracks.every((x) => x.stop.mock.calls.length === 1)).toBe(true);
  });

  it('rời màn thì gỡ nghe phiên', async () => {
    const { f, s } = await active();
    s.unmount();
    expect(f.offChange).toHaveBeenCalled();
    expect(f.offBefore).toHaveBeenCalled();
  });
});

// ---- Lỗi #4 điện thoại thật: gọi video không đổi được camera trước/sau ----
describe('Đổi camera trước/sau', () => {
  // getUserMedia chưa trả về: kiểm trạng thái NGAY KHI giao track cho transport.
  async function pendingFlip(rear = false, fallback = false) {
    const s = setup({ video: true, props: { video: true } });
    const old = s.local.stream.getVideoTracks()[0]!;
    Object.assign(old, { getSettings: () => ({ facingMode: rear ? 'environment' : 'user' }) });
    const current = [old];
    Object.assign(s.local.stream, {
      getVideoTracks: () => current,
      removeTrack: (t: MediaStreamTrack) => current.splice(current.indexOf(t), 1),
      addTrack: (t: MediaStreamTrack) => current.push(t)
    });
    const sent: boolean[] = [];
    Object.assign(s.transport, { replaceVideoTrack: async (t: MediaStreamTrack) => { sent.push(t.enabled); } });
    await begin();
    await activeUi();
    const gum = vi.mocked(s.media.getUserMedia);
    if (fallback) gum.mockRejectedValueOnce(domErr('OverconstrainedError'));
    let resolve!: (stream: MediaStream) => void;
    const pending = new Promise<MediaStream>((done) => { resolve = done; });
    gum.mockReturnValueOnce(pending);
    fireEvent.click(screen.getByRole('button', { name: 'Đổi camera' }));
    if (fallback) await waitFor(() => expect(gum).toHaveBeenCalledTimes(3));
    const next = mkStream(true).stream;
    const finish = () => act(async () => { resolve(next); });
    return { s, gum, sent, finish, track: next.getVideoTracks()[0]! };
  }

  it.each([false, true])('tắt lúc đang đổi: không gửi hình dù phải mở lại camera cũ (dự phòng: %s)', async (fallback) => {
    const { sent, finish, track, gum } = await pendingFlip(false, fallback);
    fireEvent.click(screen.getByRole('button', { name: 'Tắt camera' }));
    await finish();
    expect(sent).toEqual([]); // không gửi cả track đã tắt
    expect(track.enabled).toBe(false);
    expect(track.stop).toHaveBeenCalledTimes(1);
    gum.mockResolvedValueOnce(mkStream(true).stream);
    fireEvent.click(screen.getByRole('button', { name: 'Bật camera' }));
    await waitFor(() => expect(sent).toEqual([true]));
    expect(track.enabled).toBe(false);
  });

  it('tắt rồi bật lại lúc đang đổi: giữ lựa chọn cuối cùng', async () => {
    const { finish, sent } = await pendingFlip();
    fireEvent.click(screen.getByRole('button', { name: 'Tắt camera' }));
    fireEvent.click(screen.getByRole('button', { name: 'Bật camera' }));
    await finish();
    expect(sent).toEqual([true]);
  });

  it('đủ 5 người lúc đang đổi: vẫn áp dụng tự tắt camera', async () => {
    const { s, finish, sent, track } = await pendingFlip();
    const participants = [P(ids.u1, 'Minh'), P(ids.u2, 'A'), P(ids.u3, 'B'), P(ids.f1, 'C'), P(ids.f2, 'D')];
    act(() => s.push({ t: 'call.state', callId: CALL, participants }));
    await finish();
    expect(sent).toEqual([]);
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Bật camera' })).toBeTruthy();
  });

  it.each([false, true])('mở đầu bằng camera sau: đổi sang trước, dự phòng đúng hướng cũ (%s)', async (fallback) => {
    const { gum, finish } = await pendingFlip(true, fallback);
    await finish();
    const directions = fallback ? ['user', 'environment'] : ['user'];
    expect(gum.mock.calls.slice(1).map(([c]) => c)).toEqual(directions.map(exact => ({ video: { facingMode: { exact } } })));
  });

  it('rời cuộc gọi khi đang đổi: dừng track mới, không gửi hình', async () => {
    const { finish, track, sent } = await pendingFlip();
    fireEvent.click(screen.getByRole('button', { name: 'Kết thúc cuộc gọi' }));
    await finish();
    expect(track.stop).toHaveBeenCalledTimes(1);
    expect(sent).toEqual([]);
  });

  it('bấm Đổi camera: tắt camera cũ trước, mở camera sau, thay track gửi đi mà không gọi lại', async () => {
    const back = mkTrack('video');
    const s = setup({ video: true, props: { video: true } });
    const gum = s.media.getUserMedia as ReturnType<typeof vi.fn>;
    await begin();
    await activeUi();
    const old = s.local.tracks.find((x) => x.kind === 'video')!;
    gum.mockImplementationOnce(async () => ({ getTracks: () => [back], getVideoTracks: () => [back], getAudioTracks: () => [] }) as unknown as MediaStream);
    const swaps: unknown[] = [];
    (s.transport as unknown as { replaceVideoTrack: (t: unknown) => Promise<void> }).replaceVideoTrack = async (t) => void swaps.push(t);
    const stream = s.local.stream as unknown as { removeTrack?: unknown; addTrack?: unknown };
    stream.removeTrack = vi.fn((t: unknown) => s.local.tracks.splice(s.local.tracks.indexOf(t as never), 1));
    stream.addTrack = vi.fn((t: unknown) => s.local.tracks.push(t as never));
    fireEvent.click(screen.getByRole('button', { name: 'Đổi camera' }));
    await waitFor(() => expect(swaps).toEqual([back]));
    expect(old.stop).toHaveBeenCalledTimes(1);
    expect(gum).toHaveBeenLastCalledWith({ video: { facingMode: { exact: 'environment' } } });
    expect(s.local.stream.getVideoTracks()[0]).toBe(back);
    expect(s.transport.leaves).toBe(0);
  });

  it('máy chỉ có một camera: không mở được camera kia thì mở lại camera cũ (exact rồi mới ưu tiên) và báo một dòng', async () => {
    const front = mkTrack('video');
    const s = setup({ video: true, props: { video: true } });
    const gum = s.media.getUserMedia as ReturnType<typeof vi.fn>;
    await begin();
    await activeUi();
    gum.mockImplementationOnce(async () => {
      throw domErr('OverconstrainedError');
    });
    gum.mockImplementationOnce(async () => ({ getTracks: () => [front], getVideoTracks: () => [front], getAudioTracks: () => [] }) as unknown as MediaStream);
    const swaps: unknown[] = [];
    (s.transport as unknown as { replaceVideoTrack: (t: unknown) => Promise<void> }).replaceVideoTrack = async (t) => void swaps.push(t);
    const stream = s.local.stream as unknown as { removeTrack?: unknown; addTrack?: unknown };
    stream.removeTrack = vi.fn((t: unknown) => s.local.tracks.splice(s.local.tracks.indexOf(t as never), 1));
    stream.addTrack = vi.fn((t: unknown) => s.local.tracks.push(t as never));
    fireEvent.click(screen.getByRole('button', { name: 'Đổi camera' }));
    await waitFor(() => expect(swaps).toEqual([front]));
    // camera kia chỉ thử "exact" một lần: không lặng lẽ nhận lại camera cũ như thể đã đổi
    expect(gum.mock.calls.slice(-2).map((c) => c[0])).toEqual([{ video: { facingMode: { exact: 'environment' } } }, { video: { facingMode: { exact: 'user' } } }]);
  });

  it('gọi thoại (không có camera) thì không có nút Đổi camera', async () => {
    setup();
    await begin();
    await activeUi();
    expect(screen.queryByRole('button', { name: 'Đổi camera' })).toBeNull();
  });
});


describe('Nhả camera khi tắt hình', () => {
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  async function startVideo() {
    const s = setup({ video: true, props: { video: true } });
    const [mic, camera] = s.local.tracks;
    Object.assign(camera!, { getSettings: () => ({ facingMode: 'environment' }) });
    const send = vi.fn(async (_t: MediaStreamTrack) => {});
    Object.assign(s.transport, { replaceVideoTrack: send });
    await begin();
    await activeUi();
    return { ...s, mic: mic!, camera: camera!, send, gum: vi.mocked(s.media.getUserMedia) };
  }

  it.each([false, true])('đổi và khôi phục đều lỗi: để người dùng tự bật lại trong cuộc gọi (có hình đen: %s)', async (blank) => {
    const { local, mic, camera, send, gum, transport } = await startVideo();
    const placeholder = mkTrack('video');
    const create = document.createElement.bind(document);
    const spy = vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
      const el = create(tag, options);
      if (tag === 'canvas' && blank) Object.assign(el, {
        captureStream: () => ({ getVideoTracks: () => [placeholder] }), getContext: () => ({ fillRect: vi.fn() })
      });
      return el;
    });
    try {
      gum.mockRejectedValue(domErr('NotReadableError'));
      tap('Đổi camera');
      await screen.findByText(cMsg('call.camBusy'));
      expect(screen.queryByRole('button', { name: 'Đổi camera' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Bật camera' })).toBeTruthy();
      expect(gum).toHaveBeenCalledTimes(4); // vào cuộc gọi, đổi, khôi phục (đúng hướng rồi ưu tiên)
      expect(camera.stop).toHaveBeenCalledTimes(1);
      expect(camera.enabled).toBe(false);
      expect(send.mock.calls.map(([tr]) => tr)).toEqual(blank ? [placeholder] : []);
      expect(local.stream.getVideoTracks()).toEqual([blank ? placeholder : camera]);
      if (blank) expect(placeholder.enabled).toBe(false);
      const next = mkStream(true);
      gum.mockResolvedValueOnce(next.stream);
      tap('Bật camera');
      await waitFor(() => expect(send).toHaveBeenLastCalledWith(next.tracks[1]));
      expect(gum).toHaveBeenLastCalledWith({ video: { facingMode: { exact: 'environment' } } });
      expect(local.stream.getVideoTracks()).toEqual([next.tracks[1]]);
      expect(screen.queryByText(cMsg('call.camBusy'))).toBeNull();
      expect(mic.stop).not.toHaveBeenCalled();
      expect(transport.joins).toBe(1);
      expect(transport.leaves).toBe(0);
      if (blank) expect(placeholder.stop).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('tắt phải dừng camera ngay, bật lại đúng hướng không xin lại mic; gác máy dừng track mới', async () => {
    const { mic, camera, gum, send, transport } = await startVideo();
    const next = mkStream(true);
    gum.mockResolvedValueOnce(next.stream);
    tap('Tắt camera');
    expect(camera.stop).toHaveBeenCalledTimes(1);
    expect(mic.stop).not.toHaveBeenCalled();
    expect(mic.enabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Đổi camera' })).toBeNull();
    tap('Bật camera');
    await waitFor(() => expect(send).toHaveBeenCalledWith(next.tracks[1]));
    expect(gum).toHaveBeenLastCalledWith({ video: { facingMode: { exact: 'environment' } } });
    expect(transport.joins).toBe(1);
    tap('Kết thúc cuộc gọi');
    expect(mic.stop).toHaveBeenCalledTimes(1);
    expect(next.tracks[1]!.stop).toHaveBeenCalledTimes(1);
  });

  it.each(['Tắt camera', 'Kết thúc cuộc gọi'])('%s lúc xin lại quyền: track đến muộn không được gửi', async (action) => {
    const { gum, send } = await startVideo();
    const next = mkStream(true);
    let resolve!: (stream: MediaStream) => void;
    gum.mockReturnValueOnce(new Promise((res) => { resolve = res; }));
    tap('Tắt camera');
    tap('Bật camera');
    expect(gum).toHaveBeenCalledTimes(2);
    tap(action);
    await act(async () => resolve(next.stream));
    expect(next.tracks[1]!.stop).toHaveBeenCalledTimes(1);
    expect(send).not.toHaveBeenCalledWith(next.tracks[1]);
  });

  it('mất quyền camera khi bật lại: vẫn giữ tiếng, không lặp xin quyền, cho thử lại', async () => {
    const { gum, mic, send, transport } = await startVideo();
    gum.mockRejectedValueOnce(domErr('NotAllowedError'));
    tap('Tắt camera');
    tap('Bật camera');
    await screen.findByText('Chưa có quyền camera nên cuộc gọi chỉ có tiếng.');
    expect(gum).toHaveBeenCalledTimes(2);
    expect(mic.stop).not.toHaveBeenCalled();
    expect(transport.leaves).toBe(0);
    const next = mkStream(true);
    gum.mockResolvedValueOnce(next.stream);
    tap('Bật camera');
    await waitFor(() => expect(send).toHaveBeenCalledWith(next.tracks[1]));
    expect(screen.queryByText('Chưa có quyền camera nên cuộc gọi chỉ có tiếng.')).toBeNull();
  });

  it('thay bằng hình đen, dừng cả track thay thế khi rời, không giữ camera', async () => {
    const { camera, mic, send } = await startVideo();
    const placeholder = Object.assign(mkTrack('video'), { requestFrame: vi.fn() });
    vi.useFakeTimers();
    const captureStream = vi.fn(() => ({ getVideoTracks: () => [placeholder] }));
    const real = document.createElement.bind(document);
    const create = vi.spyOn(document, 'createElement').mockImplementation((tag, options) => {
      const el = real(tag, options);
      if (tag === 'canvas') Object.assign(el, { captureStream, getContext: () => ({ fillRect: vi.fn() }) });
      return el;
    });
    try {
      tap('Tắt camera');
      expect(camera.stop).toHaveBeenCalledTimes(1);
      expect(send).toHaveBeenCalledWith(placeholder);
      expect(placeholder.enabled).toBe(false);
      // Một khung duy nhất có thể bị mất trước lúc thay sender, để lại hình cuối trên máy nhận.
      vi.advanceTimersByTime(1200);
      expect(placeholder.requestFrame.mock.calls.length).toBeGreaterThan(1);
      expect(mic.stop).not.toHaveBeenCalled();
      tap('Kết thúc cuộc gọi');
      expect(placeholder.stop).toHaveBeenCalledTimes(1);
      const count = placeholder.requestFrame.mock.calls.length;
      vi.advanceTimersByTime(2000);
      expect(placeholder.requestFrame).toHaveBeenCalledTimes(count);
    } finally {
      create.mockRestore();
    }
  });
});

it('Mở từ thông báo: tra đúng hội thoại nằm ngoài 40 mục đầu, không tự vào cuộc', async () => {
  const cid = ids.m(41);
  const listConversations = vi.fn(async () => ({
    conversations: Array.from({ length: 40 }, (_, i) => conv({ id: ids.m(i + 1) })), nextCursor: 'next'
  }));
  const getConversation = vi.fn(async (id: string) => conv({ id, peer: { id: ids.u2, displayName: 'Lan' } }));
  const s = setup({ rest: { listConversations, getConversation }, props: { invitedConversationId: cid } });
  expect(await screen.findByRole('heading', { name: 'Lan' })).toBeTruthy();
  expect(getConversation).toHaveBeenCalledOnce();
  expect(getConversation).toHaveBeenCalledWith(cid, expect.any(AbortSignal));
  expect(listConversations).not.toHaveBeenCalled();
  expect(s.media.getUserMedia).not.toHaveBeenCalled();
  expect(s.transport.joins).toBe(0);
});

it.each(['missing', 'mismatch', 'no-peer'])('tra không được (%s) thì không đoán tên, vẫn bấm vào đúng cuộc', async mode => {
  const getConversation = vi.fn(async () => {
    if (mode === 'missing') throw { status: 403 };
    return mode === 'mismatch' ? conv({ id: ids.c2 }) : conv({ id: ids.c1, peer: undefined });
  });
  const s = setup({ rest: { getConversation }, props: { invitedConversationId: ids.c1 } });
  await waitFor(() => expect(getConversation).toHaveBeenCalledOnce());
  expect(screen.queryByRole('heading', { name: 'Minh' })).toBeNull();
  await begin();
  await activeUi();
  expect(s.transport.joins).toBe(1);
});

it('hủy tra quá hạn, không hiện tên trả về muộn và không ngăn trả lời', async () => {
  vi.useFakeTimers();
  let resolve!: (c: ReturnType<typeof conv>) => void;
  const getConversation = vi.fn<SocialRest['getConversation']>(() => new Promise(r => { resolve = r; }));
  setup({ rest: { getConversation }, props: { invitedConversationId: ids.c1 } });
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(getConversation).toHaveBeenCalledOnce();
  await act(async () => { await vi.advanceTimersByTimeAsync(3500); });
  expect(getConversation.mock.calls[0]![1]?.aborted).toBe(true);
  await act(async () => resolve(conv({ id: ids.c1 })));
  expect(screen.queryByText('Minh')).toBeNull();
  vi.useRealTimers();
  await begin();
  await activeUi();
});

it('kết thúc trong lúc chưa tra xong hủy yêu cầu ngay', async () => {
  const getConversation = vi.fn<SocialRest['getConversation']>(() => new Promise(() => {}));
  const s = setup({ rest: { getConversation }, props: { invitedConversationId: ids.c1 } });
  await begin();
  await activeUi();
  expect(getConversation.mock.calls[0]![1]?.aborted).toBe(false);
  act(() => s.push({ t: 'call.end', callId: CALL, reason: 'hangup' }));
  expect(getConversation.mock.calls[0]![1]?.aborted).toBe(true);
});
