import { join } from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { FluentNameParamsSchema } from '@vietlearning/contracts/api';
import type { DbProvider } from '../db/client.js';
import { parseOr400 } from '../lib/validate.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { IMAGE_FILE_RE as IMAGE_FILE, readFluent, readMediaFile } from '../services/content/images.js';
import { publicMediaAllowed } from '../services/content/publicAssets.js';
import { releasedMediaPack } from '../services/content/publish.js';
import { WorkflowError } from '../services/content/workflow.js';

const PACK_FILE = /^[\w-]{1,40}\.json$/;
const PackVersionQuerySchema = z.object({
  v: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().min(1).max(2_147_483_647)).optional(),
});

/** Ảnh khóa học công khai cho thẻ <img> và trình tải gói ảnh theo unit. */
export const mediaRoutes: FastifyPluginAsync<{ dir: string; blob: BlobStore; db: DbProvider }> = async (server, { dir, blob, db }) => {
  server.get('/media/fluent/:fluentName', async (req, reply) => {
    const params = parseOr400(FluentNameParamsSchema, req.params, reply);
    if (!params) return reply;
    try {
      const svg = await readFluent(params.fluentName);
      return reply.type('image/svg+xml')
        .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'")
        .header('cross-origin-resource-policy', 'cross-origin')
        .header('cache-control', 'public, max-age=3600')
        .send(svg);
    } catch (err) {
      if (err instanceof WorkflowError && err.statusCode === 404) return reply.status(404).send({ error: 'not_found' });
      throw err;
    }
  });

  server.get<{ Params: { file: string } }>('/media/:file', async ({ params }, reply) => {
    const extension = IMAGE_FILE.exec(params.file)?.[1];
    if (!extension) return reply.status(404).send({ error: 'not_found' });
    if (!(await publicMediaAllowed(await db.get(), dir, params.file))) return reply.status(404).send({ error: 'not_found' });
    const object = await blob.get(`content/media/${params.file}`);
    const image = object?.stream ?? await readMediaFile(dir, params.file);
    if (!image) return reply.status(404).send({ error: 'not_found' });

    if (extension === 'svg') reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
    if (object) reply.header('content-length', object.bytes);
    return reply
      .type(extension === 'svg' ? 'image/svg+xml' : 'image/webp')
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(image);
  });

  server.get<{ Params: { file: string } }>('/media/packs/:file', async (request, reply) => {
    const { params } = request;
    if (!PACK_FILE.test(params.file)) return reply.status(404).send({ error: 'not_found' });
    const query = parseOr400(PackVersionQuerySchema, request.query, reply);
    if (!query) return reply;
    const unitId = params.file.slice(0, -'.json'.length);
    const released = await releasedMediaPack(await db.get(), unitId, query.v);
    if (released === null) return reply.status(404).send({ error: 'not_found' });
    let pack: unknown = released;
    if (pack === undefined) {
      const data = await readMediaFile(dir, join('packs', params.file));
      if (!data) return reply.status(404).send({ error: 'not_found' });
      try {
        pack = JSON.parse(data.toString('utf8'));
      } catch {
        return reply.status(404).send({ error: 'not_found' });
      }
    }
    return reply
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=300')
      .send(pack);
  });
};
