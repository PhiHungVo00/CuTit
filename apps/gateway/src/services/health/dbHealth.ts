/**
 * Sức khỏe cơ sở dữ liệu cho dịch vụ canh sập (GET /healthz/db).
 *
 * Dịch vụ canh gọi mỗi vài phút; nếu lần nào cũng truy vấn thì Neon không bao giờ ngủ và hết hạn mức tháng. Vì vậy:
 *  - đang khỏe: dùng lại kết quả trong 3 giờ;
 *  - đang hỏng: hỏi lại mỗi phút;
 *  - vừa có lỗi 5xx (`suspect`): lần gọi kế tiếp hỏi ngay, nhưng cách lần trước ít nhất 10 giây.
 */
const HEALTHY_TTL_MS = 3 * 60 * 60_000;
const UNHEALTHY_TTL_MS = 60_000;
const SUSPECT_TTL_MS = 10_000;

export interface DbHealth {
  check(): Promise<boolean>;
  suspect(): void;
}

export function createDbHealth(
  ping: () => Promise<unknown>,
  opts: { clock?: () => Date; timeoutMs?: number; onFailure?: (err: unknown) => void } = {}
): DbHealth {
  const now = () => (opts.clock?.() ?? new Date()).getTime();
  const timeoutMs = opts.timeoutMs ?? 8_000; // Neon đang ngủ cần khoảng một giây để dậy
  let last: { ok: boolean; at: number } | undefined;
  let suspected = false;
  let running: Promise<boolean> | undefined;

  const probe = async (): Promise<boolean> => {
    suspected = false;
    let timer: NodeJS.Timeout | undefined;
    let ok = true;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('db health timeout')), timeoutMs);
      });
      await Promise.race([ping(), timeout]);
    } catch (err) {
      ok = false;
      opts.onFailure?.(err);
    } finally {
      clearTimeout(timer);
    }
    last = { ok, at: now() };
    return ok;
  };

  return {
    check() {
      if (running) return running;
      if (last) {
        const ttl = suspected ? SUSPECT_TTL_MS : last.ok ? HEALTHY_TTL_MS : UNHEALTHY_TTL_MS;
        if (now() - last.at < ttl) return Promise.resolve(last.ok);
      }
      running = probe().finally(() => {
        running = undefined;
      });
      return running;
    },
    suspect() {
      suspected = true;
    }
  };
}
