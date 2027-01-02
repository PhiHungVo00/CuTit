import { hasRole } from '../../services/admin/roles.js';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import {
  ContentAudioDeleteResultSchema, ContentAudioEntrySchema, ContentAudioIdSchema, ContentAudioListSchema,
  ContentAudioQuerySchema, ContentAudioSynthesizeSchema, ContentAudioUploadSchema, ContentRejectRequestSchema
} from '@vietlearning/contracts/api';
import type { RouteDeps } from '../../app.js';
import { parseOr400, respond } from '../../lib/validate.js';
import { multipartParts, MULTIPART_OVERHEAD_BYTES } from '../../lib/multipartBody.js';
import { AuditLog } from '../../services/audit/audit.js';
import { BlobTooLargeError } from '../../services/blob/BlobStore.js';
import { deleteAudio, listAudio, reviewAudio, synthesizeAudio, uploadAudio } from '../../services/content/audio.js';
import { CONTENT_LIMITS } from '../../services/content/limits.js';
import { readMediaFile } from '../../services/content/mediaFiles.js';
import { WorkflowError } from '../../services/content/workflow.js';
import type { Guard } from './feedback.js';

const maxBytes = CONTENT_LIMITS.audioBytes;

export const adminContentAudioRoutes: FastifyPluginAsync<RouteDeps & { guard: Guard }> = async (server, { settings, guard, db, blob, config, clock, audit, contentTts: tts }) => {
  const edit = guard(['editor', 'reviewer']);
  const review = guard('reviewer');
  function staff(req: FastifyRequest) {
    const ctx = AuditLog.context(req);
    return { actorUserId: req.admin!.userId, actorKind: 'user' as const, ipHash: ctx.ip ? audit.hashIp(ctx.ip) : null, userAgent: ctx.userAgent ?? null };
  }

  const isOwner = (req: FastifyRequest) => hasRole(req.admin!.roles, 'owner');
  // Chủ app được duyệt cả bản của mình; service tính `canReview` theo luật hai người.
  const forViewer = <T extends { status: string; canReview: boolean }>(req: FastifyRequest, entry: T): T =>
    isOwner(req) ? { ...entry, canReview: entry.status === 'in_review' } : entry;

  server.get('/audio', { preHandler: edit }, async (req, reply) => {
    const query = parseOr400(ContentAudioQuerySchema, req.query, reply);
    if (!query) return reply;
    const mayReview = hasRole(req.admin!.roles, 'reviewer');
    return respond(ContentAudioListSchema, { items: (await listAudio(await db.get(), query, req.admin!.userId, mayReview)).map((e) => forViewer(req, e)) });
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
    return reply.status(201).send(respond(ContentAudioEntrySchema, forViewer(req, row)));
  });

  // Xem trước WAV (kể cả bản chờ duyệt) qua phiên quản trị, không cache.
  server.get('/audio/:file', { preHandler: edit }, async (req, reply) => {
    const file = (req.params as { file?: string }).file ?? '';
    const key = /^([a-f0-9]{64})\.wav$/.exec(file)?.[1];
    if (!key) return reply.status(404).send({ error: 'not_found' });
    const object = await blob.get(`content/audio/${key}.wav`);
    const wav = object?.stream ?? await readMediaFile(config.TTS_AUDIO_DIR, `${key}.wav`);
    if (!wav) return reply.status(404).send({ error: 'not_found' });
    if (object) reply.header('content-length', object.bytes);
    return reply
      .header('content-type', 'audio/wav')
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'no-store')
      .send(wav);
  });

  for (const decision of ['approve', 'reject'] as const) {
    server.post(`/audio/:id/${decision}`, { preHandler: review }, async (req, reply) => {
      const params = parseOr400(ContentAudioIdSchema, req.params, reply);
      if (!params) return reply;
      const body = decision === 'reject' ? parseOr400(ContentRejectRequestSchema, req.body, reply) : undefined;
      if (body === null) return reply;
      return respond(ContentAudioEntrySchema, await reviewAudio(await db.get(), params.id, decision, staff(req), body?.reason, isOwner(req)));
    });
  }

  server.delete('/audio/:id', { preHandler: review }, async (req, reply) => {
    const params = parseOr400(ContentAudioIdSchema, req.params, reply);
    if (!params) return reply;
    try {
      return respond(ContentAudioDeleteResultSchema, await deleteAudio(await db.get(), blob, params.id, staff(req)));
    } catch (err) {
      if (err instanceof WorkflowError) return reply.status(err.statusCode).send({ error: err.code, ...err.extra });
      throw err;
    }
  });

  // Trần theo tài khoản chạy sau guard. Trần IP của cụm chạy ở onRequest.
  server.post('/audio/synthesize', {
    preHandler: [edit, server.rateLimit({ max: 20, timeWindow: '1 minute', keyGenerator: (req) => req.admin!.userId })],
  }, async (req, reply) => {
    const body = parseOr400(ContentAudioSynthesizeSchema, req.body, reply);
    if (!body) return reply;
    if (!tts || !(await settings.enabled('tts'))) return reply.status(503).send({ error: 'tts_disabled' });
    const row = await synthesizeAudio(await db.get(), blob, tts, body, config.CONTENT_BLOB_CAP_MB * 1024 ** 2, clock(), staff(req));
    return reply.status(201).send(respond(ContentAudioEntrySchema, forViewer(req, row)));
  });
};
