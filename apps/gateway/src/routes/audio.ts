import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { DbProvider } from '../db/client.js';
import { parseOr400 } from '../lib/validate.js';
import type { BlobStore } from '../services/blob/BlobStore.js';
import { releasedAudioPack } from '../services/content/audioPacks.js';
import { publicAudioAllowed } from '../services/content/publicAssets.js';
import type { FileAudioStore } from '../services/tts/audioStore.js';
import { KEY_RE, PACK_FILE_RE } from '../services/tts/audioStore.js';

const PackVersionQuerySchema = z.object({
  v: z.string().regex(/^[1-9]\d*$/).transform(Number).pipe(z.number().int().min(1).max(2_147_483_647)).optional(),
});

/**
 * (helmet mặc định CORP same-origin sẽ chặn <audio> từ app khác origin => đặt cross-origin.)
 * Âm thanh dựng sẵn — CÔNG KHAI, không cần token (thẻ <audio> không gửi được header Authorization; nội dung là
 * câu của khóa học, tên tệp là sha256 nên không đoán/liệt kê được). Chỉ nhận đúng mẫu tên, không có đường dẫn.
 *   GET /audio/<sha256>.wav              — bất biến (khóa đổi khi văn bản/giọng/prompt đổi) => cache 1 năm
 *   GET /audio/packs/<gói>-<miền>.json   — manifest gói theo bản đã chốt (chưa có bản phát hành => gói mang sẵn)
 */
export const audioRoutes: FastifyPluginAsync<{ store: FileAudioStore; blob: BlobStore; db: DbProvider }> = async (server, { store, blob, db }) => {
  server.get<{ Params: { file: string } }>('/audio/:file', async (request, reply) => {
    const m = /^([a-f0-9]{64})\.wav$/.exec(request.params.file);
    if (!m || !KEY_RE.test(m[1])) return reply.status(404).send({ error: 'not_found' });
    const access = await publicAudioAllowed(await db.get(), store, m[1]);
    if (!access) return reply.status(404).send({ error: 'not_found' });
    const object = access === 'any' ? await blob.get(`content/audio/${m[1]}.wav`) : null;
    const wav = object?.stream ?? await store.read(m[1]);
    if (!wav) return reply.status(404).send({ error: 'not_found' });
    if (object) reply.header('content-length', object.bytes);
    return reply
      .header('cross-origin-resource-policy', 'cross-origin')
      .header('content-type', 'audio/wav').header('cache-control', 'public, max-age=31536000, immutable').send(wav);
  });

  server.get<{ Params: { file: string } }>('/audio/packs/:file', async (request, reply) => {
    if (!PACK_FILE_RE.test(request.params.file)) return reply.status(404).send({ error: 'not_found' });
    const query = parseOr400(PackVersionQuerySchema, request.query, reply);
    if (!query) return reply;
    const name = request.params.file.slice(0, -'.json'.length);
    const released = await releasedAudioPack(await db.get(), name, query.v);
    if (released === null) return reply.status(404).send({ error: 'not_found' });
    const pack = released ?? await store.readJson<unknown>(`packs/${request.params.file}`);
    if (!pack) return reply.status(404).send({ error: 'not_found' });
    return reply.header('cross-origin-resource-policy', 'cross-origin').header('cache-control', 'public, max-age=300').send(pack);
  });
};
