import { IceServerSchema } from '@vietlearning/contracts/api';
import type { z } from 'zod';
import type { GatewayConfig } from '../../config.js';
import { cloudflareTurn, type FetchLike } from './cloudflareTurn.js';
import { noneTurn } from './noneTurn.js';
import { hfTurn } from './hfTurn.js';
import { staticTurn } from './staticTurn.js';

export type IceServer = z.infer<typeof IceServerSchema>;

/**
 * Nhà cung cấp máy chủ ICE (spec 7.3). Nguyên tắc 4: mã gọi chỉ biết interface này, đổi nhà cung cấp bằng `TURN_PROVIDER`.
 * `issue` trả DANH SÁCH ĐẦY ĐỦ (STUN + TURN nếu có); thông tin TURN chỉ là tài khoản ngắn hạn (TTL), khóa dài hạn KHÔNG bao giờ ra khỏi server.
 * Lỗi nhà cung cấp: ném `TurnError` (thông điệp đã làm sạch, không chứa khóa); bên gọi lùi về STUN-only.
 */
export interface TurnProvider {
  readonly name: 'none' | 'static' | 'cloudflare' | 'hf';
  /** TTL credential nhà cung cấp thật sự cấp (vắng = 3600) */
  readonly ttlSec?: number;
  issue(userId: string, ttlSec: number): Promise<IceServer[]>;
}

export class TurnError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TurnError';
  }
}

const DEFAULT_STUN = 'stun:stun.cloudflare.com:3478,stun:stun.l.google.com:19302';
export const splitList = (s: string | undefined): string[] =>
  (s ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);

/** STUN miễn phí, không cần tài khoản (một mục chứa mọi URL) */
export function stunServers(config: Pick<GatewayConfig, 'STUN_URLS'>): IceServer[] {
  const urls = splitList(config.STUN_URLS ?? DEFAULT_STUN).filter((u) => /^stuns?:/.test(u));
  return urls.length ? [{ urls: urls.slice(0, 10) }] : [];
}

export const isTurnUrl = (u: string): boolean => /^turns?:/i.test(u);
export const hasTurn = (servers: readonly IceServer[]): boolean => servers.some((s) => [s.urls].flat().some(isTurnUrl));

export function createTurnProvider(config: GatewayConfig, opts: { fetch?: FetchLike; now?: () => Date } = {}): TurnProvider {
  if (config.TURN_PROVIDER === 'cloudflare') return cloudflareTurn(config, opts.fetch ?? (globalThis.fetch as FetchLike));
  if (config.TURN_PROVIDER === 'hf') return hfTurn(config, opts.fetch ?? (globalThis.fetch as FetchLike), opts.now ?? (() => new Date()));
  if (config.TURN_PROVIDER === 'static') return staticTurn(config);
  return noneTurn(config);
}
