import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, gte, isNotNull, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { RECOVERY_ALPHABET, RECOVERY_CODE_LENGTH, formatRecoveryCode, type AuthTokens } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import type { AppClient } from '../appVersion/updateGate.js';
import { forgetAccessSessions } from './accessSession.js';

/**
 * Phát hành và xoay vòng token cho tài khoản khách.
 * - Access token: JWT HS256 { sub, typ: 'access', fam }, hết hạn sau ACCESS_TTL_S. `fam` = họ refresh token sinh ra nó:
 *   chỗ nào cần biết phiên đã bị thu hồi chưa (đăng ký push token, đóng WebSocket) thì so theo họ, không cần mốc thời gian.
 * - Refresh token: 32 byte ngẫu nhiên, DB chỉ lưu sha256; dùng một lần (mỗi lần làm mới => token mới).
 * - Mã khôi phục: 16 ký tự Crockford base32 (80 bit), DB chỉ lưu sha256 (đủ entropy nên không cần băm chậm;
 *   /auth/recover còn bị giới hạn số lần theo IP).
 */
export const ACCESS_TTL_S = 15 * 60;
export const REFRESH_TTL_MS = 90 * 24 * 3600 * 1000;
/** Thời gian cho gửi lại token vừa xoay vòng khi máy chưa nhận được phản hồi (tải lại trang, rớt mạng).
 *  Điện thoại có thể mất mạng hàng giờ nên để 24 giờ. Đánh đổi: token đã xoay mà bị lộ thì đổi được lâu hơn,
 *  tới khi máy thật làm mới lần kế tiếp, lúc đó cả họ bị thu hồi. */
export const REFRESH_RETRY_MS = 24 * 60 * 60 * 1000;
/** Trần của cột integer: header do máy khách gửi nên số lớn hơn thì bỏ qua, không để hỏng việc đăng nhập */
const MAX_APP_BUILD = 2_147_483_647;

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

export const sha256 = (s: string): string => createHash('sha256').update(s).digest('hex');

export function newRecoveryCode(): string {
  // 256 chia hết cho 32 => lấy 5 bit thấp của mỗi byte vẫn phân bố đều
  return [...randomBytes(RECOVERY_CODE_LENGTH)].map((b) => RECOVERY_ALPHABET[b & 31]).join('');
}

export { formatRecoveryCode };

/**
 * `familyId`: khi XOAY VÒNG phải truyền họ của token cũ (tường minh). Bỏ trống = đăng nhập mới => họ mới (mặc định DB).
 * Quên truyền khi xoay vòng sẽ âm thầm tạo họ mới và làm hỏng việc thu hồi theo họ.
 * `client`: app đang xin token (header x-app-channel, x-app-build), để trang quản trị biết còn ai dùng bản cũ.
 */
export async function issueTokens(app: FastifyInstance, db: Db | Tx, userId: string, now = new Date(), familyId?: string, client?: AppClient | null): Promise<AuthTokens> {
  const refreshToken = randomBytes(32).toString('base64url');
  const [row] = await db
    .insert(schema.refreshTokens)
    .values({
      userId,
      tokenHash: sha256(refreshToken),
      expiresAt: new Date(now.getTime() + REFRESH_TTL_MS),
      ...(familyId ? { familyId } : {}),
      ...(client && client.build <= MAX_APP_BUILD ? { appChannel: client.channel, appBuild: client.build } : {})
    })
    .returning({ familyId: schema.refreshTokens.familyId });
  const accessToken = app.jwt.sign({ sub: userId, typ: 'access', fam: row!.familyId }, { expiresIn: ACCESS_TTL_S });
  return { accessToken, refreshToken, expiresIn: ACCESS_TTL_S, userId };
}

/** Giữ cho nơi gọi cũ; /refresh mới dùng classifyRefreshFailure (thu hồi cả họ) */
export async function refreshTokenOwnerIfReused(db: Db, refreshToken: string): Promise<string | null> {
  const [row] = await db
    .select({ userId: schema.refreshTokens.userId, revokedAt: schema.refreshTokens.revokedAt })
    .from(schema.refreshTokens)
    .where(eq(schema.refreshTokens.tokenHash, sha256(refreshToken)));
  return row?.revokedAt ? row.userId : null;
}

/**
 * Khóa dòng user (FOR UPDATE) trước khi thu hồi token: xung đột với `key share` mà xoay vòng đang giữ, nên bên thu hồi chờ
 * xoay vòng commit rồi mới chạy UPDATE (câu mới, thấy được token vừa chèn). Không khóa thì trên Postgres (READ COMMITTED)
 * UPDATE bỏ sót token mới và phiên "đã đăng xuất" vẫn sống. Phải gọi TRONG giao dịch, trước mọi khóa token.
 */
export async function lockUserSessions(tx: Db | Tx, userId: string): Promise<void> {
  await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
}

export type RefreshFailure =
  | { kind: 'reused'; userId: string }
  | { kind: 'pending_deletion'; userId: string }
  | { kind: 'unknown' };

/**
 * Sau khi xoay vòng thất bại, phân loại để route trả đúng mã:
 *  - 'pending_deletion': chủ token đang chờ xóa (token bị thu hồi lúc bấm xóa) => client giữ dữ liệu, hỏi người dùng.
 *  - 'reused': token từng hợp lệ nhưng đã bị thu hồi/xoay vòng => dấu hiệu bị lộ; THU HỒI CẢ HỌ (RFC 9700 §4.14.2).
 *  - 'unknown': token lạ.
 */
