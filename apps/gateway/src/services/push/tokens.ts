import { and, asc, eq, inArray, isNotNull, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { PushToken } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';
import { lockUserSessions } from '../auth/tokens.js';

const { pushTokens } = schema;

/** Trần số token/người (một người có vài máy; vượt thì bỏ token cũ nhất của CHÍNH người đó). */
export const PUSH_TOKENS_PER_USER = 10;
/** Token đã bị nhà cung cấp loại: dọn sau 7 ngày; token không thấy hoạt động quá 60 ngày: dọn. */
const DISABLED_KEEP_MS = 7 * 86_400_000;
const STALE_MS = 60 * 86_400_000;

/**
 * GIẢ ĐỊNH BẢO MẬT: token FCM là bí mật có entropy cao, chỉ máy của chính người dùng biết; vì vậy ai trình được token thì được coi là
 * chủ máy và token được CHUYỂN cho họ (cùng máy đổi tài khoản). Chỉ người đủ điều kiện chat mới đăng ký được (route kiểm cổng).
 * Đăng ký token thiết bị. Một thiết bị một người: token đã có của NGƯỜI KHÁC được CHUYỂN cho người mới (đăng nhập tài khoản khác
 * trên cùng máy) và bật lại; đăng ký lặp chỉ làm mới `last_seen_at`. Vượt trần ⇒ xóa các token cũ nhất của người này.
 * `family` = họ phiên trong access token: phiên đã bị thu hồi thì KHÔNG đăng ký (trả false). Access token cũ còn hạn tới 15 phút,
 * không kiểm thì máy vừa bị đá ra lại nhận push. Khóa dòng user trong cùng giao dịch: thu hồi đồng thời phải chờ, rồi mới xóa token.
 * Token cấp trước khi có `fam` (không có family) vẫn qua, tự hết sau 15 phút.
 */
export async function registerPushToken(db: Db, userId: string, t: PushToken, now = new Date(), family?: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (family) {
      // Chờ xoay vòng/thu hồi đang dở của người này commit rồi mới đọc (không thì đang xoay sẽ không thấy token mới => 401 oan).
      // Khóa user trước token, cùng thứ tự với các đường thu hồi.
      await lockUserSessions(tx, userId);
      const r = schema.refreshTokens;
      const [live] = await tx
        .select({ id: r.id })
        .from(r)
        .where(and(eq(r.userId, userId), eq(r.familyId, family), isNull(r.revokedAt)))
        .limit(1)
        .for('share');
      if (!live) return false;
    }
    await tx
      .insert(pushTokens)
      .values({ userId, token: t.token, platform: t.platform, appBuild: t.appBuild, locale: t.locale, callActions: t.callActions ?? false, consentId: t.consentId, createdAt: now, lastSeenAt: now })
      .onConflictDoUpdate({
        target: pushTokens.token,
        set: { userId, platform: t.platform, appBuild: t.appBuild, locale: t.locale, callActions: t.callActions ?? false, consentId: t.consentId, lastSeenAt: now, disabledAt: null }
      });
    const mine = await tx
      .select({ id: pushTokens.id })
      .from(pushTokens)
      .where(and(eq(pushTokens.userId, userId), ne(pushTokens.token, t.token)))
      // token đã chết đi trước, rồi tới token lâu không thấy nhất
      .orderBy(sql`${pushTokens.disabledAt} is null`, asc(pushTokens.lastSeenAt));
    const excess = mine.length + 1 - PUSH_TOKENS_PER_USER;
    if (excess > 0) {
      await tx.delete(pushTokens).where(inArray(pushTokens.id, mine.slice(0, excess).map((r) => r.id)));
    }
    return true;
  });
}

/** Hủy token CỦA CHÍNH MÌNH (đăng xuất). Token của người khác/không tồn tại: không làm gì (không lộ gì). */
export async function removePushToken(db: Db, userId: string, token: string): Promise<void> {
  await db.delete(pushTokens).where(and(eq(pushTokens.userId, userId), eq(pushTokens.token, token)));
}

export async function revokePushConsent(db: Db, userId: string, consentId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await lockUserSessions(tx, userId);
    await tx.delete(pushTokens).where(and(eq(pushTokens.userId, userId), eq(pushTokens.consentId, consentId)));
  });
}

export async function activeTokensOf(db: Db, userId: string): Promise<Array<{ token: string; locale: 'vi' | 'en'; callActions: boolean; consentId: string | null }>> {
  return db
    .select({ token: pushTokens.token, locale: pushTokens.locale, callActions: pushTokens.callActions, consentId: pushTokens.consentId })
    .from(pushTokens)
    .where(and(eq(pushTokens.userId, userId), isNotNull(pushTokens.consentId), isNull(pushTokens.disabledAt)));
}

export async function disableTokens(db: Db, tokens: readonly string[], now = new Date()): Promise<void> {
  if (!tokens.length) return;
  await db.update(pushTokens).set({ disabledAt: now }).where(and(inArray(pushTokens.token, [...tokens]), isNull(pushTokens.disabledAt)));
}

/** Dọn token mồ côi (đã chết quá 7 ngày hoặc quá 60 ngày không hoạt động). Trả số dòng đã xóa. */
export async function purgeStalePushTokens(db: Db, now = new Date()): Promise<number> {
  const rows = await db
    .delete(pushTokens)
    .where(
      or(
        and(isNotNull(pushTokens.disabledAt), lt(pushTokens.disabledAt, new Date(now.getTime() - DISABLED_KEEP_MS))),
        lt(pushTokens.lastSeenAt, new Date(now.getTime() - STALE_MS))
      )
    )
    .returning({ id: pushTokens.id });
  return rows.length;
}
