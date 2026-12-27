import { isBusy } from './busy';
import { safeHttpsUrl } from './safeUrl';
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

export type ApkCard =
  | { kind: 'ready'; version: string; install: () => Promise<void> }
  | { kind: 'metered'; sizeMb: number; downloadNow: () => Promise<void>; waitWifi: () => void }
  | { kind: 'allow'; openSettings: () => Promise<void> }
  | { kind: 'failed'; retry: () => Promise<void>; openPage: (() => void) | null };

export interface EngineDeps {
  /** versionCode thật từ native; <= 0 ⇒ không kiểm */
  build: number;
  channel: RnAppChannel;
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
  const listeners = new Set<() => void>();
  let view!: UpdateView;

  const enabled = () => deps.build > 0;
  const busy = () => deps.isAudioBusy() || isBusy(path);

  function isRequired(r: RnAppVersionResponse | null): boolean {
    if (forcedBy426 !== null) return true;
    return !!r && r.channel === deps.channel && r.status === 'update_required' && deps.build < r.minBuild;
  }

  function compute(): UpdateView {
    const st = deps.storage.read();
    const r = st.lastResponse;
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
      !snoozed;
    return {
      response: r,
      forced: req && online && idle,
      forcedOffline: req && !online,
      soft: softOk && idle ? r : null,
      progress: idle ? progress : null,
      applying: idle && applying,
      ready: idle && !req ? ready : null,
      card: idle && card && (req || card.kind !== 'ready' || !snoozed) ? card : null,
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
    } else if (!next.forced && !next.forcedOffline && syncPaused) {
      syncPaused = false;
      deps.resumeSync?.();
    }
    if (same(view, next)) return;
    view = next;
    for (const cb of [...listeners]) cb();
  }

  function arm(afterSec: number): void {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (deps.isAppActive ? deps.isAppActive() : true) void check({ force: true });
      else arm(afterSec);
    }, afterSec * 1000);
  }

  async function fetchResponse(): Promise<FetchOutcome> {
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
      return parsed.success ? { kind: 'ok', response: parsed.data } : { kind: 'failed' };
    } finally {
      clearTimeout(timeout);
    }
  }

  async function doCheck(): Promise<FetchOutcome> {
    try {
      const outcome = await fetchResponse();
      if (outcome.kind !== 'ok') {
        lastFailAt = deps.now();
        return outcome;
      }
      const r = outcome.response;
      deps.storage.write({ lastCheckAt: deps.now(), lastResponse: r });
      if (r.status !== 'update_required' && forcedBy426 !== null) {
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

  function check(opts: { force?: boolean } = {}): Promise<void> {
    if (!enabled()) return Promise.resolve();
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
    if (!enabled() || !deps.isOnline()) {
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

  async function openDownloadUrl(): Promise<void> {
    if (applying || starting) return;
    error = null;
    starting = true;
    evaluate();
    try {
      const url = safeHttpsUrl(deps.storage.read().lastResponse?.downloadUrl);
      if (!url) {
        error = 'apkNoLink';
        return;
      }
      await deps.openUrl(url);
    } catch {
      error = 'apkFailed';
    } finally {
      starting = false;
      evaluate();
    }
  }

  view = compute();

  return {
    start() {
      if (!enabled()) return () => undefined;
      const offAudio = deps.onAudioBusyChange(() => evaluate());
      const offActive = deps.onAppActive?.(() => {
        void check();
      });
      void deps.storage.hydrate().then(() => {
        evaluate();
        void check();
      });
      return () => {
        offAudio();
        offActive?.();
        clearTimeout(timer);
      };
    },
    check,
    checkNow,
    forceRequired(info) {
      forcedBy426 = info.minBuild;
      networkFailed = false;
      evaluate();
      void check({ force: true });
    },
    setPath(nextPath) {
      path = nextPath;
      evaluate();
    },
    snooze() {
      const r = deps.storage.read().lastResponse;
      if (r) deps.storage.write({ snoozedBuild: r.latestBuild, snoozedUntil: deps.now() + SNOOZE_MS });
      evaluate();
    },
    runSoft: openDownloadUrl,
    runForced: openDownloadUrl,
    dismissError() {
      error = null;
      webReload = false;
      evaluate();
    },
    dismissCard() {
      card = null;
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
