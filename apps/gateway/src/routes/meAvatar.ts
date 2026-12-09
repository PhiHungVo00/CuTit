import { Readable } from 'node:stream';
import type { FastifyPluginAsync } from 'fastify';
import { and, eq, or } from 'drizzle-orm';
import { z } from 'zod';
import { schema } from '../db/client.js';
import type { RouteDeps } from '../app.js';
import { parseOr400 } from '../lib/validate.js';
import { GatewayError, requireUserId } from '../pipeline/RequestPipeline.js';

/** Ảnh đại diện đã nén phía client (WebP/JPEG ~256 px): trần 40 KB sau giải mã; thân JSON base64 ≤ ~54 KB */
export const AVATAR_MAX_BYTES = 40 * 1024;
const UUID = z.string().uuid();
const PutBody = z.object({ image: z.string().min(16).max(Math.ceil((AVATAR_MAX_BYTES * 4) / 3) + 8) }).strict();
const IdParams = z.object({ id: UUID });

/** Khóa do server sinh từ userId (uuid): không chứa dữ liệu của người dùng */
export const avatarKey = (userId: string, ext: 'webp' | 'jpg') => `avatar/${userId}.${ext}`;
export async function deleteAvatar(blob: { delete(key: string): Promise<void> }, userId: string): Promise<void> {
  await Promise.all([blob.delete(avatarKey(userId, 'webp')), blob.delete(avatarKey(userId, 'jpg'))]);
}

/** Nhận dạng theo NỘI DUNG (không tin tên/Content-Type do client gửi): chỉ JPEG và WebP */
function sniff(b: Buffer): { ext: 'webp' | 'jpg'; type: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  return null;
}

/**
 * Ảnh đại diện (một ảnh/người). PUT/DELETE chỉ tác động tới CHÍNH mình (userId từ token). GET chỉ trả cho chính chủ hoặc
 * người đã là bạn (quan hệ bạn bè hai chiều); người lạ và người chưa có ảnh cùng nhận 404 (không dò được ai có ảnh).
 */
export const meAvatarRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, blob }) => {
  const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } };

  server.put('/me/avatar', limit, async (req, reply) => {
    const userId = requireUserId(req);
    const body = parseOr400(PutBody, req.body, reply);
    if (!body) return reply;
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body.image)) throw new GatewayError(400, 'avatar_invalid', 'Ảnh đại diện không hợp lệ');
    const buf = Buffer.from(body.image, 'base64');
    if (buf.length > AVATAR_MAX_BYTES) throw new GatewayError(413, 'file_too_large', 'Ảnh đại diện quá lớn (tối đa 40 KB)');
    const kind = sniff(buf);
    if (!kind) throw new GatewayError(400, 'avatar_invalid', 'Chỉ nhận ảnh JPEG hoặc WebP');
    await deleteAvatar(blob, userId); // đổi định dạng thì không để bản cũ lại
    await blob.put(avatarKey(userId, kind.ext), Readable.from([buf]), { contentType: kind.type, maxBytes: AVATAR_MAX_BYTES });
    return reply.status(204).send();
  });

  server.delete('/me/avatar', limit, async (req, reply) => {
    await deleteAvatar(blob, requireUserId(req));
    return reply.status(204).send();
  });

  server.get('/users/:id/avatar', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const me = requireUserId(req);
    const p = parseOr400(IdParams, req.params, reply);
    if (!p) return reply;
    const notFound = () => reply.status(404).send({ error: 'not_found' });
    if (p.id !== me) {
      const [f] = await (await db.get())
        .select({ id: schema.friendships.id })
        .from(schema.friendships)
        .where(or(and(eq(schema.friendships.userA, me), eq(schema.friendships.userB, p.id)), and(eq(schema.friendships.userA, p.id), eq(schema.friendships.userB, me))))
        .limit(1);
      if (!f) return notFound();
    }
    for (const [ext, type] of [['webp', 'image/webp'], ['jpg', 'image/jpeg']] as const) {
      const got = await blob.get(avatarKey(p.id, ext));
      if (!got) continue;
      return reply
        .header('content-type', type)
        .header('content-length', String(got.bytes))
        .header('x-content-type-options', 'nosniff')
        .header('content-security-policy', "default-src 'none'; sandbox")
        .header('cache-control', 'private, max-age=300')
        .send(got.stream);
    }
    return notFound();
  });
};
