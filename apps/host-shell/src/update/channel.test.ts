// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppVersionResponse } from '@vietlearning/contracts/api';

// Plugin Play giả (không có native trong test); khớp enum thật của @capawesome/capacitor-app-update 7.2.0
const plugin = vi.hoisted(() => ({
  getAppUpdateInfo: vi.fn(),
  startFlexibleUpdate: vi.fn(async () => ({ code: 0 })),
  completeFlexibleUpdate: vi.fn(async () => undefined),
  performImmediateUpdate: vi.fn(async () => ({ code: 0 })),
  openAppStore: vi.fn(async () => undefined),
  listener: undefined as undefined | ((s: { installStatus: number; bytesDownloaded?: number; totalBytesToDownload?: number }) => void),
  addListener: vi.fn(async (_name: string, cb: (s: never) => void) => {
    plugin.listener = cb as never;
    return { remove: async () => undefined };
  })
}));
vi.mock('@capawesome/capacitor-app-update', () => ({ AppUpdate: plugin }));

const pwa = vi.hoisted(() => ({
  updateSW: vi.fn(async () => undefined),
  opts: undefined as undefined | { onNeedRefresh?: () => void; onRegisteredSW?: (url: string, reg: unknown) => void }
}));
vi.mock('virtual:pwa-register', () => ({
  registerSW: (o: typeof pwa.opts) => {
    pwa.opts = o;
    return pwa.updateSW;
  }
}));

const R: AppVersionResponse = {
  channel: 'play',
  latestBuild: 2,
  latestVersion: '1.0.2',
  minBuild: 0,
  status: 'update_available',
  notes: null,
  apkFile: null,
  downloadUrl: null,
  checkAfterSec: 21_600
};
const mkHooks = () => ({
  setProgress: vi.fn(),
  setBusy: vi.fn(),
  setReady: vi.fn(),
  setError: vi.fn()
});

beforeEach(() => {
  vi.clearAllMocks();
  plugin.listener = undefined;
});

describe('play', () => {
  it('nhắc mềm + UPDATE_AVAILABLE + flexibleUpdateAllowed ⇒ startFlexibleUpdate; tải xong ⇒ setReady(completeFlexibleUpdate)', async () => {
    const { updater } = await import('./play');
    plugin.getAppUpdateInfo.mockResolvedValue({ updateAvailability: 2, flexibleUpdateAllowed: true, immediateUpdateAllowed: true });
    const hooks = mkHooks();
    await updater.softUpdate(R, hooks);
    expect(plugin.startFlexibleUpdate).toHaveBeenCalledTimes(1);
    expect(plugin.openAppStore).not.toHaveBeenCalled();

    plugin.listener?.({ installStatus: 2, bytesDownloaded: 25, totalBytesToDownload: 100 });
    expect(hooks.setProgress).toHaveBeenLastCalledWith(25);
    plugin.listener?.({ installStatus: 11 });
    expect(hooks.setProgress).toHaveBeenLastCalledWith(null);
    const action = hooks.setReady.mock.calls.at(-1)?.[0] as () => Promise<void>;
    await action();
    expect(plugin.completeFlexibleUpdate).toHaveBeenCalledTimes(1);
  });

  it('UPDATE_NOT_AVAILABLE ⇒ openAppStore (không crash)', async () => {
    const { updater } = await import('./play');
    plugin.getAppUpdateInfo.mockResolvedValue({ updateAvailability: 1, flexibleUpdateAllowed: false, immediateUpdateAllowed: false });
    await updater.softUpdate(R, mkHooks());
    expect(plugin.openAppStore).toHaveBeenCalledTimes(1);
    expect(plugin.startFlexibleUpdate).not.toHaveBeenCalled();
  });

  it('bản cài ngoài Play (getAppUpdateInfo ném) ⇒ rơi về openAppStore', async () => {
    const { updater } = await import('./play');
    plugin.getAppUpdateInfo.mockRejectedValue(new Error('UNAVAILABLE'));
    await updater.softUpdate(R, mkHooks());
    expect(plugin.openAppStore).toHaveBeenCalledTimes(1);
  });

  it('không mở được cửa hàng ⇒ báo openStoreFailed', async () => {
    const { updater } = await import('./play');
    plugin.getAppUpdateInfo.mockResolvedValue({ updateAvailability: 1 });
    plugin.openAppStore.mockRejectedValueOnce(new Error('x'));
    const hooks = mkHooks();
    await updater.forcedUpdate({ ...R, status: 'update_required' }, hooks);
    expect(hooks.setError).toHaveBeenCalledWith('openStoreFailed');
  });

  it('bắt buộc + immediateUpdateAllowed ⇒ performImmediateUpdate; không cho phép ⇒ openAppStore', async () => {
    const { updater } = await import('./play');
    plugin.getAppUpdateInfo.mockResolvedValue({ updateAvailability: 2, immediateUpdateAllowed: true, flexibleUpdateAllowed: true });
    await updater.forcedUpdate({ ...R, status: 'update_required' }, mkHooks());
    expect(plugin.performImmediateUpdate).toHaveBeenCalledTimes(1);
    expect(plugin.openAppStore).not.toHaveBeenCalled();

    plugin.getAppUpdateInfo.mockResolvedValue({ updateAvailability: 2, immediateUpdateAllowed: false, flexibleUpdateAllowed: true });
    await updater.forcedUpdate({ ...R, status: 'update_required' }, mkHooks());
    expect(plugin.openAppStore).toHaveBeenCalledTimes(1);
  });
});

