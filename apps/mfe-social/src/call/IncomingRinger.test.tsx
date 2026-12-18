import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { acquireAudio, configureAudio, isAudioBusy } from '@vietlearning/shared/audio';
import { deviceSettingsStore } from '@vietlearning/state';
import { fakeClient, ids } from '../test/fakeClient';
import { IncomingCall } from './IncomingCall';
import { setActiveCall } from './activeCall';

const invite = {
  t: 'call.invite' as const, callId: '99999999-9999-4999-8999-999999999999',
  cid: ids.c1, kind: 'voice' as const, from: { id: ids.u2, displayName: 'Lan' }
};
const end = (callId = invite.callId) => ({ t: 'call.end' as const, callId, reason: 'hangup' as const });
const sounds: Sound[] = [];
const silent = vi.fn(async () => false);
const play = vi.fn(async () => {});
class Sound {
  src = '';
  canPlayType = () => 'probably';
  pause = vi.fn();
  play = play;
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() { sounds.push(this); }
}
function setup() {
  const f = fakeClient();
  const ui = render(<MemoryRouter><IncomingCall client={f.client} /></MemoryRouter>);
  act(() => f.push(invite));
  return { ...f, ...ui };
}
const advance = (ms = 0) => act(async () => { await vi.dynamicImportSettled(); await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('Audio', Sound);
  silent.mockReset().mockResolvedValue(false);
  play.mockReset().mockResolvedValue(undefined);
  configureAudio(() => deviceSettingsStore.getState(), { isSilent: silent });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
  sounds.length = 0;
  document.documentElement.removeAttribute('data-app-background');
  deviceSettingsStore.setState({ sfx: true });
  setActiveCall(null);
  expect(isAudioBusy()).toBe(false);
});

