import { and, count, desc, eq, gt, gte, isNull } from 'drizzle-orm';
import type { AdminMetrics } from '@vietlearning/contracts/api';
import { schema, type Db } from '../../db/client.js';

const { refreshTokens, users } = schema;
const WINDOW_MS = 30 * 86_400_000;
/** Mỗi lần phát hành thêm một bản dựng: chỉ cần các nhóm đông nhất để quyết định ép cập nhật */
const MAX_GROUPS = 60;

/**
 * Phiên còn dùng được của người học trong 30 ngày, gộp theo app và bản dựng. Chỉ số đếm, không định danh.
 * Token xoay vòng mỗi lần làm mới nên `created_at` của token còn sống là lần dùng gần nhất của phiên.
 */
export async function loadAppClients(db: Db, now: Date): Promise<NonNullable<AdminMetrics['appClients30d']>> {
  const sessions = count();
  const rows = await db
    .select({ channel: refreshTokens.appChannel, build: refreshTokens.appBuild, sessions })
    .from(refreshTokens)
    .innerJoin(users, eq(users.id, refreshTokens.userId))
    .where(and(
      isNull(refreshTokens.revokedAt),
      gt(refreshTokens.expiresAt, now),
      gte(refreshTokens.createdAt, new Date(now.getTime() - WINDOW_MS)),
      isNull(users.lockedAt),
      isNull(users.deletedAt),
      isNull(users.deleteAt)
    ))
    .groupBy(refreshTokens.appChannel, refreshTokens.appBuild)
    .orderBy(desc(sessions))
    .limit(MAX_GROUPS);
  return rows.map((r) => ({ channel: r.channel ?? ('unknown' as const), build: r.build, sessions: r.sessions }));
}