describe('web', () => {
  class FakeWorker extends EventTarget {
    state: ServiceWorkerState;
    postMessage = vi.fn();
    constructor(state: ServiceWorkerState) {
      super();
      this.state = state;
    }
    setState(s: ServiceWorkerState) {
      this.state = s;
      this.dispatchEvent(new Event('statechange'));
    }
  }
  class FakeSw extends EventTarget {
    controller: unknown = {};
    getRegistration = vi.fn(async () => undefined as unknown);
  }
  let sw: FakeSw;
  let reload: ReturnType<typeof vi.fn>;

  const flush = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };

  async function loadWeb(opts: { hadController: boolean }) {
    vi.resetModules();
    sw = new FakeSw();
    sw.controller = opts.hadController ? {} : null;
    reload = vi.fn();
    Object.defineProperty(navigator, 'serviceWorker', { value: sw, configurable: true });
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true });
    return import('./web');
  }

  it('softUpdate ⇒ gửi SKIP_WAITING và tải lại khi có bản chờ', async () => {
    const web = await loadWeb({ hadController: true });
    const waiting = new FakeWorker('installed');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting, installing: null });
    const hooks = mkHooks();
    await web.updater.softUpdate(R, hooks);
    expect(hooks.setError).toHaveBeenCalledWith(null);
    expect(hooks.setBusy).toHaveBeenCalledWith(true);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(pwa.updateSW).not.toHaveBeenCalled();
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('onNeedRefresh chưa từng gọi, installing → installed → SKIP_WAITING → controllerchange ⇒ đúng 1 lần reload', async () => {
    const web = await loadWeb({ hadController: true });
    const installing = new FakeWorker('installing');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing });
    const hooks = mkHooks();
    const done = web.updater.softUpdate(R, hooks);
    await flush();
    expect(installing.postMessage).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();

    installing.setState('installed');
    await done;
    expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    installing.setState('activated');
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('cài lâu hơn 8s không reload sớm; cài xong không có sự kiện thì dự phòng 10s reload', async () => {
    vi.useFakeTimers();
    try {
      const web = await loadWeb({ hadController: true });
      const installing = new FakeWorker('installing');
      await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
      pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing });
      const done = web.updater.softUpdate(R, mkHooks());
      await vi.advanceTimersByTimeAsync(60_000);
      expect(installing.postMessage).not.toHaveBeenCalled();
      expect(reload).not.toHaveBeenCalled();

      installing.setState('installed');
      await done;
      expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
      expect(reload).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(10_000);
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hết 120s chưa cài xong ⇒ lỗi webNotReady, không reload', async () => {
    vi.useFakeTimers();
    try {
      const web = await loadWeb({ hadController: true });
      const installing = new FakeWorker('installing');
      await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
      pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing });
      const hooks = mkHooks();
      const done = web.updater.softUpdate(R, hooks);
      await vi.advanceTimersByTimeAsync(120_000);
      await done;
      expect(reload).not.toHaveBeenCalled();
      expect(hooks.setBusy).toHaveBeenLastCalledWith(false);
      expect(hooks.setError).toHaveBeenLastCalledWith('webNotReady');
    } finally {
      vi.useRealTimers();
    }
  });

  it('redundant ⇒ tắt busy trước, báo webNotReady, không reload', async () => {
    const web = await loadWeb({ hadController: true });
    const onStaleTab = vi.fn();
    const installing = new FakeWorker('installing');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing });
    const events: string[] = [];
    const hooks = {
      setProgress: vi.fn(),
      setBusy: vi.fn((b: boolean) => events.push(`busy:${b}`)),
      setReady: vi.fn(),
      setError: vi.fn((e: unknown) => events.push(`error:${String(e)}`))
    };
    const done = web.updater.softUpdate(R, hooks);
    await flush();
    installing.setState('redundant');
    await done;
    expect(reload).not.toHaveBeenCalled();
    expect(events).toEqual(['error:null', 'busy:true', 'busy:false', 'error:webNotReady']);
    // initiated đã tắt nên controllerchange sau đó vẫn báo tab cũ
    sw.dispatchEvent(new Event('controllerchange'));
    expect(onStaleTab).toHaveBeenCalledTimes(1);
  });

  it('đang bận khi cài xong ⇒ hoãn: không gửi SKIP_WAITING, không reload', async () => {
    const web = await loadWeb({ hadController: true });
    const waiting = new FakeWorker('installed');
    const post = vi.spyOn(waiting, 'postMessage');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting, installing: null });
    const hooks = { ...mkHooks(), deferIfBusy: vi.fn(() => true) };
    await web.updater.softUpdate(R, hooks);
    expect(post).not.toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
    expect(hooks.setBusy).toHaveBeenLastCalledWith(false);
  });

  it('redundant nhưng có waiting khác ⇒ chuyển sang kích hoạt waiting', async () => {
    const web = await loadWeb({ hadController: true });
    const installing = new FakeWorker('installing');
    const waiting = new FakeWorker('installed');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting, installing });
    const done = web.updater.softUpdate(R, mkHooks());
    await flush();
    installing.setState('redundant');
    await done;
    expect(installing.postMessage).not.toHaveBeenCalled();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('registration chưa có nhưng getRegistration trả được ⇒ vẫn kích hoạt đúng', async () => {
    const web = await loadWeb({ hadController: true });
    const waiting = new FakeWorker('installed');
    sw.getRegistration.mockResolvedValue({ update: async () => undefined, waiting, installing: null });
    await web.updater.softUpdate(R, mkHooks());
    expect(sw.getRegistration).toHaveBeenCalledTimes(1);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    sw.dispatchEvent(new Event('controllerchange'));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('có cả waiting (N+1) và installing (N+2) ⇒ gửi SKIP_WAITING cho installing', async () => {
    const web = await loadWeb({ hadController: true });
    const waiting = new FakeWorker('installed');
    const installing = new FakeWorker('installing');
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting, installing });
    const done = web.updater.softUpdate(R, mkHooks());
    await flush();
    installing.setState('installed');
    await done;
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(installing.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });

  it('không có gì mới ⇒ báo webNotReady, không reload', async () => {
    const web = await loadWeb({ hadController: true });
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing: null });
    const hooks = mkHooks();
    await web.updater.forcedUpdate({ ...R, status: 'update_required' }, hooks);
    expect(reload).not.toHaveBeenCalled();
    expect(hooks.setBusy).toHaveBeenLastCalledWith(false);
    expect(hooks.setError).toHaveBeenLastCalledWith('webNotReady');
  });

  it('không có gì mới nhưng controller đã đổi hoặc chưa có controller ⇒ reload', async () => {
    const web = await loadWeb({ hadController: true });
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing: null });
    sw.dispatchEvent(new Event('controllerchange'));
    await web.updater.softUpdate(R, mkHooks());
    expect(reload).toHaveBeenCalledTimes(1);

    const web2 = await loadWeb({ hadController: false });
    await web2.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing: null });
    await web2.updater.softUpdate(R, mkHooks());
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('checkWaiting trả true ngay khi có waiting hoặc (installing và có controller)', async () => {
    const web = await loadWeb({ hadController: true });
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing: new FakeWorker('installing') });
    await expect(web.checkWaiting()).resolves.toBe(true);

    const web2 = await loadWeb({ hadController: false });
    await web2.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: vi.fn() });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: null, installing: new FakeWorker('installing') });
    await expect(web2.checkWaiting()).resolves.toBe(false);
  });

  it('onNeedRefresh được chuyển lên engine', async () => {
    const web = await loadWeb({ hadController: true });
    const onNeedRefresh = vi.fn();
    await web.registerWeb({ onNeedRefresh, onStaleTab: vi.fn() });
    pwa.opts?.onNeedRefresh?.();
    expect(onNeedRefresh).toHaveBeenCalledTimes(1);
  });

  it('Review Focus 2: controllerchange ở tab KHÔNG bấm cập nhật ⇒ thẻ webReload', async () => {
    const web = await loadWeb({ hadController: true });
    const onStaleTab = vi.fn();
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab });
    sw.dispatchEvent(new Event('controllerchange'));
    expect(onStaleTab).toHaveBeenCalledTimes(1);
  });

  it('tab tự bấm cập nhật thì không hiện thẻ; lần cài SW đầu tiên (chưa có controller) cũng không', async () => {
    const web = await loadWeb({ hadController: true });
    const onStaleTab = vi.fn();
    await web.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab });
    pwa.opts?.onRegisteredSW?.('/sw.js', { update: async () => undefined, waiting: new FakeWorker('installed'), installing: null });
    await web.updater.softUpdate(R, mkHooks());
    sw.dispatchEvent(new Event('controllerchange'));
    expect(onStaleTab).not.toHaveBeenCalled();

    const web2 = await loadWeb({ hadController: false });
    const stale2 = vi.fn();
    await web2.registerWeb({ onNeedRefresh: vi.fn(), onStaleTab: stale2 });
    sw.dispatchEvent(new Event('controllerchange'));
    expect(stale2).not.toHaveBeenCalled();
  });
});

