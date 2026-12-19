// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

const audios: FakeAudio[] = [];
class FakeAudio {
  src: string;
  volume = 1;
  loop = false;
  paused = true;
  playCalls = 0;
  readyState = 4;
  currentTime = 0;
  constructor(src = '') {
    this.src = src;
    audios.push(this);
  }
  addEventListener() {}
  play() {
    this.playCalls++;
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
}

vi.mock('@vietlearning/native', () => ({
  getAudioEnv: () => ({
    isSilent: async () => false,
    isMusicActive: async () => false,
    onFocusLost: () => () => {}
  })
}));

const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  audios.length = 0;
  document.documentElement.removeAttribute('data-app-background');
});

describe('mở app native', () => {
  it('nhạc tắt trong Cài đặt ⇒ sau màn đầu và idle không phát gì', async () => {
    vi.stubGlobal('androidBridge', {});
    vi.stubGlobal('Audio', FakeAudio);
    let idleCb: (() => void) | undefined;
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCb = cb;
      return 1;
    });
    vi.resetModules();
    const state = await import('@vietlearning/state');
    state.setDeviceSettings({ ...state.DEFAULT_DEVICE_SETTINGS, music: false });
    const { startAudioWhenIdle, loadAudio } = await import('./lazyAudio');
    startAudioWhenIdle();
    idleCb?.();
    await loadAudio();
    await flush();
    expect(audios.every((a) => a.playCalls === 0)).toBe(true);
    expect(audios).toHaveLength(0);
  });

  it('đang ở nền ⇒ chưa phát; quay lại tiền cảnh mới phát', async () => {
    vi.stubGlobal('androidBridge', {});
    vi.stubGlobal('Audio', FakeAudio);
    let idleCb: (() => void) | undefined;
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      idleCb = cb;
      return 1;
    });
    vi.resetModules();
    const state = await import('@vietlearning/state');
    state.setDeviceSettings({ ...state.DEFAULT_DEVICE_SETTINGS, music: true });
    document.documentElement.setAttribute('data-app-background', '');
    const { startAudioWhenIdle, loadAudio } = await import('./lazyAudio');
    startAudioWhenIdle();
    idleCb?.();
    await loadAudio();
    await flush();
    expect(audios.every((a) => a.playCalls === 0)).toBe(true);

    document.documentElement.removeAttribute('data-app-background');
    document.dispatchEvent(new Event('becutit:app-visibility'));
    await flush();
    expect(audios[0]?.playCalls).toBe(1);
  });
});
