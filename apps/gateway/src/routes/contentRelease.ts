import type { FastifyPluginAsync } from 'fastify';
import { ContentPackParamsSchema } from '@vietlearning/contracts/api';
import type { DbProvider } from '../db/client.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { isReleasedContentPack, latestManifest } from '../services/content/publish.js';

/**
 * Gói nội dung công khai (scope riêng như /v1/app, rate limit theo IP ở app.ts):
 *   GET /v1/content/manifest          manifest bản phát hành mới nhất, ETag "v<version>", 304 khi khớp
 *   GET /v1/content/packs/:hash.json  gói bất biến theo băm sha256 của thân
 */
export const contentReleaseRoutes: FastifyPluginAsync<{ db: DbProvider; blob: BlobStore }> = async (server, { db, blob }) => {
  server.get('/manifest', async (req, reply) => {
    const manifest = await latestManifest(await db.get());
    if (!manifest) return reply.status(404).send({ error: 'no_release' });
    const etag = `"v${manifest.version}"`;
    reply.header('etag', etag).header('cache-control', 'no-cache').header('cross-origin-resource-policy', 'cross-origin');
    if (req.headers['if-none-match'] === etag) return reply.status(304).send();
    return manifest;
  });

  server.get<{ Params: { file: string } }>('/packs/:file', async ({ params }, reply) => {
    const m = /^([a-f0-9]{64})\.json$/.exec(params.file);
    const parsed = m && ContentPackParamsSchema.safeParse({ hash: m[1] });
    if (!parsed || !parsed.success) return reply.status(404).send({ error: 'not_found' });
    if (!await isReleasedContentPack(await db.get(), parsed.data.hash)) {
      return reply.status(404).send({ error: 'not_found' });
    }
    const got = await blob.get(`content/packs/${parsed.data.hash}.json`);
    if (!got) return reply.status(404).send({ error: 'not_found' });
    return reply
      .type('application/json')
      .header('content-length', got.bytes)
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(got.stream);
  });
};