export async function classifyRefreshFailure(db: Db, refreshToken: string, now = new Date()): Promise<RefreshFailure> {
  const [row] = await db
    .select({ userId: schema.refreshTokens.userId, familyId: schema.refreshTokens.familyId, revokedAt: schema.refreshTokens.revokedAt, deleteAt: schema.users.deleteAt })
    .from(schema.refreshTokens)
    .innerJoin(schema.users, eq(schema.users.id, schema.refreshTokens.userId))
    .where(eq(schema.refreshTokens.tokenHash, sha256(refreshToken)));
  if (!row) return { kind: 'unknown' };
  if (row.deleteAt && row.deleteAt.getTime() > now.getTime()) return { kind: 'pending_deletion', userId: row.userId };
  if (!row.revokedAt) return { kind: 'unknown' }; // hết hạn tự nhiên
  await db.transaction(async (tx) => {
    await lockUserSessions(tx, row.userId);
    await tx
      .update(schema.refreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(schema.refreshTokens.familyId, row.familyId), isNull(schema.refreshTokens.revokedAt)));
    await tx.delete(schema.pushTokens).where(and(eq(schema.pushTokens.userId, row.userId), eq(schema.pushTokens.familyId, row.familyId)));
  });
  forgetAccessSessions(db, row.userId);
  return { kind: 'reused', userId: row.userId };
}

/**
 * Đổi refresh token hợp lệ lấy cặp token mới CÙNG HỌ; token cũ bị thu hồi. Thu hồi và chèn nằm trong MỘT giao dịch:
 * không có lúc nào họ "không còn token sống", chèn lỗi thì token cũ vẫn dùng được. null = không hợp lệ/hết hạn/đã dùng/chủ đang chờ xóa. */
export async function rotateRefreshToken(app: FastifyInstance, db: Db, refreshToken: string, now = new Date(), client?: AppClient | null): Promise<AuthTokens | null> {
  const hash = sha256(refreshToken);
  return db.transaction(async (tx) => {
    // Kiểm CHỦ TOKEN trước khi thu hồi: người đang chờ xóa không được làm "cháy" token (sau khôi phục token vẫn dùng được)
    const [live] = await tx
      .select({ userId: schema.refreshTokens.userId, familyId: schema.refreshTokens.familyId })
      .from(schema.refreshTokens)
      .innerJoin(schema.users, eq(schema.users.id, schema.refreshTokens.userId))
      .where(
        and(
          eq(schema.refreshTokens.tokenHash, hash),
          isNull(schema.refreshTokens.revokedAt),
          gt(schema.refreshTokens.expiresAt, now),
          isNull(schema.users.deletedAt),
          isNull(schema.users.deleteAt)
        )
      )
      // Khóa dòng USER trước dòng token (cùng thứ tự với scheduleDeletion/xóa cứng): chèn token mới cần khóa này (khóa ngoại),
      // xin muộn thì hai bên chờ vòng nhau (deadlock)
      .for('key share', { of: schema.users });
    if (!live) return null;
    // Điều kiện revoked_at IS NULL nằm trong UPDATE: hai lần xoay vòng đồng thời chỉ một lần thắng
    const won = await tx
      .update(schema.refreshTokens)
      .set({ revokedAt: now, lastUsedAt: now })
      .where(and(eq(schema.refreshTokens.tokenHash, hash), isNull(schema.refreshTokens.revokedAt)))
      .returning({ id: schema.refreshTokens.id });
    return won.length ? issueTokens(app, tx, live.userId, now, live.familyId, client) : null;
  });
}

/**
 * Máy gửi lại token vừa xoay vòng vì chưa nhận được phản hồi => cấp lại, thay token kế tiếp mà máy không có.
 * Chỉ khi: token bị thu hồi DO XOAY VÒNG (có last_used_at; đăng xuất thì không) trong REFRESH_RETRY_MS, là lần xoay mới nhất
 * của họ, và họ còn token sống. Token kế tiếp bị thu hồi mà không có last_used_at: ai dùng nó sau đó (tức có hai nơi cùng
 * giữ token) vẫn bị coi là dùng lại => thu hồi cả họ như trước.
 * Điện thoại có thể mất mạng hàng giờ nên cửa sổ là 24 giờ. Đánh đổi: token đã xoay mà bị lộ thì đổi được lâu hơn,
 * tới khi máy thật làm mới lần kế tiếp, lúc đó cả họ bị thu hồi.
 */
export async function retryRotation(app: FastifyInstance, db: Db, refreshToken: string, now = new Date(), client?: AppClient | null): Promise<AuthTokens | null> {
  const hash = sha256(refreshToken);
  const t = schema.refreshTokens;
  const [hint] = await db.select({ userId: t.userId }).from(t).where(eq(t.tokenHash, hash));
  if (!hint) return null;
  return db.transaction(async (tx) => {
    await lockUserSessions(tx, hint.userId);
    const [old] = await tx
      .select({ id: t.id, familyId: t.familyId, lastUsedAt: t.lastUsedAt })
      .from(t)
      .innerJoin(schema.users, eq(schema.users.id, t.userId))
      .where(
        and(
          eq(t.tokenHash, hash),
          isNotNull(t.revokedAt),
          gt(t.lastUsedAt, new Date(now.getTime() - REFRESH_RETRY_MS)),
          gt(t.expiresAt, now),
          isNull(schema.users.deletedAt),
          isNull(schema.users.deleteAt)
        )
      );
    if (!old?.lastUsedAt) return null;
    const [newer] = await tx.select({ id: t.id }).from(t).where(and(eq(t.familyId, old.familyId), ne(t.id, old.id), gte(t.lastUsedAt, old.lastUsedAt))).limit(1);
    if (newer) return null;
    const lost = await tx
      .update(t)
      .set({ revokedAt: now })
      .where(and(eq(t.familyId, old.familyId), isNull(t.revokedAt)))
      .returning({ id: t.id });
    return lost.length ? issueTokens(app, tx, hint.userId, now, old.familyId, client) : null;
  });
}
