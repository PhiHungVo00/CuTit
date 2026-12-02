import { IceServerSchema } from '@vietlearning/contracts/api';
import type { GatewayConfig } from '../../config.js';
import type { FetchLike } from './cloudflareTurn.js';
import { stunServers, TurnError, type IceServer, type TurnProvider } from './TurnProvider.js';

const TIMEOUT_MS = 5_000;
/** chỉ gọi lại dịch vụ khi credential còn dưới chừng này phần TTL */
const REFRESH_BELOW = 0.2;

/**
 * TURN miễn phí qua dịch vụ Hugging Face (làm cho FastRTC, nền Cloudflare, ~10 GB/tháng):
 * `GET https://fastrtc-turn-service.hf.space/credentials?ttl=<giây>` + `Authorization: Bearer <HF_TOKEN>`.
 * Dịch vụ KHÔNG chính thức cho ứng dụng khác nên có thể đổi/chặn bất ngờ — luôn giữ `static`/`cloudflare` làm dự phòng.
 * Credential dùng chung cho mọi người (không theo người dùng) nên CACHE trong bộ nhớ, chỉ gọi lại khi còn < 20% TTL (giảm gọi, tránh 429).
 * Lỗi/timeout/401/429 → `TurnError` thông điệp cố định (không chứa token); bên gọi lùi về STUN. Gọi đồng thời dùng chung một lượt tải.
 */
export function hfTurn(config: GatewayConfig, doFetch: FetchLike, now: () => Date): TurnProvider {
  const ttlSec = config.HF_TURN_TTL_SEC;
  let cache: { servers: IceServer[]; expiresAt: number } | null = null;
  let inflight: Promise<IceServer[]> | null = null;

  async function fetchCredentials(): Promise<IceServer[]> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let body: unknown;
    try {
      const res = await doFetch(`https://fastrtc-turn-service.hf.space/credentials?ttl=${ttlSec}`, {
        method: 'GET',
        headers: { authorization: `Bearer ${config.HF_TOKEN ?? ''}` },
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
    const servers: IceServer[] = [];
    for (const s of Array.isArray(raw) ? raw : []) {
      const p = IceServerSchema.safeParse({ urls: (s as IceServer)?.urls, username: (s as IceServer)?.username, credential: (s as IceServer)?.credential });
      if (p.success) servers.push(p.data);
    }
    if (!servers.length) throw new TurnError('turn_provider_empty');
    const hasStun = servers.some((s) => [s.urls].flat().some((u) => /^stuns?:/i.test(u)));
    return [...(hasStun ? [] : stunServers(config)), ...servers].slice(0, 10);
  }

  return {
    name: 'hf',
    /** thời gian CÒN LẠI của credential đang cache (đọc SAU `issue`); client dựa vào đây để làm mới */
    get ttlSec() {
      return cache ? Math.max(1, Math.floor((cache.expiresAt - now().getTime()) / 1000)) : ttlSec;
    },
    issue: async () => {
      const t = now().getTime();
      if (cache && cache.expiresAt - t > ttlSec * 1000 * REFRESH_BELOW) return cache.servers;
      inflight ??= fetchCredentials()
        .then((servers) => {
          cache = { servers, expiresAt: now().getTime() + ttlSec * 1000 };
          return servers;
        })
        .finally(() => {
          inflight = null;
        });
      return inflight;
    }
  };
}
