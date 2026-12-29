import { isBusy } from './busy';
import { apkLandingPage, isProductionDevice, makeApkReceipt, matchesApkReceipt, validApkStatus, type ApkDriver, type ApkReceipt, type ApkStatus } from './apk';
import {
  APP_CHANNEL,
  APP_BUILD_HEADER,
  APP_CHANNEL_HEADER,
  RnAppVersionResponseSchema,
  type RnAppChannel,
  type RnAppVersionResponse,
} from './schema';
import type { UpdateStateStore } from './storage';
import type { UpdateErrorKey } from './updateI18n';

/**
 * Bộ điều phối kiểm/nhắc cập nhật cho React Native (chuyển từ `apps/host-shell/src/update/scheduler.ts`).
 * - Gọi `GET /v1/app/version?channel=rn&build=<versionCode>`.
 * - Gateway hiện tại chưa biết kênh `rn` (trả 400) ⇒ bỏ qua êm (không lỗi, không popup, đợi 30 phút).
 * - Đang bận (âm thanh hoặc màn bài học/bài tập/cuộc gọi) ⇒ giữ kết quả, chỉ hiện khi rảnh.
 * - Offline / lỗi mạng ⇒ không hiện màn chặn, chỉ dải `forcedOffline`.
 */
export const MIN_RECHECK_MS = 30 * 60_000;
export const SNOOZE_MS = 3 * 86_400_000;
const FETCH_TIMEOUT_MS = 10_000;
const APK_POLL_MS = 500;

export type ApkCard =
  | { kind: 'ready'; version: string; install: () => Promise<void> }
  | { kind: 'metered'; sizeMb: number; downloadNow: () => Promise<void>; waitWifi: () => void }
  | { kind: 'allow'; openSettings: () => Promise<void> }
  | { kind: 'failed'; retry: () => Promise<void>; openPage: (() => void) | null };

export interface EngineDeps {
  /** versionCode thật từ native; <= 0 ⇒ không kiểm */
  build: number;
  channel: RnAppChannel;
  /** Only a real Android native updater or an explicitly injected test driver. */
  apk?: ApkDriver | null;
  storage: UpdateStateStore;
  now(): number;
  isOnline(): boolean;
  baseUrl(): string;
  fetch: typeof fetch;
  openUrl(url: string): Promise<void>;
  isAudioBusy(): boolean;
  onAudioBusyChange(cb: (busy: boolean) => void): () => void;
  onAppActive?(cb: () => void): () => void;
  isAppActive?(): boolean;
  pauseSync(): void;
  resumeSync?(): void;
  getPath(): string;
  onRequirementCleared?(): void;
  /** Required for native install: verify exact owner-bound durable local
   * state first; a browser fallback never claims that proof. */
  prepareInstall?(): Promise<{isCurrent():boolean;verify():Promise<boolean>}|null>;
}

export type CheckResult =
  | { kind: 'latest' }
  | { kind: 'available'; version: string | null }
  | { kind: 'unsupported' }
  | { kind: 'failed' };

export interface UpdateView {
  response: RnAppVersionResponse | null;
  forced: boolean;
  forcedOffline: boolean;
  soft: RnAppVersionResponse | null;
  progress: number | null;
  applying: boolean;
  ready: (() => Promise<void>) | null;
  card: ApkCard | null;
  webReload: boolean;
  error: UpdateErrorKey | null;
}

export interface Engine {
  start(): () => void;
  check(opts?: { force?: boolean }): Promise<void>;
  checkNow(): Promise<CheckResult>;
  forceRequired(info: { minBuild: number; channel: RnAppChannel }): void;
  setPath(path: string): void;
  snooze(): void;
  runSoft(): Promise<void>;
  runForced(): Promise<void>;
  dismissError(): void;
  dismissCard(): void;
  getView(): UpdateView;
  subscribe(cb: () => void): () => void;
}

type FetchOutcome =
  | { kind: 'ok'; response: RnAppVersionResponse }
  | { kind: 'unsupported' }
  | { kind: 'failed' };

