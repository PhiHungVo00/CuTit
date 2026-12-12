import { gatewayBaseUrl } from '@vietlearning/api-client/config';
import { isAudioBusy, onAudioBusyChange } from '@vietlearning/shared/audio/focus';
import { isBusy as isBusyPath } from '../update/busy';
import { loadStored } from './boot';
import { syncContent } from './sync';

/** Cùng nhịp với kiểm cập nhật app: lúc mở, quay lại app, mỗi 6 giờ; không hỏi lại dưới 30 phút. */
export const MIN_GAP_MS = 30 * 60_000;
export const PERIOD_MS = 6 * 3_600_000;

const busy = () => isAudioBusy() || isBusyPath(window.location.pathname);

/** Báo khi trạng thái bận đổi: âm thanh có sự kiện; đổi route thì không có sự kiện nên kiểm nhẹ mỗi 1,5 s chỉ trong lúc đang chờ. */
const onBusyChange = (cb: () => void) => {
  const offAudio = onAudioBusyChange(cb);
  const timer = setInterval(cb, 1500);
  return () => {
    offAudio();
    clearInterval(timer);
  };
};

let last = 0;
let inflight: Promise<void> | null = null;

export function checkContent(opts: { force?: boolean } = {}): Promise<void> {
  if (inflight) return inflight;
  const now = Date.now();
  if (!opts.force && last && now - last < MIN_GAP_MS) return Promise.resolve();
  last = now;
  return (inflight = (async () => {
    const caches = globalThis.caches;
    if (!caches) return;
    const result = await syncContent({ baseUrl: gatewayBaseUrl(), fetch: (i, init) => fetch(i, init), now: () => Date.now(), caches });
    if (result !== 'downloaded') return;
    const stored = await loadStored(caches);
    if (stored) (await import('./apply')).applyWhenIdle(stored.bundle, stored.builds, { isBusy: busy, onBusyChange });
  })().finally(() => {
    inflight = null;
  }));
}

let started = false;
export function startContentSync(): void {
  if (started) return;
  started = true;
  void checkContent({ force: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void checkContent();
  });
  setInterval(() => void checkContent(), PERIOD_MS);
}
