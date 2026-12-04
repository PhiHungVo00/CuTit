import { eq } from 'drizzle-orm';
import { WsCloseCode } from '@vietlearning/contracts/api';
import { schema, type DbProvider } from '../../db/client.js';
import type { CallsService } from '../calls/calls.js';
import type { RealtimeHub } from '../realtime/RealtimeHub.js';

/** Đổi mật khẩu: chờ chừng này rồi mới đóng WS, để máy vừa đổi kịp lưu token mới trước khi làm mới phiên. */
export const REVOKE_CLOSE_DELAY_MS = 3_000;

/**
 * Việc phải làm SAU commit khi MỌI phiên của một người bị thu hồi (đăng xuất mọi máy, đổi/đặt lại mật khẩu):
 * xóa push token (không biết token nào thuộc phiên nào; máy còn đăng nhập tự đăng ký lại), rời mọi cuộc gọi, đóng WebSocket.
 * Đóng bằng 4401 (KHÔNG 4403 = "bị khóa chat", client sẽ không thử lại): client làm mới phiên, máy bị thu hồi thành signed_out.
 * KHÔNG dùng cho đăng xuất một máy: các máy khác vẫn đăng nhập.
 */
export function createSessionRevoker(deps: {
  db: DbProvider;
  calls: CallsService;
  hub: RealtimeHub;
  closeDelayMs?: number;
  log: { warn: (o: object, msg: string) => void };
}) {
  const timers = new Set<NodeJS.Timeout>();
  const close = (userId: string, keepFamily?: string): void =>
    deps.hub.closeUser(userId, WsCloseCode.unauthorized, 'session_revoked', keepFamily);
  const dropPushTokens = async (userId: string): Promise<void> => {
    try {
      await (await deps.db.get()).delete(schema.pushTokens).where(eq(schema.pushTokens.userId, userId));
    } catch (err) {
      deps.log.warn({ err }, 'session revoke: không xóa được push token');
    }
  };
  return {
    dropPushTokens,
    /**
     * `deferClose`: người gọi còn đang chờ nhận token mới. `keepFamily`: họ phiên mới đó, không đóng kết nối của nó.
     * Không ném lỗi (thu hồi đã commit).
     */
    async revokedAll(userId: string, opts: { deferClose?: boolean; keepFamily?: string } = {}): Promise<void> {
      await dropPushTokens(userId);
      await deps.calls.leaveAll(userId).catch((err: unknown) => deps.log.warn({ err }, 'session revoke: không rời được cuộc gọi'));
      if (!opts.deferClose) return close(userId, opts.keepFamily);
      const t = setTimeout(() => (timers.delete(t), close(userId, opts.keepFamily)), deps.closeDelayMs ?? REVOKE_CLOSE_DELAY_MS).unref();
      timers.add(t);
    },
    dispose(): void {
      for (const t of timers) clearTimeout(t);
      timers.clear();
    }
  };
}
export type SessionRevoker = ReturnType<typeof createSessionRevoker>;
