import type { CallJoinInfo } from '@vietlearning/contracts/api';
import type { schema } from '../../db/client.js';
import { hasTurn, stunServers, type TurnProvider } from '../turn/TurnProvider.js';
import type { GatewayConfig } from '../../config.js';
import type { TurnBudget } from './budget.js';

export type CallRow = typeof schema.calls.$inferSelect;

/**
 * Mọi thứ về "cách nối media" (mesh P2P hay SFU) nằm sau interface này (spec 7.1). Mã ngoài `CallBackend` KHÔNG được biết tới `mesh`/`sfu`:
 * chỉ truyền `CallJoinInfo` (union có phân biệt) xuống client. Nâng cấp SFU = thêm một `CallBackend` mới, không sửa route/báo hiệu.
 */
export interface CallBackend {
  createRoom(call: CallRow): Promise<void>;
  joinInfo(call: CallRow, userId: string): Promise<CallJoinInfo>;
}

export const ICE_TTL_SEC = 3600;

/** Dịch vụ ICE: STUN luôn có; TURN chỉ khi nhà cung cấp bật, còn ngân sách tháng và hạn ngày của người đó. Lỗi nhà cung cấp → STUN-only. */
export interface IceService {
  iceFor(userId: string): Promise<{ iceServers: ReturnType<typeof stunServers>; relayAvailable: boolean; ttlSec: number }>;
}

export function createIceService(deps: { config: GatewayConfig; turn: TurnProvider; budget: TurnBudget; log: { warn: (o: object, msg: string) => void } }): IceService {
  const { config, turn, budget, log } = deps;
  const stunOnly = { iceServers: stunServers(config), relayAvailable: false, ttlSec: ICE_TTL_SEC };
  return {
    async iceFor(userId) {
      if (turn.name === 'none') return stunOnly;
      // kiểm ngân sách TRƯỚC khi gọi nhà cung cấp: hết ngân sách thì không phát sinh hóa đơn
      if (!(await budget.allowRelay(userId))) return stunOnly;
      try {
        const iceServers = await turn.issue(userId, ICE_TTL_SEC);
        return { iceServers, relayAvailable: hasTurn(iceServers), ttlSec: turn.ttlSec ?? ICE_TTL_SEC };
      } catch (err) {
        log.warn({ provider: turn.name, reason: err instanceof Error && err.name === 'TurnError' ? err.message : 'error' }, 'turn issue failed, falling back to STUN');
        return stunOnly;
      }
    }
  };
}