describe('apk (tạm, Task 5)', () => {
  it('có downloadUrl ⇒ mở trang tải; không có ⇒ báo apkNoLink', async () => {
    const { updater } = await import('./apk');
    const open = vi.spyOn(window, 'open').mockImplementation(() => null);
    await updater.softUpdate({ ...R, channel: 'apk', downloadUrl: 'https://becutit.example/tai' }, mkHooks());
    expect(open).toHaveBeenCalledWith('https://becutit.example/tai', '_system');
    const hooks = mkHooks();
    await updater.forcedUpdate({ ...R, channel: 'apk' }, hooks);
    expect(hooks.setError).toHaveBeenCalledWith('apkNoLink');
  });

  it.each(['http://becutit.example/tai', 'javascript:alert(1)', 'intent://x#Intent;scheme=https;end', 'https://becutit.example@evil.example/x', 'khong phai url'])(
    'URL không an toàn không được mở, báo apkNoLink: %s',
    async (bad) => {
      const { updater } = await import('./apk');
      const open = vi.spyOn(window, 'open').mockImplementation(() => null);
      open.mockClear();
      const hooks = mkHooks();
      await updater.forcedUpdate({ ...R, channel: 'apk', downloadUrl: bad }, hooks);
      expect(open).not.toHaveBeenCalled();
      expect(hooks.setError).toHaveBeenCalledWith('apkNoLink');
    }
  );
});
