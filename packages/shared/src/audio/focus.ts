import { setBusy } from './busy.js';
export { isAudioBusy, onAudioBusyChange } from './busy.js';

/**
 * Điều phối "ai đang dùng loa/micro". Mọi nguồn phát/thu (đọc câu, âm bài học, cuộc gọi, thu âm)
 * gọi acquireAudio() lúc bắt đầu và release lúc xong/lỗi/hủy. Khi có nguồn bận, nhạc nền hạ dần
 * rồi dừng, âm hiệu ứng im khi đang thu âm (nếu không nhạc lọt vào bản thu sẽ làm chấm phát âm sai).
 */
export type AudioUse = 'record' | 'speech' | 'lesson-audio' | 'call';

const holders = new Set<{ use: AudioUse; onRecord?: () => void }>();

/** Đang có nguồn THU âm (micro mở). */
export function isRecording(): boolean {
  for (const h of holders) if (h.use === 'record') return true;
  return false;
}

/** onRecord: ngắt chuông ngay khi bắt đầu thu, dù trạng thái bận không đổi. */
export function acquireAudio(use: AudioUse, onRecord?: () => void): () => void {
  const holder = { use, onRecord };
  holders.add(holder);
  if (use === 'record') {
    for (const h of [...holders]) {
      try { h.onRecord?.(); } catch { /* không để một nguồn âm cản trở việc thu */ }
    }
  }
  setBusy(true);
  return () => {
    // gọi lần hai: holder đã không còn trong tập => không làm gì
    if (!holders.delete(holder)) return;
    if (!holders.size) setBusy(false);
  };
}
