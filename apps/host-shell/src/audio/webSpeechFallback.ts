import { setSpeechFallback } from '@vietlearning/native';

// WAV PCM im lặng. Gọi play ngay trong sự kiện chạm để cấp quyền cho chính thẻ sẽ đọc tiếng Việt.
const SILENCE = 'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQQAAACAgICA';

export function registerWebSpeechFallback(): void {
  let audio: HTMLAudioElement | undefined;
  const gestures = ['pointerdown', 'touchend', 'click'] as const;
  const unlock = () => {
    audio ??= new Audio();
    // Dùng lại cả khi pointerdown chưa có quyền phát (một số máy chỉ cấp ở touchend/click).
    audio.src = SILENCE;
    void audio.play().then(() => {
      for (const event of gestures) window.removeEventListener(event, unlock, true);
    }).catch(() => undefined);
  };
  for (const event of gestures) window.addEventListener(event, unlock, { capture: true, passive: true });
  setSpeechFallback(async (text, options) => {
    const { playSpeechFallback } = await import('@vietlearning/exercises/speech-fallback');
    options.signal.throwIfAborted();
    for (const event of gestures) window.removeEventListener(event, unlock, true);
    await playSpeechFallback(audio ??= new Audio(), text, options);
  });
}