export function createEngine(deps: EngineDeps): Engine {
  let path = deps.getPath();
  let forcedBy426: number | null = null;
  let requirementGeneration = 0;
  let progress: number | null = null;
  let applying = false;
  let starting = false;
  let ready: (() => Promise<void>) | null = null;
  let webReload = false;
  let card: ApkCard | null = null;
  let error: UpdateErrorKey | null = null;
  let networkFailed = false;
  let syncPaused = false;
  let lastFailAt = 0;
  let inflight: Promise<FetchOutcome> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let apkTimer: ReturnType<typeof setTimeout> | undefined;
  let eligible = false;
  let stopped = false;
  let hydration: Promise<unknown> | null = null;
  let receiptSequence = 0;
  let cancellation: Promise<unknown> = Promise.resolve();
  type Transfer = { receipt: ApkReceipt; ticket?: string; phase: 'downloading' | 'metered' | 'verified' | 'installing' };
  let transfer: Transfer | null = null;
  const listeners = new Set<() => void>();
  let view!: UpdateView;

  const driver = deps.apk ?? null;
  const enabled = () => !stopped && deps.build > 0 && deps.channel === APP_CHANNEL && !!driver;
  function hydrateOnce(): Promise<unknown> {
    return deps.storage.isHydrated() ? Promise.resolve() : (hydration ??= deps.storage.hydrate());
  }
  async function ensureDevice(): Promise<boolean> {
    try { eligible = !!driver && enabled() && isProductionDevice(await driver.getDeviceInfo(), deps.build) && enabled(); }
    catch { eligible = false; }
    if (!eligible) { stopTransfer(); error = null; }
    evaluate();
    return eligible;
  }

  function coherentResponse(r: RnAppVersionResponse | null): r is RnAppVersionResponse {
    return !!r && r.channel === deps.channel && Number.isSafeInteger(r.latestBuild) && Number.isSafeInteger(r.minBuild) &&
      r.latestBuild >= r.minBuild && r.status === (deps.build < r.minBuild ? 'update_required' : deps.build < r.latestBuild ? 'update_available' : 'up_to_date');
  }
  const busy = () => deps.isAudioBusy() || isBusy(path);

  function isRequired(r: RnAppVersionResponse | null): boolean {
    if (!eligible) return false;
    if (forcedBy426 !== null) return true;
    return !!r && r.channel === deps.channel && r.status === 'update_required' && deps.build < r.minBuild;
  }

  function compute(): UpdateView {
    const st = deps.storage.read();
    const r = eligible && coherentResponse(st.lastResponse) ? st.lastResponse : null;
    const req = isRequired(r);
    const online = deps.isOnline() && !networkFailed;
    const idle = !busy();
    const snoozed = !!r && st.snoozedBuild === r.latestBuild && deps.now() < st.snoozedUntil;
    const softOk =
      !!r &&
      !req &&
      r.channel === deps.channel &&
      r.status === 'update_available' &&
      deps.build < r.latestBuild &&
      !snoozed && transfer?.phase !== 'installing';
    return {
      response: r,
      forced: req && online && idle,
      forcedOffline: req && !online,
      soft: softOk && idle ? r : null,
      progress: eligible && idle ? progress : null,
      applying: idle && applying,
      ready: idle && !req ? ready : null,
      card: eligible && idle && card && (req || card.kind !== 'ready' || !snoozed) ? card : null,
      webReload: webReload && idle && !req,
      error,
    };
  }

  function same(a: UpdateView, b: UpdateView): boolean {
    return (Object.keys(a) as (keyof UpdateView)[]).every(k => a[k] === b[k]);
  }

  function evaluate(): void {
    const next = compute();
    if (next.forced && !syncPaused) {
      syncPaused = true;
      deps.pauseSync();
    } else if (!stopped && !next.forced && !next.forcedOffline && syncPaused) {
      syncPaused = false;
      deps.resumeSync?.();
    }
    if (same(view, next)) return;
    view = next;
    for (const cb of [...listeners]) cb();
  }

  function arm(afterSec: number): void {
    clearTimeout(timer);
    if (stopped) return;
    timer = setTimeout(() => {
      if (deps.isAppActive ? deps.isAppActive() : true) void check({ force: true });
      else arm(afterSec);
    }, afterSec * 1000);
  }

  async function fetchResponse(): Promise<FetchOutcome> {
    if (!(await ensureDevice())) return { kind: 'unsupported' };
    await hydrateOnce();
    if (!enabled()) return { kind: 'unsupported' };
    const url = `${deps.baseUrl()}/v1/app/version?channel=${deps.channel}&build=${deps.build}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      const res = await deps.fetch(url, {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          [APP_CHANNEL_HEADER]: deps.channel || APP_CHANNEL,
          [APP_BUILD_HEADER]: String(deps.build),
        },
      });
      networkFailed = false;
      // Gateway hiện tại chưa biết kênh `rn` (trả 400): bỏ qua êm, không coi là lỗi mạng.
      if (res.status === 400) return { kind: 'unsupported' };
      if (!res.ok) return { kind: 'failed' };
      const parsed = RnAppVersionResponseSchema.safeParse(await res.json());
      return parsed.success && coherentResponse(parsed.data) ? { kind: 'ok', response: parsed.data } : { kind: 'failed' };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function doCheck(): Promise<FetchOutcome> {
    const requirementAtStart = requirementGeneration;
    try {
      const outcome = await fetchResponse();
      if (!enabled()) return { kind: 'unsupported' };
      if (outcome.kind !== 'ok') {
        lastFailAt = deps.now();
        return outcome;
      }
      const r = outcome.response;
      if (transfer && !matchesApkReceipt(r, deps.build, transfer.receipt)) stopTransfer();
      if (r.status === 'up_to_date') { card = null; progress = null; error = null; }
      deps.storage.write({ lastCheckAt: deps.now(), lastResponse: r });
      if (r.status !== 'update_required' && forcedBy426 !== null && requirementAtStart === requirementGeneration) {
        forcedBy426 = null;
        deps.onRequirementCleared?.();
      }
      arm(r.checkAfterSec);
      return outcome;
    } catch (e) {
      networkFailed =
        e instanceof TypeError ||
        (e as { name?: string })?.name === 'TimeoutError' ||
        (e as { name?: string })?.name === 'AbortError';
      lastFailAt = deps.now();
      return { kind: 'failed' };
    }
  }

  function ask(): Promise<FetchOutcome> {
    return (inflight ??= doCheck().finally(() => {
      inflight = null;
      evaluate();
    }));
  }

  async function check(opts: { force?: boolean } = {}): Promise<void> {
    if (!enabled() || !(await ensureDevice())) return;
    await hydrateOnce();
    if (!enabled()) return;
    if (inflight) return inflight.then(() => undefined);
    if (!deps.isOnline()) {
      evaluate();
      return Promise.resolve();
    }
    if (
      !opts.force &&
      deps.now() - Math.max(deps.storage.read().lastCheckAt, lastFailAt) < MIN_RECHECK_MS
    ) {
      evaluate();
      return Promise.resolve();
    }
    return ask().then(() => undefined);
  }

  async function checkNow(): Promise<CheckResult> {
    if (!enabled() || !(await ensureDevice())) return { kind: 'unsupported' };
    if (!deps.isOnline()) {
      evaluate();
      return { kind: 'failed' };
    }
    const outcome = await ask();
    if (outcome.kind === 'unsupported') return { kind: 'unsupported' };
    if (outcome.kind === 'failed') return { kind: 'failed' };
    const r = outcome.response;
    const newer =
      (r.status === 'update_available' && deps.build < r.latestBuild) ||
      (r.status === 'update_required' && deps.build < r.minBuild);
    if (newer) {
      deps.storage.write({ snoozedBuild: 0, snoozedUntil: 0 });
      evaluate();
      return { kind: 'available', version: r.latestVersion };
    }
    return { kind: 'latest' };
  }

  function stopTransfer(): void {
    clearTimeout(apkTimer);
    const previous = transfer;
    transfer = null;
    progress = null;
    card = null;
    // After an explicit handoff the OS may already be displaying confirmation,
    // even if its bridge Promise hasn't resolved. Do not abandon that session.
    if (previous && driver && previous.phase !== 'installing') cancellation = cancellation.then(() => driver.cancel(previous.receipt.requestId)).catch(() => undefined);
  }

  function failApk(r: RnAppVersionResponse | null): void {
    stopTransfer();
    error = null;
    card = { kind: 'failed', retry: () => runUpdate(false), openPage: r && apkLandingPage(r) ? () => void openLanding() : null };
    evaluate();
  }

  async function freshUpdate(): Promise<RnAppVersionResponse | null> {
    if (!enabled() || !deps.isOnline()) return null;
    const outcome = await ask();
    if (outcome.kind !== 'ok') return null;
    const r = outcome.response;
    return r.status !== 'up_to_date' && r.latestBuild > deps.build ? r : null;
  }

  async function openLanding(): Promise<void> {
    if (starting || !driver) return;
    starting = true;
    error = null;
    try {
      const r = await freshUpdate();
      const url = r && apkLandingPage(r);
      if (!url) { error = 'apkNoLink'; return; }
      await deps.openUrl(url);
    } catch { error = 'apkFailed'; }
    finally { starting = false; evaluate(); }
  }

  async function sameFresh(t: Transfer): Promise<boolean> {
    const r = await freshUpdate();
    return !!r && transfer === t && matchesApkReceipt(r, deps.build, t.receipt) && await ensureDevice() && transfer === t;
  }

  function readyCard(t: Transfer): void {
    card = { kind: 'ready', version: t.receipt.version, install: () => install(t) };
    evaluate();
  }

  async function permissionCard(t: Transfer): Promise<void> {
    if (!driver || transfer !== t) return;
    const allowed = await driver.canInstall();
    if (transfer !== t) return;
    if (allowed === true) readyCard(t);
    else card = { kind: 'allow', openSettings: () => openSettings(t) };
    evaluate();
  }

  async function refreshVerified(t: Transfer): Promise<boolean> {
    if (!driver || !t.ticket || transfer !== t) return false;
    const status = await driver.getStatus(t.receipt.requestId);
    return transfer === t && validApkStatus(status, t.receipt) && status.status === 'verified' && status.ticket === t.ticket;
  }

  async function openSettings(t: Transfer): Promise<void> {
    if (starting || !driver || transfer !== t || t.phase !== 'verified') return;
    starting = true;
    try {
      if (!(await sameFresh(t)) || !(await refreshVerified(t))) { failApk(deps.storage.read().lastResponse); return; }
      if (await driver.canInstall() === true) readyCard(t);
      else await driver.openInstallSettings();
    } catch { if (transfer === t) failApk(deps.storage.read().lastResponse); }
    finally { starting = false; evaluate(); }
  }

  async function install(t: Transfer): Promise<void> {
    if (starting || !driver || transfer !== t || t.phase !== 'verified' || !t.ticket || busy()) return;
    starting = true;
    try {
      if (!(await sameFresh(t))) { failApk(deps.storage.read().lastResponse); return; }
      const status = await driver.getStatus(t.receipt.requestId);
      if (transfer !== t) return;
      if (!validApkStatus(status, t.receipt) || status.status !== 'verified' || status.ticket !== t.ticket) {
        failApk(deps.storage.read().lastResponse); return;
      }
      if (await driver.canInstall() !== true) { await permissionCard(t); return; }
      if (transfer !== t || busy() || (deps.isAppActive && !deps.isAppActive())) return;
      const proof = await deps.prepareInstall?.();
      if(transfer!==t)return;
      // Never provide a bypass into a browser install when durable local
      // preservation itself failed. Existing retry card remains available.
      if(!proof?.isCurrent()) { failApk(null); return; }
      if(!(await sameFresh(t))||!(await refreshVerified(t))||!proof.isCurrent()) {
        if(transfer===t)failApk(null);
        return;
      }
      if (await driver.canInstall() !== true) { await permissionCard(t); return; }
      if(!await proof.verify()) { if(transfer===t)failApk(null); return; }
      if (transfer!==t || busy() || (deps.isAppActive&&!deps.isAppActive())) return;
      if(!proof.isCurrent()) { failApk(null); return; }
      // Only the native verifier and OS installer may accept the APK. 'launched' is
      // not an installed version; never mutate the installed build or user's data.
      t.phase = 'installing';
      card = null;
      evaluate();
      const result = await driver.confirmInstall({ ticket: t.ticket, requestId: t.receipt.requestId, sha256: t.receipt.sha256, build: t.receipt.build });
      if (transfer !== t) return;
      if (!validApkStatus(result, t.receipt) || result.status !== 'launched') { failApk(deps.storage.read().lastResponse); return; }
      clearTimeout(apkTimer);
      card = null;
      progress = null;
      error = null;
    } catch { if (transfer === t) failApk(deps.storage.read().lastResponse); }
    finally { starting = false; evaluate(); }
  }

  async function readInstallStatus(t: Transfer): Promise<void> {
    if (starting || !driver || transfer !== t || t.phase !== 'installing') return;
    try {
      const s = await driver.getStatus(t.receipt.requestId);
      if (transfer !== t) return;
      // A launched OS confirmation is not an installed APK; the installed
      // version is read again only in the installed app. A cancelled/failed
      // native session can be retried on an explicit update action.
      if (!validApkStatus(s, t.receipt) || s.status !== 'launched') failApk(deps.storage.read().lastResponse);
    } catch { if (transfer === t) failApk(deps.storage.read().lastResponse); }
  }

  function armApk(t: Transfer): void {
    clearTimeout(apkTimer);
    apkTimer = setTimeout(() => void readProgress(t), APK_POLL_MS);
  }

  async function readProgress(t: Transfer): Promise<void> {
    if (!driver || transfer !== t) return;
    try { await reportStatus(t, await driver.getStatus(t.receipt.requestId)); }
    catch { if (transfer === t) failApk(deps.storage.read().lastResponse); }
  }

  async function reportStatus(t: Transfer, s: ApkStatus): Promise<void> {
    if (transfer !== t) return;
    if (!validApkStatus(s, t.receipt)) { failApk(deps.storage.read().lastResponse); return; }
    switch (s.status) {
      case 'downloading':
        t.phase = 'downloading';
        card = null;
        // The last byte is not proof of package/signature verification.
        progress = Math.min(99, Math.floor(s.downloadedBytes * 100 / s.totalBytes));
        armApk(t);
        break;
      case 'verified':
        t.phase = 'verified';
        t.ticket = s.ticket;
        progress = null;
        await permissionCard(t);
        break;
      case 'metered':
        t.phase = 'metered';
        progress = null;
        card = {
          kind: 'metered', sizeMb: Math.ceil(t.receipt.sizeBytes / 1_000_000),
          downloadNow: async () => { if (transfer === t) await runUpdate(true, t); },
          waitWifi: () => {
            if (transfer !== t) return;
            stopTransfer();
            // Optional updates can be deferred; required stays blocked and a new
            // tap when connected to Wi-Fi retries without cellular permission.
            if (!isRequired(deps.storage.read().lastResponse)) snooze();
            evaluate();
          },
        };
        break;
      default: failApk(deps.storage.read().lastResponse); return;
    }
    evaluate();
  }

  async function runUpdate(allowMetered: boolean, consented?: Transfer): Promise<void> {
    if (starting || !driver || busy() || (deps.isAppActive && !deps.isAppActive())) return;
    if (allowMetered && (!consented || transfer !== consented || consented.phase !== 'metered')) return;
    if (transfer?.phase === 'downloading') return;
    if (transfer?.phase === 'installing') { await readInstallStatus(transfer); return; }
    if (transfer?.phase === 'verified') {
      const t = transfer;
      try {
        if (await sameFresh(t) && await refreshVerified(t)) await permissionCard(t);
        else if (transfer === t) failApk(deps.storage.read().lastResponse);
      } catch { if (transfer === t) failApk(deps.storage.read().lastResponse); }
      return;
    }
    starting = true;
    error = null;
    try {
      const r = await freshUpdate();
      if (!r || !(await ensureDevice())) { failApk(null); return; }
      // An explicit mobile-data choice is only for the same exact manifest receipt.
      if (allowMetered && (!consented || transfer !== consented || !matchesApkReceipt(r, deps.build, consented.receipt))) {
        failApk(r); return;
      }
      if (busy() || (deps.isAppActive && !deps.isAppActive())) return;
      if (!r.apkFile) {
        const url = apkLandingPage(r);
        if (!url) { error = 'apkNoLink'; return; }
        stopTransfer();
        try { await deps.openUrl(url); } catch { error = 'apkFailed'; }
        return;
      }
      const receipt = makeApkReceipt(r, deps.build, `rn-${deps.now()}-${++receiptSequence}`);
      if (!receipt) { failApk(r); return; }
      stopTransfer();
      await cancellation;
      const current = deps.storage.read().lastResponse;
      if (!enabled() || !eligible || !current || !matchesApkReceipt(current, deps.build, receipt) || busy() || (deps.isAppActive && !deps.isAppActive())) return;
      const t: Transfer = { receipt, phase: 'downloading' };
      transfer = t;
      await reportStatus(t, await driver.startDownload(receipt, allowMetered));
    } catch { failApk(deps.storage.read().lastResponse); }
    finally { starting = false; evaluate(); }
  }

  function snooze(): void {
    const r = deps.storage.read().lastResponse;
    if (eligible && coherentResponse(r)) deps.storage.write({ snoozedBuild: r.latestBuild, snoozedUntil: deps.now() + SNOOZE_MS });
    evaluate();
  }

  view = compute();

  return {
    start() {
      stopped = false;
      if (!enabled()) return () => undefined;
      const offAudio = deps.onAudioBusyChange(() => evaluate());
      const offActive = deps.onAppActive?.(() => {
        void check();
        const t = transfer;
        if (t?.phase === 'installing') void readInstallStatus(t);
        if (t?.phase === 'verified' && card?.kind === 'allow') void sameFresh(t).then(async fresh => {
          if (fresh && await refreshVerified(t)) return permissionCard(t);
          if (transfer === t) failApk(deps.storage.read().lastResponse);
        }).catch(() => { if (transfer === t) failApk(deps.storage.read().lastResponse); });
      });
      void hydrateOnce().then(() => {
        evaluate();
        void check();
      });
      return () => {
        stopped = true;
        offAudio();
        offActive?.();
        clearTimeout(timer);
        stopTransfer();
        eligible = false;
        evaluate();
      };
    },
    check,
    checkNow,
    forceRequired(info) {
      if (info.channel !== deps.channel || !Number.isSafeInteger(info.minBuild) || info.minBuild <= deps.build || !enabled()) return;
      const generation = ++requirementGeneration;
      void ensureDevice().then(ok => {
        if (!ok || generation !== requirementGeneration) return;
        forcedBy426 = info.minBuild;
        networkFailed = false;
        evaluate();
        // A check that started before this 426 cannot clear it; obtain a fresh
        // same-channel response after the prior request has settled.
        const previous = inflight;
        if (previous) void previous.then(() => { if (generation === requirementGeneration) void check({ force: true }); });
        else void check({ force: true });
      });
    },
    setPath(nextPath) {
      path = nextPath;
      evaluate();
    },
    snooze,
    runSoft: () => runUpdate(false),
    runForced: () => runUpdate(false),
    dismissError() {
      error = null;
      webReload = false;
      evaluate();
    },
    dismissCard() {
      stopTransfer();
      evaluate();
    },
    getView: () => view,
    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
  };
}
