import type { FastifyBaseLogger } from 'fastify';
import type { DbProvider } from '../db/client.js';
import type { PushProvider } from '../services/push/PushProvider.js';
import { nextBroadcastDueAt, processDueBroadcasts } from '../services/push/broadcasts.js';

// Nhỏ hơn giới hạn 32-bit signed int của setTimeout (~24,8 ngày) để không bị tràn về 1ms với lịch hẹn tối đa 30 ngày.
const MAX_TIMEOUT_MS = 24 * 24 * 3600_000;
// Công tắc tắt: bật lại ở trang quản trị sẽ `wake()` ngay, mốc này chỉ là lưới đỡ. Neon ngủ sau 5 phút rảnh nên
// thử lại mỗi 30 giây sẽ giữ cơ sở dữ liệu thức suốt lúc tắt.
const DISABLED_BACKOFF_MS = 30 * 60_000;
const ERROR_BACKOFF_MS = 30_000;
const MORE_DUE_DELAY_MS = 50;

export interface BroadcastDispatchJobOptions {
  db: DbProvider;
  provider: PushProvider | null;
  minAppBuild: number;
  pushEnabled: () => Promise<boolean>;
  broadcastEnabled: () => Promise<boolean>;
  log: FastifyBaseLogger;
  now?: () => Date;
  batchSize?: number;
}

export interface BroadcastDispatchJob {
  runIfNeeded(): Promise<boolean>;
  wake(): void;
  start(): () => Promise<void>;
}

/**
 * Job gửi thông báo đẩy hàng loạt theo mẫu ngủ khi rảnh của `contentJobs`:
 * - Khi khởi động nạp mốc đến hạn kế tiếp một lần (đồng thời phục hồi lô `sending` bị gián đoạn sau restart).
 * - Chỉ đặt một `setTimeout` tới mốc đến hạn kế tiếp; không còn việc thì không hẹn giờ và không truy vấn DB.
 * - Được đánh thức qua `wake()` / `kick()` khi xác nhận gửi ngay, hẹn giờ gửi hoặc chủ app bật lại công tắc thông báo.
 * - Dọn sổ giao hàng cũ (`purgeOldBroadcastDeliveries`) chạy ké lượt `hourlyPurge` trong `app.ts`, không tự đánh thức DB.
 */
export function createBroadcastDispatchJob(o: BroadcastDispatchJobOptions): BroadcastDispatchJob {
  const nowFn = o.now ?? (() => new Date());
  let mayHaveWork = true;
  let nextDueMs: number | null = null;
  let generation = 0;
  let started = false;
  let stopped = false;
  let timer: NodeJS.Timeout | undefined;
  let active: Promise<void> | undefined;
  let nextDelayMs: number | null = null;

  const clearTimer = () => {
    if (timer) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const wakeState = () => {
    mayHaveWork = true;
    nextDueMs = null;
    nextDelayMs = null;
    generation += 1;
  };

  const scheduleAt = (delayMs: number) => {
    if (!started || stopped) return;
    clearTimer();
    const clamped = Math.max(0, Math.min(delayMs, MAX_TIMEOUT_MS));
    timer = setTimeout(() => {
      timer = undefined;
      trigger();
    }, clamped).unref();
  };

  const scheduleNext = () => {
    if (!started || stopped) return;
    if (mayHaveWork) {
      scheduleAt(nextDelayMs ?? 0);
      return;
    }
    if (nextDueMs !== null) {
      scheduleAt(nextDueMs - nowFn().getTime());
      return;
    }
    clearTimer();
  };

  const runIfNeeded = async (): Promise<boolean> => {
    if (stopped || !o.provider) return false;
    const now = nowFn();
    const nowMs = now.getTime();
    if (!mayHaveWork && (nextDueMs === null || nowMs < nextDueMs)) return false;

    const gen = generation;
    nextDelayMs = null;
    try {
      const db = await o.db.get();
      let nextDue = await nextBroadcastDueAt(db, now);
      if (nextDue !== null && nextDue.getTime() <= nowMs) {
        if ((await o.pushEnabled()) && (await o.broadcastEnabled())) {
          const processed = await processDueBroadcasts({
            db: { get: async () => db, close: async () => undefined },
            provider: o.provider,
            minAppBuild: o.minAppBuild,
            pushEnabled: o.pushEnabled,
            broadcastEnabled: o.broadcastEnabled,
            log: o.log,
            now: o.now,
            batchSize: o.batchSize
          });
          const after = nowFn();
          nextDue = await nextBroadcastDueAt(db, after);
          if (generation === gen) {
            if (nextDue !== null && nextDue.getTime() <= after.getTime()) {
              // Còn chiến dịch đến hạn (vd. vượt limit(5) hoặc cờ vừa tắt giữa chừng)
              mayHaveWork = true;
              nextDueMs = nextDue.getTime();
              nextDelayMs = processed > 0 ? MORE_DUE_DELAY_MS : ERROR_BACKOFF_MS;
            } else {
              mayHaveWork = false;
              nextDueMs = nextDue ? nextDue.getTime() : null;
            }
          }
        } else if (generation === gen) {
          // Có chiến dịch đến hạn nhưng push/broadcastPush đang tắt: giãn nhịp, không quay vòng 0ms
          mayHaveWork = true;
          nextDueMs = nextDue.getTime();
          nextDelayMs = DISABLED_BACKOFF_MS;
        }
      } else if (generation === gen) {
        mayHaveWork = false;
        nextDueMs = nextDue ? nextDue.getTime() : null;
      }
      return true;
    } catch (err) {
      wakeState();
      throw err;
    }
  };

  const trigger = () => {
    if (stopped || !o.provider || active) return;
    active = runIfNeeded()
      .then(() => undefined)
      .catch((err: unknown) => {
        o.log.warn({ err }, 'broadcast dispatch tick failed');
        nextDelayMs = ERROR_BACKOFF_MS;
      })
      .finally(() => {
        active = undefined;
        scheduleNext();
      });
  };

  const wake = (): void => {
    if (stopped || !o.provider) return;
    wakeState();
    if (started && !active) scheduleAt(0);
  };

  const start = (): (() => Promise<void>) => {
    if (!o.provider) return async () => undefined;
    started = true;
    scheduleAt(0);
    return async () => {
      stopped = true;
      clearTimer();
      await active;
    };
  };

  return { runIfNeeded, wake, start };
}

export function startBroadcastDispatchJob(
  o: BroadcastDispatchJobOptions & { enabled: boolean }
): BroadcastDispatchJob & { kick(): void; stop(): Promise<void> } {
  const job = createBroadcastDispatchJob(o);
  const stop = o.enabled ? job.start() : async () => undefined;
  return { ...job, kick: job.wake, stop };
}
