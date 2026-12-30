import { Readable } from 'node:stream';
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { and, eq, isNull, or } from 'drizzle-orm';
import { AVATAR_MAX_BYTES, AVATAR_NO_CONTENT, AvatarBase64Schema, AvatarParamsSchema, AvatarPutBodySchema, DiligenceAvatarParamsSchema, DILIGENCE_AVATAR_PATH, FRIEND_AVATAR_PATH, ME_AVATAR_PATH, REQUEST_AVATAR_PATH, SUGGESTION_AVATAR_PATH, USER_AVATAR_PATH } from '@vietlearning/contracts/api/avatar';
import { FriendSuggestionParamsSchema } from '@vietlearning/contracts/api/friend-suggestions';
import { schema } from '../db/client.js';
import type { RouteDeps } from '../app.js';
import { parseOr400 } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';
import { resolveProfileNotices } from '../services/account/profileNotices.js';
import { avatarFormats, avatarKey, deleteAvatar } from '../services/blob/avatar.js';
import { isBlockedEitherWay } from '../services/social/blocks.js';
import { diligenceAvatarOwner } from '../services/social/diligence.js';
import { chatEligibility } from '../services/social/eligibility.js';
import { requestSender } from '../services/social/requests.js';
import { suggestionOwner } from '../services/social/suggestions.js';

/** Nhận dạng theo NỘI DUNG (không tin tên/Content-Type do client gửi): chỉ JPEG và WebP */
function sniff(b: Buffer): keyof typeof avatarFormats | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/**
 * Ảnh đại diện (một ảnh/người). PUT/DELETE chỉ tác động tới CHÍNH mình (userId từ token). GET chỉ trả cho chính chủ hoặc
 * người đã là bạn, người đang được mời (ảnh của người mời), và người đang thấy chủ ảnh trong Gợi ý; người lạ và người chưa có ảnh cùng nhận 404 (không dò được ai có ảnh).
 */
