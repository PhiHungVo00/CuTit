import { IceServerSchema } from '@vietlearning/contracts/api';
import type { GatewayConfig } from '../../config.js';
import { stunServers, TurnError, type IceServer, type TurnProvider } from './TurnProvider.js';

export type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Response>;

const TIMEOUT_MS = 5_000;

/**
 * Cloudflare Realtime TURN: POST …/turn/keys/<KEY_ID>/credentials/generate-ice-servers với `Authorization: Bearer <API_TOKEN>` và `{ttl}`.
 * Khóa chỉ nằm trong header của request phía server. Mọi lỗi (kể cả thông điệp lỗi của fetch có thể chứa header) bị nuốt và đổi
 * thành `TurnError` với thông điệp CỐ ĐỊNH — không bao giờ để chuỗi của thư viện/mạng đi vào log hay phản hồi.
 */
export const cloudflareTurn = (config: GatewayConfig, doFetch: FetchLike): TurnProvider => ({
  name: 'cloudflare',
  issue: async (_userId, ttlSec) => {
    const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(config.CF_TURN_KEY_ID ?? '')}/credentials/generate-ice-servers`;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let body: unknown;
    try {
      const res = await doFetch(url, {
        method: 'POST',
        headers: { authorization: `Bearer ${config.CF_TURN_API_TOKEN ?? ''}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ttl: ttlSec }),
        signal: ctl.signal
      });
      if (!res.ok) throw new TurnError(`turn_provider_http_${res.status}`);
      body = await res.json();
    } catch (err) {
      throw err instanceof TurnError ? err : new TurnError('turn_provider_unreachable');
    } finally {
      clearTimeout(timer);
    }
    const raw = (body as { iceServers?: unknown })?.iceServers;
    const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const servers: IceServer[] = [];
    for (const s of list) {
      const p = IceServerSchema.safeParse({ urls: (s as IceServer)?.urls, username: (s as IceServer)?.username, credential: (s as IceServer)?.credential });
      if (p.success) servers.push(p.data);
    }
    if (!servers.length) throw new TurnError('turn_provider_empty');
    // đảm bảo luôn có STUN dù nhà cung cấp chỉ trả TURN
    const hasStun = servers.some((s) => [s.urls].flat().some((u) => /^stuns?:/i.test(u)));
    return [...(hasStun ? [] : stunServers(config)), ...servers].slice(0, 10);
  }
});
