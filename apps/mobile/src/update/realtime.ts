import { gatewayBaseUrl } from '@vietlearning/api-client/config';
import { APP_CHANNEL, getAppBuild } from './appInfo';
import { notifyUpdateRequired } from './bridge';
import { createAppWebSocketCtor } from './networkHeaders';

export const AppGatewayWebSocket = createAppWebSocketCtor({
  getBaseUrl: gatewayBaseUrl,
  getBuild: getAppBuild,
});

/** Cấu hình WebSocket dùng chung cho mọi kết nối thời gian thực tới Gateway. */
export function appRealtimeDefaults() {
  const build = getAppBuild();
  return {
    WebSocket: AppGatewayWebSocket,
    ...(build > 0 ? { build } : {}),
    onUpdateRequired: (info: { minBuild: number; channel: string }) => {
      notifyUpdateRequired({ minBuild: info.minBuild, channel: APP_CHANNEL });
    },
  };
}
