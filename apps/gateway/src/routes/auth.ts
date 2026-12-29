import type { FastifyPluginAsync } from 'fastify';
import { and, eq, isNull } from 'drizzle-orm';
import {
  AuthGuestResponseSchema,
  AuthLogoutRequestSchema,
  AuthRecoverRequestSchema,
  AuthRefreshRequestSchema,
  AuthTokensSchema,
  WsCloseCode
} from '@vietlearning/contracts/api';
import type { RouteDeps } from '../app.js';
import { schema } from '../db/client.js';
import { ipRateLimitKey } from '../lib/clientIp.js';
import { parseOr400, respond } from '../lib/validate.js';
import { appClientOf } from '../services/appVersion/updateGate.js';
import { classifyRefreshFailure, formatRecoveryCode, issueTokens, newRecoveryCode, retryRotation, rotateRefreshToken, sha256 } from '../services/auth/tokens.js';
import { AuditLog } from '../services/audit/audit.js';
import { logoutByRefreshToken } from '../services/auth/lifecycle.js';
import { tombstoneReason } from '../services/auth/accounts.js';
import { passwordAuthRoutes } from './authPassword.js';

const AUTH_RATE_LIMIT_FLOOR = 10;
const AUTH_WINDOW_MS = 60_000;
const AUTH_BUCKET_LIMIT = 5000;
const authBuckets = new WeakMap<object, Map<string, { count: number; resetAt: number }>>();

/** Giới hạn động theo IP dùng chung cho /v1/auth/* khi chủ app hạ AUTH_RATE_LIMIT_PER_MINUTE dưới trần môi trường. */
export function installDynamicAuthLimit(server: Parameters<FastifyPluginAsync>[0], deps: RouteDeps): void {
  let map = authBuckets.get(deps.settings);
  if (!map) {
    map = new Map();
    authBuckets.set(deps.settings, map);
  }
  const buckets = map;
  server.addHook('onRequest', async (req, reply) => {
    const { effective } = await deps.settings.read();
    const max = Math.max(AUTH_RATE_LIMIT_FLOOR, effective.AUTH_RATE_LIMIT_PER_MINUTE);
    if (max >= deps.config.AUTH_RATE_LIMIT_PER_MINUTE) return;
    const now = deps.clock().getTime();
    const key = ipRateLimitKey(req);
    let entry = buckets.get(key);
    if (!entry || entry.resetAt <= now) {
      if (entry) buckets.delete(key);
      if (buckets.size >= AUTH_BUCKET_LIMIT) {
        for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k);
        while (buckets.size >= AUTH_BUCKET_LIMIT) {
          const oldest = buckets.keys().next().value;
          if (oldest === undefined) break;
          buckets.delete(oldest);
        }
      }
      entry = { count: 0, resetAt: now + AUTH_WINDOW_MS };
      buckets.set(key, entry);
    }
    entry.count++;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      deps.audit.noteRateLimited(AuditLog.context(req), req.url.split('?')[0]);
      reply
        .header('retry-after', String(retrySec))
        .header('x-ratelimit-limit', String(max))
        .header('x-ratelimit-remaining', '0')
        .status(429)
        .send({ statusCode: 429, error: 'Too Many Requests', message: `Rate limit exceeded, retry in ${retrySec} seconds` });
    }
  });
}

/**
 * /v1/auth/* — KHÔNG đi qua hook xác thực (đây là nơi lấy token), nhưng bị giới hạn theo IP
 * (đăng ký ở app.ts) vì mỗi tài khoản khách mới là một hạn mức AI mới.
 */
