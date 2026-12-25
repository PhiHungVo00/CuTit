import type { ChannelUpdater, UpdaterHooks } from './channel';

/**
 * Kênh web/PWA (spec 5.6): `registerType: 'prompt'` — SW mới đợi tới khi người dùng đồng ý.
 * - `onNeedRefresh` ⇒ nhắc mềm "Có bản mới — tải lại?".
 * - Review Focus 2: tab A bấm cập nhật ⇒ SW mới nhận quyền, precache cũ bị xóa ⇒ tab B (không bấm) nhận
 *   `controllerchange` và hiện thẻ tải lại thay vì gãy âm thầm vì thiếu chunk cũ.
 */
let registration: ServiceWorkerRegistration | undefined;
/** Tab này tự chủ động cập nhật (sẽ tự tải lại) ⇒ không hiện thẻ "tải lại" */
let initiated = false;
/** SW điều khiển trang đã đổi kể từ lúc tải trang (khi ban đầu đã có controller) */
let controllerChanged = false;

const SIX_HOURS = 6 * 3600_000;
const UPDATE_CHECK_TIMEOUT_MS = 10_000;
const INSTALL_TIMEOUT_MS = 120_000;
const RELOAD_FALLBACK_MS = 10_000;
const READY_STATES = new Set<ServiceWorkerState>(['installed', 'activating', 'activated']);

export interface WebHooks {
  onNeedRefresh(): void;
  /** SW điều khiển trang đổi mà không do tab này khởi xướng */
  onStaleTab(): void;
}

function checkForUpdate(): void {
  const reg = registration;
  if (!reg || reg.installing || !navigator.onLine) return;
  reg.update().catch(() => undefined);
}

export async function registerWeb(hooks: WebHooks): Promise<void> {
  const { registerSW } = await import('virtual:pwa-register');
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController) controllerChanged = true;
    if (hadController && !initiated) hooks.onStaleTab();
  });
  registerSW({
    immediate: true,
    onNeedRefresh: hooks.onNeedRefresh,
    onRegisteredSW(_url, reg) {
      registration = reg;
      setInterval(checkForUpdate, SIX_HOURS);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
    }
  });
}

async function updateWithTimeout(reg: ServiceWorkerRegistration): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      reg.update().catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, UPDATE_CHECK_TIMEOUT_MS);
      })
    ]);
  } catch {
    /* offline giữa chừng hoặc lỗi kiểm SW: tiếp tục xem bản đang có */
  } finally {
    clearTimeout(timer);
  }
}

function waitReady(worker: ServiceWorker, ms: number): Promise<'ready' | 'redundant' | 'timeout'> {
  if (READY_STATES.has(worker.state)) return Promise.resolve('ready');
  if (worker.state === 'redundant') return Promise.resolve('redundant');
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: 'ready' | 'redundant' | 'timeout') => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.removeEventListener('statechange', onChange);
      resolve(result);
    };
    const onChange = () => {
      if (READY_STATES.has(worker.state)) finish('ready');
      else if (worker.state === 'redundant') finish('redundant');
    };
    const timer = setTimeout(() => finish('timeout'), ms);
    worker.addEventListener('statechange', onChange);
  });
}

function fail(hooks?: UpdaterHooks): void {
  initiated = false;
  hooks?.setBusy?.(false);
  hooks?.setError('webNotReady');
}

/** Tự nghe sự kiện đổi quyền / kích hoạt rồi mới gửi SKIP_WAITING; tải lại đúng một lần */
function activateAndReload(sw: ServiceWorkerContainer, target: ServiceWorker): void {
  if (target.state === 'activated') {
    location.reload();
    return;
  }
  let reloaded = false;
  const reloadOnce = () => {
    if (reloaded) return;
    reloaded = true;
    clearTimeout(timer);
    sw.removeEventListener('controllerchange', reloadOnce);
    target.removeEventListener('statechange', onStateChange);
    location.reload();
  };
  const onStateChange = () => {
    if (target.state === 'activated') reloadOnce();
  };
  // Gắn listener trước khi gửi để không lỡ sự kiện đến ngay
  sw.addEventListener('controllerchange', reloadOnce);
  target.addEventListener('statechange', onStateChange);
  const timer = setTimeout(reloadOnce, RELOAD_FALLBACK_MS);
  if (target.state !== 'activating') {
    target.postMessage({ type: 'SKIP_WAITING' });
  }
}

/** Kiểm tay: hỏi SW ngay, true = có bản đang chờ hoặc đang cài đè bản hiện tại (chưa kích hoạt gì) */
export async function checkWaiting(): Promise<boolean> {
  const reg = registration;
  if (!reg) return false;
  await updateWithTimeout(reg);
  return !!(reg.waiting || (reg.installing && navigator.serviceWorker?.controller));
}

/** Hỏi SW, chờ bản mới nhất cài xong rồi tự kích hoạt và tải lại đúng một lần */
async function activate(hooks?: UpdaterHooks): Promise<void> {
  initiated = true;
  hooks?.setError(null);
  hooks?.setBusy?.(true);

  const sw = navigator.serviceWorker;
  if (!sw) {
    location.reload();
    return;
  }
  const reg = registration ?? (await sw.getRegistration().catch(() => undefined));
  if (!reg) {
    location.reload();
    return;
  }

  await updateWithTimeout(reg);

  const initialTarget = reg.installing ?? reg.waiting;
  if (!initialTarget) {
    if (controllerChanged || !sw.controller) {
      location.reload();
      return;
    }
    fail(hooks);
    return;
  }

  let target = initialTarget;
  const tried = new Set<ServiceWorker>([target]);
  const deadline = Date.now() + INSTALL_TIMEOUT_MS;
  while (true) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      fail(hooks);
      return;
    }
    const status = await waitReady(target, remaining);
    if (status === 'ready') break;
    if (status === 'redundant' && reg.waiting && !tried.has(reg.waiting)) {
      target = reg.waiting;
      tried.add(target);
      continue;
    }
    fail(hooks);
    return;
  }

  // Chờ cài có thể lâu: người dùng đã vào bài học/cuộc gọi thì không tải lại giữa chừng
  if (hooks?.deferIfBusy?.()) {
    initiated = false;
    hooks.setBusy?.(false);
    return;
  }
  activateAndReload(sw, target);
}

export const updater: ChannelUpdater = {
  softUpdate: (_r, hooks) => activate(hooks),
  forcedUpdate: (_r, hooks) => activate(hooks)
};
