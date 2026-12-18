import { acquireAudio, getAudioEnv, getAudioSettings, isRecording } from '@vietlearning/shared/audio';
import { deviceSettingsStore } from '@vietlearning/state';
import type { SocialRealtime } from '../client/types';
import { getActiveCall } from './activeCall';

/**
 * Chỉ phát trong lúc lời mời hiện ở tiền cảnh. Khi app ra nền, hệ thống lo
 * thông báo cuộc gọi; không tự phát lại một lời mời cũ khi mở app trở lại.
 */
export function startRingtone(rt: SocialRealtime, expiresAt: number): (() => void) | undefined {
  const allowed = () =>
    Date.now() < expiresAt && rt.state === 'online' && navigator.onLine &&
    !document.hidden && !document.documentElement.hasAttribute('data-app-background') &&
    getAudioSettings().sfx && !isRecording() && !getActiveCall();

  // Không xin quyền, không tích lũy lượt phát chờ thao tác đầu tiên.
  if (typeof Audio !== 'function' || navigator.userActivation?.hasBeenActive === false || !allowed()) return;
  let tone: HTMLAudioElement;
  try {
    tone = new Audio();
    tone.volume = 0.7;
    const opus = tone.canPlayType('audio/ogg; codecs="opus"');
    tone.src = '/audio/sfx/thong-bao.' + (opus ? 'ogg' : 'mp3');
  } catch { return; }

  const release = acquireAudio('call', stop);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const offState = rt.onState((state) => { if (state !== 'online') stop(); });
  const offSettings = deviceSettingsStore.subscribe((s) => { if (!s.sfx) stop(); });
  const check = () => { if (!allowed()) stop(); };
  document.addEventListener('visibilitychange', check);
  document.addEventListener('becutit:app-visibility', check);
  window.addEventListener('pagehide', stop);
  window.addEventListener('offline', stop);

  function stop() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    offState();
    offSettings();
    document.removeEventListener('visibilitychange', check);
    document.removeEventListener('becutit:app-visibility', check);
    window.removeEventListener('pagehide', stop);
    window.removeEventListener('offline', stop);
    tone.onended = tone.onerror = null;
    tone.pause();
    release();
  }

  async function play() {
    if (stopped || !allowed()) return stop();
    try {
      const silent = await getAudioEnv().isSilent?.();
      if (stopped || silent || !allowed()) return stop();
      await tone.play();
    } catch {
      // Tự phát bị chặn hoặc không nạp được âm: vẫn nhận/từ chối qua giao diện.
      stop();
    }
  }
  // Tệp thông báo của Cu Tít dài 0,5 giây. Chỉ đặt nhịp kế khi âm trước đã
  // kết thúc, không chồng tiếng nếu trình duyệt hoặc đường truyền đang chậm.
  tone.onended = () => { timer = setTimeout(play, 2500); };
  tone.onerror = stop;
  void play();
  return stop;
}
