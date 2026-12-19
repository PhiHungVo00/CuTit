import { deviceSettingsStore } from '@vietlearning/state';
import type { SfxName } from '@vietlearning/shared/audio';
import { bindMusicSettings } from '../theme/deviceBindings';
import { isNativeApp } from '../native/platform';

/**
 * Bộ điều phối âm thanh (nhạc nền, âm hiệu ứng) nạp LƯỜI: không nằm trong gói đầu (ngân sách 67,5 kB).
 * Web chờ cử chỉ đầu tiên; app native (Capacitor 7 đặt setMediaPlaybackRequiresUserGesture(false)) tự phát
 * sau khi màn đầu vẽ xong, lúc luồng chính rảnh. Cấu hình đúng một lần.
 */
let ready: Promise<typeof import('@vietlearning/shared/audio')> | undefined;

export function loadAudio(): Promise<typeof import('@vietlearning/shared/audio')> {
  return (ready ??= (async () => {
    const [audio, native] = await Promise.all([import('@vietlearning/shared/audio'), import('@vietlearning/native').catch(() => undefined)]);
    // env = cầu nối native (chế độ chuông cho chuông cuộc gọi, app khác đang phát nhạc, audio focus)
    audio.configureAudio(() => deviceSettingsStore.getState(), native?.getAudioEnv());
    bindMusicSettings(deviceSettingsStore, audio.music);
    return audio;
  })());
}

function unlockLazy(): void {
  void loadAudio().then((a) => a.unlockAudio()).catch(() => undefined);
}

/** Gọi ở cử chỉ đầu tiên: nạp điều phối, cấu hình, mở khóa loa (nhạc nền bắt đầu từ đó nếu bật). */
export function startAudioOnFirstGesture(): void {
  // Với chạm, trình duyệt chỉ cấp quyền phát khi nhấc ngón tay; với bàn phím, dùng phím kích hoạt nút.
  function onGesture(event: Event): void {
    if (!event.isTrusted || navigator.userActivation?.hasBeenActive === false) return;
    if (event instanceof KeyboardEvent && event.key !== 'Enter' && event.key !== ' ') return;
    window.removeEventListener('pointerup', onGesture);
    window.removeEventListener('keydown', onGesture);
    unlockLazy();
  }
  window.addEventListener('pointerup', onGesture);
  window.addEventListener('keydown', onGesture);
}

/**
 * Chỉ app native: gọi SAU khi màn đầu đã vẽ, chờ luồng chính rảnh rồi mới nạp lười + mở khóa.
 * Web giữ startAudioOnFirstGesture(). Nếu play() bị từ chối, cử chỉ đầu vẫn gọi unlockAudio() như cũ.
 */
export function startAudioWhenIdle(): void {
  if (!isNativeApp) return;
  if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(unlockLazy, { timeout: 2000 });
  else window.setTimeout(unlockLazy, 0);
}

export function playSfx(name: SfxName): void {
  void loadAudio().then((a) => a.playSfx(name)).catch(() => undefined);
}
