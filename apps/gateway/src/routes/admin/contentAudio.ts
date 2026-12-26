import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  ContentAudioEntrySchema, ContentAudioIdSchema, ContentAudioListSchema, ContentAudioQuerySchema,
  ContentAudioSynthesizeSchema, ContentAudioUploadSchema, ContentRejectRequestSchema
} from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { multipartParts, MULTIPART_OVERHEAD_BYTES } from '../../lib/multipartBody.js';
import { AuditLog } from '../../services/audit/audit.js';
import { BlobTooLargeError } from '../../services/blob/BlobStore.js';
import { listAudio, reviewAudio, synthesizeAudio, uploadAudio } from '../../services/content/audio.js';
import { CONTENT_LIMITS } from '../../services/content/limits.js';
import type { Guard } from './feedback.js';

const maxBytes = CONTENT_LIMITS.audioBytes;

export const adminContentAudioRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { settings, guard, db, blob, config, clock, audit, contentTts: tts }) => {
  const edit = guard(['editor', 'reviewer']);
  const review = guard('reviewer');
  function staff(req: FastifyRequest) {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  }

  server.get('/audio', { preHandler: edit }, async (req, reply) => {
    const query = parseOr400(ContentAudioQuerySchema, req.query, reply);
    if (!query) return reply;
    return respond(ContentAudioListSchema, { items: await listAudio(await db.get(), query, req.admin!.userId) });
  });

  server.post('/audio', { preHandler: edit }, async (req, reply) => {
    if (!req.isMultipart()) return reply.status(415).send({ error: 'invalid_wav' });
    const fields: Record<string, unknown> = Object.create(null);
    let data: Buffer | undefined;
    let invalid = false;
    // Busboy marks a file truncated at the exact limit, so keep one extra byte to distinguish that case.
    try {
      for await (const part of multipartParts(req, reply, maxBytes + MULTIPART_OVERHEAD_BYTES, {
        limits: { files: 1, fields: 3, parts: 5, fieldSize: 2048, fileSize: maxBytes + 1 }
      })) {
        if (part.type === 'file') {
          const bytes = await part.toBuffer();
          if (bytes.length > maxBytes) throw new BlobTooLargeError(maxBytes);
          if (part.fieldname === 'file') data = bytes;
          else invalid = true;
        } else if (part.valueTruncated || part.fieldnameTruncated || Object.hasOwn(fields, part.fieldname)) {
          invalid = true;
        } else {
          fields[part.fieldname] = part.value;
        }
      }
    } catch (error) {
      if (error instanceof server.multipartErrors.RequestFileTooLargeError) throw new BlobTooLargeError(maxBytes);
      throw error;
    }
    if (invalid || !data) return reply.status(400).send({ error: 'invalid_request' });
    const input = parseOr400(ContentAudioUploadSchema, fields, reply);
    if (!input) return reply;
    const row = await uploadAudio(await db.get(), blob, data, input, config.CONTENT_BLOB_CAP_MB * 1024 ** 2, clock(), staff(req));
    return reply.status(201).send(respond(ContentAudioEntrySchema, row));
  });

  for (const decision of ['approve', 'reject'] as const) {
    server.post(`/audio/:id/${decision}`, { preHandler: review }, async (req, reply) => {
      const params = parseOr400(ContentAudioIdSchema, req.params, reply);
      if (!params) return reply;
      const body = decision === 'reject' ? parseOr400(ContentRejectRequestSchema, req.body, reply) : undefined;
      if (body === null) return reply;
      return respond(ContentAudioEntrySchema, await reviewAudio(await db.get(), params.id, decision, staff(req), body?.reason));
    });
  }

  // Trần theo tài khoản chạy sau guard. Trần IP của cụm chạy ở onRequest.
  server.post('/audio/synthesize', {
    preHandler: [edit, server.rateLimit({ max: 20, timeWindow: '1 minute', keyGenerator: (req) => req.admin!.userId })],
  }, async (req, reply) => {
    const body = parseOr400(ContentAudioSynthesizeSchema, req.body, reply);
    if (!body) return reply;
    if (!tts || !(await settings.enabled('tts'))) return reply.status(503).send({ error: 'tts_disabled' });
    const row = await synthesizeAudio(await db.get(), blob, tts, body, config.CONTENT_BLOB_CAP_MB * 1024 ** 2, clock(), staff(req));
    return reply.status(201).send(respond(ContentAudioEntrySchema, row));
  });
};
