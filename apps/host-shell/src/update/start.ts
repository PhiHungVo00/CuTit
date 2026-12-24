import type { AppChannel } from '@vietlearning/contracts/api';
import { gatewayBaseUrl } from '@vietlearning/api-client/config';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { detectChannel, type ChannelUpdater } from './channel';
import { clearPendingRequirement, updateBuild } from './loadUpdates';
import { createEngine } from './scheduler';

/**
 * Điểm vào mô-đun cập nhật (chunk lười, nạp ở sự kiện `load` — spec 5.5). Một engine duy nhất cho cả phiên.
 * - `startUpdates()`: bắt đầu lịch kiểm (mọi kênh) + đăng ký SW (web) + nghe `resume` (native).
 * - `forceRequired(info)`: api-client gặp 426 ⇒ vào trạng thái bắt buộc.
 * Giao diện (UpdateLayer.tsx) đọc `engine` qua subscribe/getView.
 */
const channel = detectChannel();
export const engine = createEngine({
  build: updateBuild,
  channel,
  now: () => Date.now(),
  isOnline: () => navigator.onLine,
  baseUrl: gatewayBaseUrl,
  fetch: (input, init) => fetch(input, init),
  isAudioBusy,
  onAudioBusyChange,
  // Đồng bộ nằm ở chunk lười riêng: nạp khi cần, không kéo vào chunk này
  pauseSync: () => void import('@vietlearning/state/sync').then((m) => m.pauseSync('update-required')).catch(console.error),
  resumeSync: () => void import('@vietlearning/state/sync').then((m) => m.resumeSync()).catch(console.error),
  loadUpdater: () => loadUpdater(channel),
  checkWebUpdate: async () => (await import('./web')).checkWaiting(),
  getPath: () => window.location.pathname,
  onRequirementCleared: clearPendingRequirement
});

let started = false;

export function startUpdates(): void {
  if (started) return;
  started = true;
  engine.start();
  // Gói nội dung khóa học: hỏi manifest cùng nhịp với kiểm cập nhật (chunk lười riêng)
  void import('../content/run').then((m) => m.startContentSync()).catch(console.error);
  if (channel === 'web') {
    if ('serviceWorker' in navigator) {
      void import('./web').then((w) =>
        w.registerWeb({ onNeedRefresh: () => engine.markWebRefresh(), onStaleTab: () => engine.markWebRefresh() })
      ).catch(console.error);
    }
  } else {
    // Native: quay lại từ nền ⇒ kiểm (plugin đã có trong dependencies, dùng sẵn ở native/bootstrap)
    void import('@capacitor/app').then(({ App }) => App.addListener('resume', () => {
      void engine.check();
      void import('../content/run').then((m) => m.checkContent()).catch(console.error);
    })).catch(console.error);
  }
}

export function forceRequired(info: { minBuild: number; channel: AppChannel }): void {
  engine.forceRequired(info);
}

/** Nạp lười đúng kênh (plugin Play chỉ được import trong play.ts) */
async function loadUpdater(channel: AppChannel): Promise<ChannelUpdater> {
  if (channel === 'play') return (await import('./play')).updater;
  if (channel === 'apk') return (await import('./apk')).updater;
  return (await import('./web')).updater;
}
