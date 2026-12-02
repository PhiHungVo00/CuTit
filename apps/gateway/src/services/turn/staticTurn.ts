import type { GatewayConfig } from '../../config.js';
import { splitList, stunServers, type TurnProvider } from './TurnProvider.js';

/** coturn tự dựng để thử: một tài khoản dùng chung cấu hình qua env (KHÔNG dùng cho production có người lạ). */
export const staticTurn = (config: GatewayConfig): TurnProvider => ({
  name: 'static',
  issue: async () => {
    const urls = splitList(config.TURN_STATIC_URLS).filter((u) => /^turns?:/i.test(u)).slice(0, 10);
    const turn = urls.length ? [{ urls, ...(config.TURN_STATIC_USER ? { username: config.TURN_STATIC_USER } : {}), ...(config.TURN_STATIC_CREDENTIAL ? { credential: config.TURN_STATIC_CREDENTIAL } : {}) }] : [];
    return [...stunServers(config), ...turn];
  }
});