describe('chuông cuộc gọi trong ứng dụng', () => {
  it('một nguồn âm, lặp sau khi phát xong; không nhận nhầm call.end khác; nhả nhạc khi người gọi hủy', async () => {
    const f = setup();
    await advance();
    expect(play).toHaveBeenCalledTimes(1);
    expect(sounds[0]!.src).toBe('/audio/sfx/thong-bao.ogg');
    expect(isAudioBusy()).toBe(true);
    await advance(4000);
    expect(play).toHaveBeenCalledTimes(1); // âm đang chờ tải: không xếp thêm lượt
    act(() => f.push(end('khac')));
    sounds[0]!.onended?.();
    await advance(2600);
    expect(play).toHaveBeenCalledTimes(2);
    expect(sounds).toHaveLength(1);
    act(() => f.push(end()));
    expect(sounds[0]!.pause).toHaveBeenCalledTimes(1);
    expect(isAudioBusy()).toBe(false);
    await advance(4000);
    expect(play).toHaveBeenCalledTimes(2);
  });

  it.each(['Trả lời', 'Từ chối', 'hết hạn', 'tháo màn', 'mất kết nối', 'nền Android', 'đóng trang', 'tắt hiệu ứng'])(
    'dừng cả lượt kế tiếp khi %s', async (action) => {
      const f = setup();
      await advance();
      expect(play).toHaveBeenCalledTimes(1);
      sounds[0]!.onended?.();
      if (action === 'hết hạn') await advance(45_000);
      else if (action === 'tháo màn') f.unmount();
      else if (action === 'mất kết nối') act(() => f.setState('reconnecting'));
      else if (action === 'nền Android') {
        document.documentElement.setAttribute('data-app-background', '');
        document.dispatchEvent(new Event('becutit:app-visibility'));
        document.documentElement.removeAttribute('data-app-background');
        document.dispatchEvent(new Event('becutit:app-visibility'));
      } else if (action === 'đóng trang') window.dispatchEvent(new Event('pagehide'));
      else if (action === 'tắt hiệu ứng') deviceSettingsStore.setState({ sfx: false });
      else fireEvent.click(screen.getByRole('button', { name: action }));
      expect(sounds[0]!.pause).toHaveBeenCalledTimes(1);
      expect(isAudioBusy()).toBe(false);
      const count = play.mock.calls.length;
      await advance(4000);
      expect(play).toHaveBeenCalledTimes(count);
    });

  it.each(['trang ẩn', 'chưa chạm', 'hiệu ứng tắt', 'máy im lặng', 'lỗi cầu nối', 'thiếu Audio', 'đang thu âm'])(
    '%s: vẫn thấy mời gọi, không tự mở tiếng', async (reason) => {
      if (reason === 'trang ẩn') vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      if (reason === 'chưa chạm') vi.stubGlobal('navigator', { userActivation: { hasBeenActive: false }, onLine: true });
      if (reason === 'hiệu ứng tắt') deviceSettingsStore.setState({ sfx: false });
      if (reason === 'máy im lặng') silent.mockResolvedValue(true);
      if (reason === 'lỗi cầu nối') silent.mockRejectedValue(new Error('native'));
      if (reason === 'thiếu Audio') vi.stubGlobal('Audio', undefined);
      const release = reason === 'đang thu âm' ? acquireAudio('record') : undefined;
      try {
        setup();
        await advance(6000);
        expect(screen.getByRole('alertdialog')).toBeTruthy();
        expect(play).not.toHaveBeenCalled();
      } finally { release?.(); }
      expect(isAudioBusy()).toBe(false);
    });

  it('không phát lạc sau khi người gọi hủy lúc máy chưa trả chế độ âm thanh', async () => {
    let reply!: (isSilent: boolean) => void;
    silent.mockImplementation(() => new Promise<boolean>((resolve) => { reply = resolve; }));
    const f = setup();
    await advance();
    expect(silent).toHaveBeenCalledTimes(1);
    act(() => f.push(end()));
    reply(false);
    await advance(4000);
    expect(play).not.toHaveBeenCalled();
    expect(isAudioBusy()).toBe(false);
  });

  it('bị chặn tự phát: không tự thử lại hoặc làm kẹt nhạc', async () => {
    play.mockRejectedValue(new DOMException('Autoplay', 'NotAllowedError'));
    setup();
    await advance(10000);
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('alertdialog')).toBeTruthy();
    expect(isAudioBusy()).toBe(false);
  });

  it('thu âm vừa bắt đầu: dừng ngay, không đợi hết nhịp hoặc tự phát lại vào micro', async () => {
    setup();
    await advance();
    const release = acquireAudio('record');
    try {
      expect(sounds[0]!.pause).toHaveBeenCalledTimes(1);
      expect(isAudioBusy()).toBe(true);
    } finally { release(); }
    await advance(5000);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('thay lời mời, không chồng tiếng; chỉ từ chối khi bận', async () => {
    const f = setup();
    await advance();
    act(() => f.push({ ...invite, callId: 'moi', kind: 'video' }));
    await advance();
    expect(sounds[0]!.pause).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(2);
    act(() => f.push(end('moi')));
    setActiveCall('dang-goi');
    act(() => f.push(invite));
    await advance();
    expect(play).toHaveBeenCalledTimes(2);
    expect(f.sent).toContainEqual({ t: 'call.decline', callId: invite.callId });
  });

  it('hủy khi chunk chuông chưa sẵn sàng thì không giữ loa hay phát trễ', async () => {
    const f = setup();
    act(() => f.push(end()));
    await advance(5000);
    expect(play).not.toHaveBeenCalled();
    expect(isAudioBusy()).toBe(false);
  });

  it('trình duyệt không hỗ trợ Opus dùng MP3, lỗi tệp thì nhả loa ngay', async () => {
    vi.stubGlobal('Audio', class extends Sound { canPlayType = () => ''; });
    setup();
    await advance();
    expect(sounds[0]!.src).toBe('/audio/sfx/thong-bao.mp3');
    sounds[0]!.onerror?.();
    expect(isAudioBusy()).toBe(false);
    await advance(4000);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('chuyển im lặng giữa hai nhịp thì không có nhịp tiếp theo', async () => {
    setup();
    await advance();
    silent.mockResolvedValue(true);
    sounds[0]!.onended?.();
    await advance(4000);
    expect(play).toHaveBeenCalledTimes(1);
    expect(isAudioBusy()).toBe(false);
  });

  it.each(['ẩn trang', 'ngoại tuyến'])('dừng ngay khi %s, không phát bù khi quay lại', async (reason) => {
    setup();
    await advance();
    if (reason === 'ẩn trang') {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
      hidden.mockReturnValue(false);
      document.dispatchEvent(new Event('visibilitychange'));
    } else {
      window.dispatchEvent(new Event('offline'));
      window.dispatchEvent(new Event('online'));
    }
    expect(sounds[0]!.pause).toHaveBeenCalledTimes(1);
    await advance(4000);
    expect(play).toHaveBeenCalledTimes(1);
    expect(isAudioBusy()).toBe(false);
  });
});