export const meAvatarRoutes: FastifyPluginAsync<RouteDeps> = async (server, { config, settings, db, blob, clock }) => {
  const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  // Dùng cùng khóa với đồng ý chia sẻ và xóa tài khoản, kể cả lần lưu đầu chưa có công thức.
  const changeAvatar = async (userId: string, write: () => Promise<void>, chibi?: string) => {
    await (await db.get()).transaction(async tx => {
      const [user] = await tx.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.id, userId)).for('update');
      if (!user) throw new GatewayError(401, 'account_deleted', 'Tài khoản đã bị xóa');
      const recipes = schema.profileChibis;
      if (chibi) {
        await tx.insert(recipes).values({ userId, design: chibi })
          .onConflictDoUpdate({ target: recipes.userId, set: { design: chibi } });
      } else await tx.delete(recipes).where(eq(recipes.userId, userId));
      await write();
      await resolveProfileNotices(tx, userId, 'avatar', clock());
    });
  };

  server.put(ME_AVATAR_PATH, limit, async (req, reply) => {
    const userId = requireUserId(req);
    const body = parseOr400(AvatarPutBodySchema, req.body, reply);
    if (!body) return reply;
    if (!AvatarBase64Schema.safeParse(body.image).success) throw new GatewayError(400, 'avatar_invalid', 'Ảnh đại diện không hợp lệ');
    const buf = Buffer.from(body.image, 'base64');
    if (buf.length > AVATAR_MAX_BYTES) throw new GatewayError(413, 'file_too_large', 'Ảnh đại diện quá lớn (tối đa 40 KB)');
    const ext = sniff(buf);
    if (!ext) throw new GatewayError(400, 'avatar_invalid', 'Chỉ nhận ảnh JPEG hoặc WebP');
    await changeAvatar(userId, async () => {
      await deleteAvatar(blob, userId);
      await blob.put(avatarKey(userId, ext), Readable.from([buf]), { contentType: avatarFormats[ext], maxBytes: AVATAR_MAX_BYTES });
    }, body.chibi);
    return reply.status(AVATAR_NO_CONTENT).send();
  });

  server.delete(ME_AVATAR_PATH, limit, async (req, reply) => {
    const userId = requireUserId(req);
    await changeAvatar(userId, () => deleteAvatar(blob, userId));
    return reply.status(AVATAR_NO_CONTENT).send();
  });

  // Tạm ẩn ảnh như danh sách Bạn bè, không xóa quan hệ hoặc ảnh dùng khi khôi phục.
  const { users, friendships } = schema;
  const visiblePeer = and(isNull(users.deleteAt), isNull(users.deletedAt));
  const readLimit = { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } };
  const notFound = (reply: FastifyReply) => reply.status(404).send({ error: 'not_found' });
  const serve = async (reply: FastifyReply, owner: string) => {
    for (const ext of ['webp', 'jpg'] as const) {
      const got = await blob.get(avatarKey(owner, ext));
      if (!got) continue;
      return reply
        .header('content-type', avatarFormats[ext])
        .header('content-length', String(got.bytes))
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'; sandbox")
        .send(got.stream);
    }
    return notFound(reply);
  };
  server.get(ME_AVATAR_PATH, readLimit, (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    return serve(reply, requireUserId(req));
  });

  // id quan hệ, KHÔNG trả userId của bạn bè hay tải theo URL mà khách đưa.
  server.get(FRIEND_AVATAR_PATH, readLimit, async (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    const me = requireUserId(req);
    const p = parseOr400(AvatarParamsSchema, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    const f = friendships;
    const [peer] = await d.select({ id: users.id }).from(f)
      .innerJoin(users, or(and(eq(f.userA, me), eq(users.id, f.userB)), and(eq(f.userB, me), eq(users.id, f.userA))))
      .where(and(eq(f.id, p.id), visiblePeer));
    if (!peer || await isBlockedEitherWay(d, me, peer.id)) return notFound(reply);
    return serve(reply, peer.id);
  });

  // Hai ảnh cạnh lời mời và gợi ý: quyền xem đi theo đúng danh sách đang hiện, hết hiện thì hết xem.
  server.get(REQUEST_AVATAR_PATH, readLimit, async (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    const me = requireUserId(req);
    const p = parseOr400(AvatarParamsSchema, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    if (await settings.paused('chat') || !(await chatEligibility(d, me, clock())).ok) return notFound(reply);
    const owner = await requestSender(d, me, p.id);
    return owner ? serve(reply, owner) : notFound(reply);
  });

  server.get(SUGGESTION_AVATAR_PATH, readLimit, async (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    const me = requireUserId(req);
    const p = parseOr400(FriendSuggestionParamsSchema, req.params, reply);
    if (!p) return reply;
    const d = await db.get();
    if (await settings.paused('chat') || !(await settings.enabled('friendSuggestions')) || !(await chatEligibility(d, me, clock())).ok) return notFound(reply);
    const owner = await suggestionOwner(d, me, p.id, config.AUTH_OTP_PEPPER ?? '', clock());
    return owner ? serve(reply, owner) : notFound(reply);
  });

  server.get(DILIGENCE_AVATAR_PATH, readLimit, async (req, reply) => {
    reply.header('cache-control', 'private, no-store');
    const me = requireUserId(req);
    const p = parseOr400(DiligenceAvatarParamsSchema, req.params, reply);
    if (!p) return reply;
    if (!(await settings.enabled('diligence'))) return notFound(reply);
    const owner = await diligenceAvatarOwner(await db.get(), me, p.id, p.side, clock);
    return owner ? serve(reply, owner) : notFound(reply);
  });

  server.get(USER_AVATAR_PATH, readLimit, async (req, reply) => {
    const me = requireUserId(req);
    const p = parseOr400(AvatarParamsSchema, req.params, reply);
    if (!p) return reply;
    reply.header('cache-control', 'private, no-store');
    if (p.id !== me) {
      const [f] = await (await db.get())
        .select({ id: friendships.id })
        .from(friendships)
        .innerJoin(users, eq(users.id, p.id))
        .where(and(visiblePeer, or(
          and(eq(friendships.userA, me), eq(friendships.userB, p.id)),
          and(eq(friendships.userA, p.id), eq(friendships.userB, me))
        )))
        .limit(1);
      if (!f) return notFound(reply);
    }
    return serve(reply, p.id);
  });
};
