import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import {
  StationClaimResponseSchema, StationIdParamsSchema, StationResultFieldsSchema, StationResultResponseSchema,
} from '@vietlearning/contracts/api/content-station';
import type { RouteDeps } from '../app.js';
import { parseOr400, respond } from '../lib/validate.js';
import { BlobError, BlobTooLargeError } from '../services/blob/BlobStore.js';
import { CONTENT_LIMITS } from '../services/content/limits.js';
import {
  authenticateStation, claimStationJob, submitStationResult, StationError, type StationPrincipal,
} from '../services/content/stations.js';

const maxBytes = CONTENT_LIMITS.audioBytes;

/**
 * API của trạm dựng âm thanh (`/v1/station`), xác thực bằng mã trạm (`Authorization: Bearer bct_st_…`)
 * — không dùng token người dùng và không qua `requireAdmin`. Mã trạm sai/đã thu hồi trả 401;
 * giới hạn 120 lượt/phút theo từng trạm nằm trong service (`assertStationRate`).
 * Mã trạm không bao giờ được ghi vào nhật ký: chỉ xử lý trong bộ nhớ rồi bỏ.
 */
export const stationTtsRoutes: FastifyPluginAsync<RouteDeps> = async (server, { db, blob, config, clock }) => {
  server.addHook('onSend', async (_req, reply, payload) => {
    reply.header('cache-control', 'no-store');
    return payload;
  });

  async function station(req: FastifyRequest, reply: FastifyReply): Promise<StationPrincipal | null> {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : null;
    const found = token ? await authenticateStation(await db.get(), token) : null;
    if (!found) {
      reply.status(401).send({ error: 'unauthorized' });
      return null;
    }
    return found;
  }

  const fail = (reply: FastifyReply, err: unknown) => {
    if (err instanceof StationError || err instanceof BlobError) {
      return reply.status(err.statusCode).send({ error: err.code });
    }
    throw err;
  };

  server.post('/jobs/claim', async (req, reply) => {
    const found = await station(req, reply);
    if (!found) return reply;
    try {
      return respond(StationClaimResponseSchema, await claimStationJob(await db.get(), found, clock()));
    } catch (err) {
      return fail(reply, err);
    }
  });

  server.post('/jobs/:id/result', async (req, reply) => {
    const found = await station(req, reply);
    if (!found) return reply;
    const params = parseOr400(StationIdParamsSchema, req.params, reply);
    if (!params) return reply;
    if (!req.isMultipart()) return reply.status(415).send({ error: 'invalid_wav' });
    const fields: Record<string, unknown> = Object.create(null);
    let data: Buffer | undefined;
    let invalid = false;
    try {
      // Busboy marks a file truncated at the exact limit, so keep one extra byte to distinguish that case.
      for await (const part of req.parts({ limits: { files: 1, fields: 2, parts: 4, fieldSize: 2048, fileSize: maxBytes + 1 } })) {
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
    const input = parseOr400(StationResultFieldsSchema, fields, reply);
    if (!input) return reply;
    try {
      const result = await submitStationResult(
        await db.get(), blob, found, params.id, data, input, config.CONTENT_BLOB_CAP_MB * 1024 ** 2, clock(),
      );
      return reply.status(201).send(respond(StationResultResponseSchema, result));
    } catch (err) {
      return fail(reply, err);
    }
  });
};
