// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const audioMock = vi.hoisted(() => ({
  configureAudio: vi.fn(),
  music: { start: vi.fn(), stop: vi.fn(), setTrack: vi.fn(), setVolume: vi.fn() },
  unlockAudio: vi.fn(),
  playSfx: vi.fn()
}));
vi.mock('@vietlearning/shared/audio', () => audioMock);
vi.mock('@vietlearning/native', () => ({ getAudioEnv: () => ({}) }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('khởi động âm thanh', () => {
  it('chỉ cấu hình một lần khi các yêu cầu nạp trùng nhau và theo dõi cài đặt nhạc', async () => {
    vi.resetModules();
    const { DEFAULT_DEVICE_SETTINGS, setDeviceSettings } = await import('@vietlearning/state');
    setDeviceSettings(DEFAULT_DEVICE_SETTINGS);
    const { loadAudio } = await import('./lazyAudio');
    const loading = loadAudio();
    expect(loadAudio()).toBe(loading);
    expect(audioMock.configureAudio).not.toHaveBeenCalled();
    await loading;
    expect(audioMock.configureAudio).toHaveBeenCalledTimes(1);

    setDeviceSettings({ reducedMotion: !DEFAULT_DEVICE_SETTINGS.reducedMotion });
    for (const change of Object.values(audioMock.music)) expect(change).not.toHaveBeenCalled();

    setDeviceSettings({ music: false });
    setDeviceSettings({ music: true, musicTrack: 'trau-ve', musicVolume: 0.8 });
    expect(audioMock.music.stop).toHaveBeenCalledTimes(1);
    expect(audioMock.music.start).toHaveBeenCalledTimes(1);
    expect(audioMock.music.setTrack).toHaveBeenCalledExactlyOnceWith('trau-ve');
    expect(audioMock.music.setVolume).toHaveBeenCalledExactlyOnceWith(0.8);
  });

  it('web: không tự nạp hay mở khóa khi màn đầu vẽ xong', async () => {
    vi.stubGlobal('androidBridge', undefined);
    vi.resetModules();
    const idle = vi.fn();
    vi.stubGlobal('requestIdleCallback', idle);
    const { startAudioWhenIdle } = await import('./lazyAudio');
    startAudioWhenIdle();
    expect(idle).not.toHaveBeenCalled();
    expect(audioMock.configureAudio).not.toHaveBeenCalled();
    expect(audioMock.unlockAudio).not.toHaveBeenCalled();
  });

  it('android: chờ luồng chính rảnh mới nạp lười và mở khóa', async () => {
    vi.stubGlobal('androidBridge', {});
    vi.resetModules();
    let idleCb: (() => void) | undefined;
    const ric = vi.fn((cb: () => void, _options?: { timeout: number }) => {
      idleCb = cb;
      return 1;
    });
    vi.stubGlobal('requestIdleCallback', ric);
    const { startAudioWhenIdle } = await import('./lazyAudio');
    startAudioWhenIdle();
    expect(ric).toHaveBeenCalledTimes(1);
    expect(ric.mock.calls[0]?.[1]).toEqual({ timeout: 2000 });
    expect(audioMock.configureAudio).not.toHaveBeenCalled();
    expect(audioMock.unlockAudio).not.toHaveBeenCalled();
    idleCb?.();
    await vi.waitFor(() => expect(audioMock.unlockAudio).toHaveBeenCalledTimes(1));
    expect(audioMock.configureAudio).toHaveBeenCalledTimes(1);
  });

  it('android: không có requestIdleCallback ⇒ dùng setTimeout sau khi vẽ', async () => {
    vi.stubGlobal('androidBridge', {});
    vi.resetModules();
    vi.useFakeTimers();
    vi.stubGlobal('requestIdleCallback', undefined);
    const { loadAudio, startAudioWhenIdle } = await import('./lazyAudio');
    startAudioWhenIdle();
    expect(audioMock.unlockAudio).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(0);
    await loadAudio();
    expect(audioMock.unlockAudio).toHaveBeenCalledTimes(1);
  });

  it('web: cử chỉ đầu vẫn gọi unlockAudio (mở khóa nếu phát bị từ chối)', async () => {
    vi.stubGlobal('androidBridge', undefined);
    vi.resetModules();
    const listeners = new Map<string, (e: unknown) => void>();
    vi.spyOn(window, 'addEventListener').mockImplementation((type, cb) => {
      listeners.set(type as string, cb as (e: unknown) => void);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((type) => {
      listeners.delete(type as string);
    });
    const { startAudioOnFirstGesture } = await import('./lazyAudio');
    startAudioOnFirstGesture();
    expect(audioMock.unlockAudio).not.toHaveBeenCalled();
    listeners.get('pointerup')?.({ isTrusted: true });
    await vi.waitFor(() => expect(audioMock.unlockAudio).toHaveBeenCalledTimes(1));
    expect(listeners.has('pointerup')).toBe(false);
  });
});
