/** Gateway thật cho native smoke; provider chỉ là fixture được tiêm trong tiến trình test cô lập. */
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const source = process.env;
if ((source.NODE_ENV && source.NODE_ENV !== 'test') ||
    (source.HOST && !['127.0.0.1', 'localhost'].includes(source.HOST)) ||
    (source.PGLITE_DIR && source.PGLITE_DIR !== 'memory://') || source.DATABASE_URL ||
    source.BLOB_DIR || source.TTS_AUDIO_DIR || source.MEDIA_DIR || source.APP_VERSIONS_FILE) {
  throw new Error('RN smoke chỉ chạy test trên loopback, PGlite RAM và kho riêng; không dùng cấu hình dữ liệu ngoài.');
}
const port = Number(source.PORT || 4030);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Cổng RN smoke không hợp lệ.');
const tempRoot = await realpath(tmpdir());
const isolated = await mkdtemp(join(tempRoot, 'cutit-rn-smoke-'));
const blobDir = join(isolated, 'blobs');
const versionPath = join(isolated, 'app-versions.json');
const env = {
  NODE_ENV: 'test', HOST: '127.0.0.1', PORT: String(port), PGLITE_DIR: 'memory://',
  DATABASE_URL: '', AUTH_REQUIRED: 'true', BLOB_DIR: blobDir, BLOB_PROVIDER: 'fs',
  TTS_AUDIO_DIR: join(isolated, 'audio'), MEDIA_DIR: join(isolated, 'media'),
  APP_VERSIONS_FILE: versionPath,
  CORS_ORIGIN: 'http://localhost:3000,http://localhost:5173',
  // All Jest/native smoke synthetic users share this one loopback IP. Keep
  // production auth limits unchanged; the isolated fixture has its own budget.
  AUTH_RATE_LIMIT_PER_MINUTE: '100',
  // Native smoke uses the same synthetic learner across dozens of screens in one minute.
  // Keep the shared business-route budget finite and fixture-only; action-specific limits and production defaults stay unchanged.
  RATE_LIMIT_PER_MINUTE: '240',
  CHAT_ENABLED: 'true', DILIGENCE_ENABLED: 'true', FRIEND_CHALLENGES_ENABLED: 'true',
  PRIVATE_EVENTS_ENABLED: 'true', PRIVATE_EVENT_SHARING_ENABLED: 'true',
  ADMIN_API_ENABLED: 'true', ADMIN_ORIGIN: 'http://localhost:5180',
  ADMIN_MFA_KEY: randomBytes(32).toString('hex'), ADMIN_JWT_SECRET: randomBytes(32).toString('hex'),
  TTS_PROVIDER: 'none', CONTENT_TTS_PROVIDER: 'none', CONTENT_AI_IMPORT_ENABLED: 'false',
  MAIL_PROVIDER: 'none', PUSH_PROVIDER: 'none', TURN_PROVIDER: 'none', LIVE_CALL_ENABLED: 'false',
};

let gateway;
let dbProvider;
try {
  const zero = { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null };
  await writeFile(versionPath, JSON.stringify({ web: zero, play: zero, apk: zero, rn: zero }), { flag: 'wx', mode: 0o600 });

  // config.ts nạp dotenv khi import. Không đọc .env/kho thật, kể cả module
  // đọc process.env trực tiếp; chỉ giữ biến kiểm thử hữu hạn trước import.
  const systemRoot = source.SYSTEMROOT;
  process.chdir(isolated);
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, env, {
    HOME: isolated, USERPROFILE: isolated, TMPDIR: isolated, TEMP: isolated, TMP: isolated,
    BECUTIT_ENV_FILE: join(isolated, 'khong-co.env'),
    ...(systemRoot ? { SYSTEMROOT: systemRoot } : {}),
  });
  const [
    { buildApp }, { loadConfig }, { createDbProvider, schema }, { FsBlobStore },
    { publish }, { seedFromBundled }, { pinQuestions }, { BUNDLED }, { fixtureTutorProvider },
  ] = await Promise.all([
    import('../../gateway/dist/app.js'), import('../../gateway/dist/config.js'),
    import('../../gateway/dist/db/client.js'), import('../../gateway/dist/services/blob/fsBlobStore.js'),
    import('../../gateway/dist/services/content/publish.js'), import('../../gateway/dist/services/content/seed.js'),
    import('../../gateway/dist/services/social/friendChallenges.js'), import('../../../packages/content/dist/index.js'),
    import('../../gateway/test/fixtures/ai.mjs'),
  ]);
  const config = loadConfig(env);
  assert(config.NODE_ENV === 'test' && config.HOST === '127.0.0.1' &&
    config.PGLITE_DIR === 'memory://' && !config.DATABASE_URL);
  dbProvider = createDbProvider(config);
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

  gateway = await buildApp(config, {
    db: dbProvider, blob, logger: false,
    llm: fixtureTutorProvider('test-rn-chat').provider,
    vision: fixtureTutorProvider('test-rn-vision').provider,
    stt: null, sttConsent4: null, tts: null, identity: null,
  });
  await gateway.contentReady;
  // Chỉ trace phương thức/route cố định và mã HTTP để phân biệt lỗi UI,
  // Gateway hay lưu phiên. Không ghi query/body/header/ID/giá trị tài khoản.
  const authOps = new Map([
    ['POST /v1/auth/guest', 'guest'], ['POST /v1/auth/register', 'register'],
    ['POST /v1/auth/login', 'login'], ['POST /v1/auth/refresh', 'refresh'],
    ['POST /v1/auth/recover', 'recover'], ['POST /v1/auth/logout', 'logout'],
    ['GET /v1/me/identities', 'identities'],
  ]);
  const socialOps = new Map([
    ['GET /v1/chat/settings', 'settings'], ['GET /v1/chat/conversations', 'inbox'],
    ['GET /v1/friends', 'friends'], ['GET /v1/private-events', 'events'],
    ['GET /v1/friend-challenges', 'challenges'], ['GET /v1/diligence/xp', 'diligence'],
  ]);
  gateway.server.prependListener('request', (request, response) => {
    const operation = authOps.get(request.method + ' ' + request.url);
    // Only match static route names after dropping any query. Never print URLs, IDs, body, query or tokens.
    const social = socialOps.get(request.method + ' ' + (request.url ?? '').split('?')[0]);
    if (!operation && !social) return;
    if (operation) console.log('SMOKE_AUTH ' + operation + ' received');
    response.once('finish', () => {
      const status = response.statusCode;
      if (!Number.isInteger(status) || status < 100 || status > 599) return;
      if (operation) console.log('SMOKE_AUTH ' + operation + ' result ' + status);
      if (social) console.log('SMOKE_SOCIAL ' + social + ' result ' + status);
    });
  });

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
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    try { await gateway.close(); } finally {
      process.chdir(tempRoot);
      await rm(isolated, { recursive: true, force: true });
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => close().then(() => process.exit(0), () => process.exit(1)));
} catch (error) {
  if (gateway) await gateway.close().catch(() => undefined);
  else await dbProvider?.close().catch(() => undefined);
  process.chdir(tempRoot);
  await rm(isolated, { recursive: true, force: true });
  throw error;
}
