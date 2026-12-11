import type { AppChannel } from '@vietlearning/contracts/api';
import { detectChannel } from './channel';
import type { Engine } from './scheduler';

type Requirement = { minBuild: number; channel: AppChannel };
const channel = detectChannel();
const requirementKey = `becutit.update.pending426.${channel}`;
export const updateBuild = import.meta.env.DEV ? 0 : Number(import.meta.env.VITE_APP_BUILD) || 0;

function readRequirement(): Requirement | null {
  try {
    const minBuild = Number(sessionStorage.getItem(requirementKey));
    if (Number.isSafeInteger(minBuild) && minBuild > updateBuild) return { channel, minBuild };
  } catch {
    // WebView hoặc chế độ riêng tư có thể không cho đọc bộ nhớ phiên.
  }
  return null;
}

let pending = readRequirement();
let inflight: Promise<void> | null = null;
let snapshot: { engine: Engine | null; pending: Requirement | null; failed: boolean } = { engine: null, pending, failed: false };
const listeners = new Set<() => void>();

function publish(engine: Engine | null, failed: boolean) {
  snapshot = { engine, pending, failed };
  listeners.forEach((listener) => listener());
}

export const readUpdateLoader = () => snapshot;
export function subscribeUpdateLoader(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function clearPendingRequirement(): void {
  if (!pending) return;
  pending = null;
  try {
    sessionStorage.removeItem(requirementKey);
  } catch {
    // Vẫn có thể tiếp tục trong phiên đang mở.
  }
}

function loadUpdates(): Promise<void> {
  if (snapshot.engine) return Promise.resolve();
  return inflight ??= import('./start').then(
    (module) => {
      if (pending) module.forceRequired(pending);
      module.startUpdates();
      publish(module.engine, false);
    },
    () => publish(null, true)
  ).finally(() => { inflight = null; });
}

export function bootUpdates(): void {
  window.addEventListener('online', () => {
    // Nếu request cũ còn treo khi trình duyệt báo có mạng, đợi nó kết thúc rồi mới thử lại.
    void (inflight ?? Promise.resolve()).then(loadUpdates);
  });
  void loadUpdates();
}

export function reportUpdateRequired(info: Requirement): void {
  pending = info;
  try {
    sessionStorage.setItem(requirementKey, String(info.minBuild));
  } catch {
    // Giữ tín hiệu trong phiên đang mở nếu không lưu được.
  }
  if (snapshot.engine) {
    snapshot.engine.forceRequired(info);
  } else {
    publish(null, snapshot.failed);
    void loadUpdates();
  }
}
