import { eq } from 'drizzle-orm';
import { WsCloseCode, type GatewayAppChannel, type GatewayAppVersionsConfig } from '@vietlearning/contracts/api';
import { schema, type DbProvider } from '../../db/client.js';
import { chatEligibilityFields, classifyChatUser, eligibilityError } from '../social/eligibility.js';
import type { AppVersionStore } from '../appVersion/store.js';
import { accessSession, liveFamily } from '../auth/accessSession.js';

export type WsVerifyResult = { ok: true; userId: string; expMs: number; family?: string } | { ok: false; code: number; reason: string };

export interface WsVerifierDeps {
  /** kiểm chữ ký + hạn của JWT; ném nếu sai (thường là `app.jwt.verify`) */
  jwtVerify: (token: string) => unknown;
  db: DbProvider;
  now: () => number;
  log?: { warn: (o: object, msg: string) => void };
}

const fail = (code: number, reason: string): WsVerifyResult => ({ ok: false, code, reason });

/**
 * Xác thực một access token cho WebSocket — đủ như `RequestPipeline.authenticate` (typ:'access', người dùng còn, không chờ xóa)
 * CỘNG điều kiện chat (spec 5.1): không khách, đã có handle, không bị khóa chat.
 * 4401 = token/tài khoản không còn dùng được (làm mới/đăng nhập lại); 4403 = có tài khoản nhưng không được chat.
 */
export function createWsVerifier(deps: WsVerifierDeps) {
  return async function verify(token: string): Promise<WsVerifyResult> {
    let payload: { sub?: unknown; typ?: unknown; exp?: unknown; fam?: unknown };
    try {
      payload = deps.jwtVerify(token) as typeof payload;
    } catch {
      return fail(WsCloseCode.unauthorized, 'invalid_token');
    }
    const session = accessSession(payload);
    if (!session || typeof payload.exp !== 'number') {
      return fail(WsCloseCode.unauthorized, 'invalid_token');
    }
    const { userId, family } = session;
    try {
      const d = await deps.db.get();
      const now = new Date(deps.now());
      const [row] = await d
        .select({
          ...chatEligibilityFields(d, now),
          deletedAt: schema.users.deletedAt
        })
        .from(schema.users)
        .leftJoin(schema.socialProfiles, eq(schema.socialProfiles.userId, schema.users.id))
        .where(eq(schema.users.id, userId));
      if (!row || row.deletedAt) return fail(WsCloseCode.unauthorized, 'account_deleted');
      if (row.deleteAt) {
        return row.deleteAt.getTime() > now.getTime()
          ? fail(WsCloseCode.forbidden, 'account_pending_deletion')
          : fail(WsCloseCode.unauthorized, 'account_deleted');
      }
      if (!(await liveFamily(d, session, now))) return fail(WsCloseCode.unauthorized, 'session_revoked');
      const eligibility = classifyChatUser(row);
      if (!eligibility.ok) return fail(WsCloseCode.forbidden, eligibilityError(eligibility.reason).code);
    } catch (err) {
      deps.log?.warn({ err }, 'ws verify: lỗi DB');
      return fail(1011, 'internal_error');
    }
    return { ok: true, userId, expMs: payload.exp * 1000, family };
  };
}

type ChannelConfig = GatewayAppVersionsConfig['web'];

/**
 * `hello` không có kênh (contract), nên: có `?channel=web|play|apk|rn` thì theo kênh đó; không có thì CHỈ chặn khi build nhỏ hơn
 * `minBuild` của MỌI kênh đã cấu hình (chắc chắn quá cũ). Giữ ân hạn `minBuildEnforceAt` như `updateGate`.
 */
export function buildAllowed(store: AppVersionStore, build: number, channel: GatewayAppChannel | undefined, nowMs: number): boolean {
  const cfg = store.get();
  const blocked = (ch: ChannelConfig): boolean => {
    if (build >= ch.minBuild) return false;
    return ch.minBuildEnforceAt === null || nowMs >= Date.parse(ch.minBuildEnforceAt);
  };
  if (channel) {
    const ch = cfg[channel];
    return ch ? !blocked(ch) : true;
  }
  return !Object.values(cfg)
    .filter((ch): ch is ChannelConfig => ch !== undefined)
    .every((ch) => blocked(ch));
}
