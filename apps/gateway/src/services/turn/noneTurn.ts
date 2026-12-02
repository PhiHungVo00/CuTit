import type { GatewayConfig } from '../../config.js';
import { stunServers, type TurnProvider } from './TurnProvider.js';

/** Mặc định: chỉ STUN (miễn phí). Hai máy sau NAT đối xứng có thể không nối được — chấp nhận ở bản đầu. */
export const noneTurn = (config: GatewayConfig): TurnProvider => ({
  name: 'none',
  issue: async () => stunServers(config)
});
