import { APP_BUILD_HEADER, APP_CHANNEL, APP_CHANNEL_HEADER, RnUpdateRequiredErrorSchema } from './schema';
import { handleUpdateRequiredBody, notifyUpdateRequired } from './bridge';

function originOf(raw: string): { scheme: 'http' | 'https'; host: string; port: string } | null {
  const match = /^(https?|wss?):\/\/([^/?#]+)(?:[/?#]|$)/i.exec(raw.trim());
  if (!match) return null;
  const schemeRaw = match[1].toLowerCase();
  const scheme = schemeRaw === 'https' || schemeRaw === 'wss' ? 'https' : 'http';
  const authority = match[2].toLowerCase();
  if (authority.includes('@')) return null;
  const defaultPort = scheme === 'https' ? '443' : '80';
  if (authority.startsWith('[')) {
    const end = authority.indexOf(']');
    if (end <= 1) return null;
    const host = authority.slice(0, end + 1);
    const rest = authority.slice(end + 1);
    if (!rest) return { scheme, host, port: defaultPort };
    if (!rest.startsWith(':')) return null;
    return { scheme, host, port: rest.slice(1) || defaultPort };
  }
  const colon = authority.indexOf(':');
  if (colon >= 0) {
    if (authority.indexOf(':', colon + 1) >= 0) return null;
    return { scheme, host: authority.slice(0, colon), port: authority.slice(colon + 1) || defaultPort };
  }
  return { scheme, host: authority, port: defaultPort };
}

/** Chỉ đính header app lên request/WS cùng origin Gateway (không rò sang Gemini Live hay host khác). */
export function isGatewayUrl(rawUrl: string, baseUrl: string): boolean {
  const a = originOf(rawUrl);
  const b = originOf(baseUrl);
  if (!a || !b) return false;
  return a.scheme === b.scheme && a.host === b.host && a.port === b.port;
}

export function buildAppHeaders(build: number): Record<string, string> {
  if (!Number.isSafeInteger(build) || build <= 0) return {};
  return {
    [APP_CHANNEL_HEADER]: APP_CHANNEL,
    [APP_BUILD_HEADER]: String(build),
  };
}

function urlOfInput(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (typeof URL !== 'undefined' && input instanceof URL) return input.toString();
  if (input && typeof input === 'object' && 'url' in input && typeof input.url === 'string') {
    return input.url;
  }
  return '';
}

function mergeHeaders(base: HeadersInit | undefined, extra: Record<string, string>): HeadersInit {
  const keys = Object.keys(extra);
  if (!keys.length) return base ?? {};
  if (typeof Headers !== 'undefined' && base instanceof Headers) {
    const next = new Headers(base);
    for (const key of keys) next.set(key, extra[key]);
    return next;
  }
  if (Array.isArray(base)) {
    const lower = new Set(keys.map(k => k.toLowerCase()));
    const filtered = base.filter(([k]) => !lower.has(k.toLowerCase()));
    return [...filtered, ...keys.map(k => [k, extra[k]] as [string, string])];
  }
  const next: Record<string, string> = {};
  if (base && typeof base === 'object') {
    const lower = new Set(keys.map(k => k.toLowerCase()));
    for (const [k, v] of Object.entries(base)) {
      if (!lower.has(k.toLowerCase())) next[k] = v;
    }
  }
  return { ...next, ...extra };
}

export interface NetworkHeaderOptions {
  getBaseUrl(): string;
  getBuild(): number;
  onUpdateRequired?(info: { minBuild: number; channel: string }): void;
}

let activeUninstall: (() => void) | null = null;

/**
 * Bọc `globalThis.fetch` một lần để MỌI request tới Gateway (gồm cả `api-client/session`,
 * `content/sync`, `playSample`, `statusCheck`, ...) đều gửi `x-app-channel: rn` + `x-app-build`
 * và bắt lỗi 426 `app_update_required` cho kênh `rn` (schema cũ trong `api-client` chưa biết `'rn'`).
 */
export function installAppNetworkHeaders(opts: NetworkHeaderOptions): () => void {
  if (activeUninstall) return activeUninstall;
  const originalFetch = globalThis.fetch;
  if (typeof originalFetch !== 'function') return () => undefined;

  const wrapped: typeof fetch = async (input, init) => {
    const url = urlOfInput(input);
    let baseUrl = '';
    try {
      baseUrl = opts.getBaseUrl();
    } catch {
      baseUrl = '';
    }
    const matching = Boolean(url && baseUrl && isGatewayUrl(url, baseUrl));
    const extra = matching ? buildAppHeaders(opts.getBuild()) : {};
    const nextInit = Object.keys(extra).length
      ? {
          ...init,
          headers: mergeHeaders(
            init?.headers ?? (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined),
            extra,
          ),
        }
      : init;
    const response = await originalFetch(input, nextInit);
    if (matching && response.status === 426) {
      try {
        const clone = typeof response.clone === 'function' ? response.clone() : null;
        if (clone) {
          const body: unknown = await clone.json();
          const parsed = RnUpdateRequiredErrorSchema.safeParse(body);
          if (parsed.success) {
            if (opts.onUpdateRequired) {
              opts.onUpdateRequired({ minBuild: parsed.data.minBuild, channel: parsed.data.channel });
            } else {
              handleUpdateRequiredBody(body);
            }
          }
        }
      } catch {
        // Thân lỗi 426 không phải JSON: giữ nguyên response cho caller xử lý.
      }
    }
    return response;
  };

  globalThis.fetch = wrapped;
  activeUninstall = () => {
    if (globalThis.fetch === wrapped) {
      globalThis.fetch = originalFetch;
    }
    activeUninstall = null;
  };
  return activeUninstall;
}

type RnWebSocketCtor = new (
  url: string,
  protocols?: string | string[],
  options?: { headers?: Record<string, string> },
) => unknown;

export interface AppWebSocketLike {
  readyState: number;
  send(data: string): void;
  close(code?: number): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

/**
 * Tạo lớp WebSocket gửi `x-app-channel: rn` và `x-app-build` trong HTTP upgrade header
 * khi kết nối tới Gateway (React Native OkHttp hỗ trợ tham số thứ 3 `{ headers }`).
 */
export function createAppWebSocketCtor(opts: {
  getBaseUrl(): string;
  getBuild(): number;
  BaseWebSocket?: RnWebSocketCtor;
}): new (url: string) => AppWebSocketLike {
  return class AppWebSocket {
    constructor(url: string) {
      const Base = opts.BaseWebSocket ?? (globalThis.WebSocket as unknown as RnWebSocketCtor);
      let baseUrl = '';
      try {
        baseUrl = opts.getBaseUrl();
      } catch {
        baseUrl = '';
      }
      const headers = url && baseUrl && isGatewayUrl(url, baseUrl) ? buildAppHeaders(opts.getBuild()) : {};
      if (Object.keys(headers).length) {
        return new Base(url, undefined, { headers }) as unknown as AppWebSocket;
      }
      return new Base(url) as unknown as AppWebSocket;
    }
  } as unknown as new (url: string) => AppWebSocketLike;
}

export { notifyUpdateRequired };
