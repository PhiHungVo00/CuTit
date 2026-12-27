import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildApp } from '../../gateway/dist/app.js';
import { loadConfig } from '../../gateway/dist/config.js';
import { createDbProvider, schema } from '../../gateway/dist/db/client.js';
import { FsBlobStore } from '../../gateway/dist/services/blob/fsBlobStore.js';
import { publish } from '../../gateway/dist/services/content/publish.js';
import { seedFromBundled } from '../../gateway/dist/services/content/seed.js';
import { pinQuestions } from '../../gateway/dist/services/social/friendChallenges.js';
import { BUNDLED } from '../../../packages/content/dist/index.js';

const blobDir = await mkdtemp(join(tmpdir(), 'cutit-rn-smoke-blobs-'));
delete process.env.DATABASE_URL;
Object.assign(process.env, {
  NODE_ENV: 'development', HOST: '127.0.0.1', PORT: '4030',
  PGLITE_DIR: 'memory://', BECUTIT_ENV_FILE: join(blobDir, 'no-env-file'),
  AUTH_REQUIRED: 'true', GEMINI_API_KEY: '', BLOB_DIR: blobDir, BLOB_PROVIDER: 'fs',
  CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true', FRIEND_CHALLENGES_ENABLED: 'true',
  PRIVATE_EVENTS_ENABLED: 'true', PRIVATE_EVENT_SHARING_ENABLED: 'true',
  ADMIN_API_ENABLED: 'true', ADMIN_ORIGIN: 'http://localhost:5180',
  ADMIN_MFA_KEY: randomBytes(32).toString('hex'),
  ADMIN_JWT_SECRET: randomBytes(32).toString('hex'),
  PUSH_PROVIDER: 'none', TURN_PROVIDER: 'none',
});
const config = loadConfig();
assert(config.PGLITE_DIR === 'memory://' && !config.DATABASE_URL);
const dbProvider = createDbProvider(config);
const db = await dbProvider.get();
const blob = new FsBlobStore(blobDir);

// Bản phát hành thử dùng các bài thật. Đưa hai bài cần chụp lên đầu chương
// tương ứng để vào bằng UI mà không phải hoàn thành các bài đứng trước.
const bundle = structuredClone(BUNDLED);
bundle.course.units.find(unit => unit.id === 'u0a').title = 'Nguyên âm · Bản phát hành thử';
for (const [unitId, lessonId] of [['u0b', 'u0bl6'], ['u0d', 'u0dl14']]) {
  const { lessons } = bundle.course.units.find(unit => unit.id === unitId);
  const index = lessons.findIndex(lesson => lesson.id === lessonId);
  assert(index >= 0, 'Thiếu bài thử ' + lessonId);
  lessons.unshift(...lessons.splice(index, 1));
}
await seedFromBundled(db, { bundle });
const release = await publish(db, blob, { actorUserId: null, now: new Date() });
assert(release.ok, 'Không phát hành được nội dung thử');

const gateway = await buildApp(config, { db: dbProvider, blob, logger: false, llm: null, stt: null, vision: null });
await gateway.contentReady;
// Route chỉ tồn tại trong Gateway smoke localhost với DB trong bộ nhớ.
gateway.post('/smoke/group-event/:groupId', async (request, reply) => {
  const { groupId } = request.params;
  if (!/^[0-9a-f-]{36}$/i.test(groupId)) return reply.code(400).send();
  const now = Date.now();
  const [event] = await db.insert(schema.privateEvents).values({
    groupId, title: 'Chung sức ôn từ', state: 'published',
    ...await pinQuestions(db),
    publishedAt: new Date(now), publishedSeq: 0,
    startsAt: new Date(now + 60_000), endsAt: new Date(now + 3_600_000),
    expiresAt: new Date(now + 7_200_000),
  }).returning({ id: schema.privateEvents.id });
  return event;
});
await gateway.listen({ host: config.HOST, port: config.PORT });
