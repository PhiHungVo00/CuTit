import type { FastifyBaseLogger } from 'fastify';
import type { DbProvider } from '../db/client.js';
import type { PushProvider } from '../services/push/PushProvider.js';
import { processDueBroadcasts, purgeOldBroadcastDeliveries } from '../services/push/broadcasts.js';

const POLL_MS = 30_000;
const PURGE_EVERY_MS = 24 * 3600_000;

/**
 * Job quét và gửi các thông báo đẩy hàng loạt đến giờ (hoặc bị gián đoạn sau restart).
 * Idempotent nhờ sổ `push_broadcast_deliveries`; tự dọn sổ cũ sau 14 ngày.
 */
export function startBroadcastDispatchJob(o: {
  db: DbProvider;
  provider: PushProvider | null;
  minAppBuild: number;
  pushEnabled: () => Promise<boolean>;
  broadcastEnabled: () => Promise<boolean>;
  log: FastifyBaseLogger;
  enabled: boolean;
  now?: () => Date;
}): { kick(): void; stop(): void } {
  if (!o.enabled || !o.provider) return { kick: () => undefined, stop: () => undefined };
  let stopped = false;
  let running = false;
  let rerun = false;
  let lastPurgeAt = 0;

  const tick = async () => {
    if (stopped) return;
    if (running) {
      rerun = true;
      return;
    }
    running = true;
    try {
      const now = (o.now ?? (() => new Date()))();
      await processDueBroadcasts({
        db: o.db,
        provider: o.provider,
        minAppBuild: o.minAppBuild,
        pushEnabled: o.pushEnabled,
        broadcastEnabled: o.broadcastEnabled,
        log: o.log,
        now: o.now
      });
      if (now.getTime() - lastPurgeAt >= PURGE_EVERY_MS) {
        lastPurgeAt = now.getTime();
        await purgeOldBroadcastDeliveries(await o.db.get(), now);
      }
    } catch (err) {
      o.log.warn({ err }, 'broadcast dispatch tick failed');
    } finally {
      running = false;
      if (rerun && !stopped) {
        rerun = false;
        void tick();
      }
    }
  };

  const timer = setInterval(() => void tick(), POLL_MS).unref();
  return {
    kick: () => void tick(),
    stop: () => {
      stopped = true;
      clearInterval(timer);
    }
  };
}