export const authRoutes: FastifyPluginAsync<RouteDeps> = async (server, deps) => {
  const { db, audit } = deps;
  // Dự án 3 Task 2: đăng ký/đăng nhập mật khẩu, quên/đặt lại mật khẩu (routes/authPassword.ts, cùng prefix + giới hạn IP)
  await server.register(passwordAuthRoutes, deps);

  // POST /v1/auth/guest: tạo tài khoản khách, trả token + mã khôi phục (một lần duy nhất)
  server.post('/guest', async (req) => {
    const d = await db.get();
    const code = newRecoveryCode();
    const [user] = await d.insert(schema.users).values({ isGuest: true, recoveryCodeHash: sha256(code) }).returning({ id: schema.users.id });
    const tokens = await issueTokens(server, d, user.id, undefined, undefined, appClientOf(req));
    audit.record('auth.guest_created', { outcome: 'success', userId: user.id, ctx: AuditLog.context(req) });
    return respond(AuthGuestResponseSchema, { ...tokens, recoveryCode: formatRecoveryCode(code) });
  });

  // POST /v1/auth/refresh: xoay vòng refresh token
  server.post('/refresh', async (req, reply) => {
    const body = parseOr400(AuthRefreshRequestSchema, req.body, reply);
    if (!body) return reply;
    const d = await db.get();
    const client = appClientOf(req);
    const tokens =
      (await rotateRefreshToken(server, d, body.refreshToken, undefined, client)) ?? (await retryRotation(server, d, body.refreshToken, undefined, client));
    if (!tokens) {
      const ctx = AuditLog.context(req);
      // Chủ token đang chờ xóa: báo riêng (client giữ dữ liệu, hỏi người dùng đăng nhập để khôi phục)
      const failure = await classifyRefreshFailure(d, body.refreshToken, new Date());
      if (failure.kind === 'pending_deletion') return reply.status(401).send({ error: 'account_pending_deletion' });
      // Token đã xoay vòng bị dùng lại: dấu hiệu token bị lộ/sao chép (hoặc client gửi trùng) => đã thu hồi cả họ; ghi audit
      const owner = failure.kind === 'reused' ? failure.userId : null;
      if (owner) audit.record('auth.refresh_reuse', { outcome: 'failure', userId: owner, ctx });
      // Tài khoản đã bị xóa (ở máy khác): báo riêng để client xóa dữ liệu trên máy thay vì tạo khách mới.
      // Khách rỗng đã gộp vào tài khoản Google (bia mộ 'merged') => account_merged: mời đăng nhập, KHÔNG xóa dữ liệu máy
      const tomb = await tombstoneReason(d, sha256(body.refreshToken));
      if (!tomb && !owner) audit.noteAuthFailure(ctx, 'invalid_refresh_token');
      const error = tomb === 'merged' ? 'account_merged' : tomb === 'upgraded' ? 'account_upgraded' : tomb ? 'account_deleted' : 'invalid_refresh_token';
      return reply.status(401).send({ error });
    }
    return respond(AuthTokensSchema, tokens);
  });

  // POST /v1/auth/recover: máy mới nhập mã khôi phục => token của tài khoản cũ
  server.post('/recover', async (req, reply) => {
    const body = parseOr400(AuthRecoverRequestSchema, req.body, reply);
    if (!body) return reply;
    const d = await db.get();
    const [user] = await d
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(and(eq(schema.users.recoveryCodeHash, sha256(body.recoveryCode)), isNull(schema.users.deletedAt), eq(schema.users.isGuest, true)));
    const ctx = AuditLog.context(req);
    if (!user) {
      // Dự án 3: mã của khách ĐÃ NÂNG CẤP => account_upgraded (mời đăng nhập, KHÔNG xóa dữ liệu máy như account_deleted);
      // đã gộp vào tài khoản khác => account_merged (Task 5 ghi bia mộ này)
      const tomb = await tombstoneReason(d, sha256(body.recoveryCode));
      const reason = tomb === 'upgraded' ? 'account_upgraded' : tomb === 'merged' ? 'account_merged' : tomb ? 'account_deleted' : 'invalid_recovery_code';
      audit.record('auth.recover', { outcome: 'failure', ctx, metadata: { reason } });
      audit.noteAuthFailure(ctx, reason);
      return reply.status(401).send({ error: reason });
    }
    const tokens = await issueTokens(server, d, user.id, undefined, undefined, appClientOf(req));
    audit.record('auth.recover', { outcome: 'success', userId: user.id, ctx });
    return respond(AuthTokensSchema, tokens);
  });
};

// ===== Task 4 (dự án 3): đăng xuất — khối riêng, giữ ở CUỐI tệp để gộp với Task 2/3 không xung đột =====
export const authLogoutRoutes: FastifyPluginAsync<RouteDeps> = async (server, deps) => {
  const { db, audit } = deps;
  // POST /v1/auth/logout: xác thực bằng chính refresh token (access token có thể đã hết hạn).
  // Thu hồi cả HỌ token của máy này; everywhere:true = mọi máy của tài khoản. Luôn 204 (token lạ/lặp lại cũng vậy: không lộ gì).
  server.post('/logout', async (req, reply) => {
    const body = parseOr400(AuthLogoutRequestSchema, req.body, reply);
    if (!body) return reply;
    const out = await logoutByRefreshToken(await db.get(), sha256(body.refreshToken), body.everywhere === true, new Date());
    const userId = out?.userId;
    if (out?.revokedAll) await server.sessions.revokedAll(out.userId);
    else if (out) server.realtime.closeFamily(out.userId, out.familyId, WsCloseCode.unauthorized, 'session_revoked');
    if (userId) audit.record('auth.logout', { outcome: 'success', userId, ctx: AuditLog.context(req), metadata: body.everywhere ? { reason: 'everywhere' } : undefined });
    return reply.status(204).send();
  });
};
