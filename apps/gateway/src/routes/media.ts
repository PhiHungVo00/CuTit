import { readFile, realpath } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { buffer } from 'node:stream/consumers';
import type { FastifyPluginAsync } from 'fastify';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { FluentNameParamsSchema } from '@vietlearning/contracts/api';
import { parseOr400 } from '../lib/validate.js';
import { readFluent } from '../services/content/images.js';
import { WorkflowError } from '../services/content/workflow.js';

const IMAGE_FILE = /^[a-f0-9]{64}\.(svg|webp)$/;
const PACK_FILE = /^[\w-]{1,40}\.json$/;

/** Tên đã được kiểm theo từng route. Chặn cả liên kết tệp hoặc thư mục trỏ ra ngoài kho. */
async function readMedia(dir: string, name: string): Promise<Buffer | null> {
  try {
    const root = await realpath(dir);
    const file = await realpath(join(root, name));
    const fromRoot = relative(root, file);
    if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) return null;
    return await readFile(file);
  } catch {
    return null;
  }
}

/** Ảnh khóa học công khai cho thẻ <img> và trình tải gói ảnh theo unit. */
export const mediaRoutes: FastifyPluginAsync<{ dir: string; blob: BlobStore }> = async (server, { dir, blob }) => {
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
    const object = await blob.get(`content/media/${params.file}`);
    const image = object?.stream ?? await readMedia(dir, params.file);
    if (!image) return reply.status(404).send({ error: 'not_found' });

    if (extension === 'svg') reply.header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
    if (object) reply.header('content-length', object.bytes);
    return reply
      .type(extension === 'svg' ? 'image/svg+xml' : 'image/webp')
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=31536000, immutable')
      .send(image);
  });

  server.get<{ Params: { file: string } }>('/media/packs/:file', async ({ params }, reply) => {
    if (!PACK_FILE.test(params.file)) return reply.status(404).send({ error: 'not_found' });
    const object = await blob.get(`content/media/packs/${params.file}`);
    const data = object ? await buffer(object.stream) : await readMedia(dir, join('packs', params.file));
    if (!data) return reply.status(404).send({ error: 'not_found' });
    let pack: unknown;
    try {
      pack = JSON.parse(data.toString('utf8'));
    } catch {
      return reply.status(404).send({ error: 'not_found' });
    }
    return reply
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('cache-control', 'public, max-age=300')
      .send(pack);
  });
};
