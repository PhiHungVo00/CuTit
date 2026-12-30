/** Gateway thật cho Playwright, chỉ tiêm dữ liệu provider trong tiến trình test cô lập. */
import { copyFile, lstat, mkdir, mkdtemp, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

const source = process.env;
if (source.NODE_ENV !== 'test' || !['localhost', '127.0.0.1'].includes(source.HOST ?? '') ||
    source.PGLITE_DIR !== 'memory://' || source.DATABASE_URL) {
  throw new Error('E2E Gateway chỉ chạy NODE_ENV=test trên loopback, PGlite RAM; không dùng DATABASE_URL.');
}
if (source.BLOB_DIR || (source.MEDIA_DIR && !source.TTS_AUDIO_DIR)) {
  throw new Error('E2E Gateway dùng kho blob riêng; MEDIA_DIR chỉ dành cho fixture âm thanh/tranh đã dựng.');
}
const port = Number(source.PORT || 4000);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Cổng E2E không hợp lệ.');

// Các workflow Chăm chỉ/Chuỗi cùng bạn/Thách đấu khai báo cờ thử trước khi mở
// runner. Chỉ cho qua đúng giá trị đã biết; vắng thì dùng mặc định config.
function testFlag(key) {
  const value = source[key];
  if (value !== undefined && value !== 'true' && value !== 'false') {
    throw new Error(`Cờ E2E ${key} phải là true hoặc false.`);
  }
  return value;
}
function testPositiveInt(key) {
  const value = source[key];
  if (value !== undefined && (!/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)))) {
    throw new Error(`Giới hạn E2E ${key} phải là số nguyên dương an toàn.`);
  }
  return value;
}
function testKey32(key) {
  const value = source[key];
  if (value !== undefined && !/^[0-9a-fA-F]{64}$/.test(value) && !/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    throw new Error(`Khóa E2E ${key} phải là 32 byte dạng hex (64 ký tự) hoặc base64 (44 ký tự).`);
  }
  return value;
}
function testAdminSecret(key) {
  const value = source[key];
  if (value !== undefined && (value.length < 32 || /\s/.test(value))) {
    throw new Error(`Bí mật E2E ${key} phải dài tối thiểu 32 ký tự và không chứa khoảng trắng.`);
  }
  return value;
}
function testAdminOrigin(key) {
  const value = source[key];
  if (value === undefined) return undefined;
  let url;
  try { url = new URL(value); } catch {
    throw new Error(`Nguồn E2E ${key} phải là origin http loopback hợp lệ.`);
  }
  if (url.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(url.hostname) ||
      url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
    throw new Error(`Nguồn E2E ${key} phải là origin http loopback hợp lệ.`);
  }
  return url.origin;
}

// Chỉ giữ cấu hình kiểm thử hữu hạn, không kế thừa khóa AI/DB/mail/cloud, kể cả
// khi module phụ đọc process.env trực tiếp thay vì loadConfig(env).
// XP is graded only against actually reviewed/published content, never a fake grade.
// Explicitly opt into publication only in the isolated RAM test Gateway.
const seedVerifiedXp = testFlag('E2E_VERIFIED_XP_SEED_CONTENT') === 'true';
if (seedVerifiedXp && (source.CHAT_ENABLED !== 'true' || source.DILIGENCE_ENABLED !== 'true')) {
  throw new Error('Nạp bản phát hành XP E2E chỉ hợp lệ khi cả hai cờ được bật.');
}
const privateEventsEnabled = testFlag('PRIVATE_EVENTS_ENABLED');
const privateEventSharingEnabled = testFlag('PRIVATE_EVENT_SHARING_ENABLED');
const adminApiEnabled = testFlag('ADMIN_API_ENABLED');
const allowAdminConfig = adminApiEnabled !== 'false' && (adminApiEnabled === 'true' || privateEventsEnabled === 'true');
const env = {
  NODE_ENV: 'test', HOST: source.HOST, PORT: String(port), PGLITE_DIR: 'memory://',
  CORS_ORIGIN: source.CORS_ORIGIN, AUTH_REQUIRED: 'true',
  BLOB_PROVIDER: 'fs', TTS_PROVIDER: 'none', CONTENT_TTS_PROVIDER: 'none', CONTENT_AI_IMPORT_ENABLED: 'false',
  MAIL_PROVIDER: 'none', PUSH_PROVIDER: 'log', TURN_PROVIDER: 'none', LIVE_CALL_ENABLED: 'false',
  CHAT_ENABLED: testFlag('CHAT_ENABLED'), DILIGENCE_ENABLED: testFlag('DILIGENCE_ENABLED'),
  PRIVATE_EVENTS_ENABLED: privateEventsEnabled,
  PRIVATE_EVENT_SHARING_ENABLED: privateEventSharingEnabled,
  ADMIN_API_ENABLED: adminApiEnabled,
  ...(allowAdminConfig ? {
    ADMIN_ORIGIN: testAdminOrigin('ADMIN_ORIGIN'),
    ADMIN_MFA_KEY: testKey32('ADMIN_MFA_KEY'),
    ADMIN_JWT_SECRET: testAdminSecret('ADMIN_JWT_SECRET'),
    ADMIN_API_RATE_LIMIT_PER_MINUTE: testPositiveInt('ADMIN_API_RATE_LIMIT_PER_MINUTE')
  } : {}),
  FRIEND_CHALLENGES_ENABLED: testFlag('FRIEND_CHALLENGES_ENABLED'),
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: testPositiveInt('FRIEND_INVITE_RATE_LIMIT_PER_MINUTE'),
  APP_VERSIONS_TTL_MS: source.APP_VERSIONS_TTL_MS,
  APP_VERSION_RATE_LIMIT_PER_MINUTE: source.APP_VERSION_RATE_LIMIT_PER_MINUTE,
  AUTH_RATE_LIMIT_PER_MINUTE: source.AUTH_RATE_LIMIT_PER_MINUTE,
  RATE_LIMIT_PER_MINUTE: source.RATE_LIMIT_PER_MINUTE,
  WS_RATE_LIMIT_PER_MINUTE: source.WS_RATE_LIMIT_PER_MINUTE
};
const tempAlias = resolve(tmpdir());
const tempRoot = await realpath(tempAlias);
const isolated = await mkdtemp(join(tempRoot, 'cutit-gateway-e2e-'));

function relativeTemp(value) {
  if (!isAbsolute(value)) throw new Error('Đường dẫn fixture E2E phải tuyệt đối trong thư mục tạm của hệ điều hành.');
  const path = resolve(value);
  const rel = [tempAlias, tempRoot].map(base => relative(base, path))
    .find(part => part && part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part));
  if (!rel) throw new Error('Đường dẫn fixture E2E phải nằm trong thư mục tạm của hệ điều hành.');
  return rel;
}

async function regular(path, directory) {
  const info = await lstat(path);
  if (directory ? !info.isDirectory() : !info.isFile() || info.nlink !== 1) {
    throw new Error('Fixture E2E không được qua symlink, hardlink hoặc tệp đặc biệt.');
  }
}

// Chỉ nhận fixture đã dựng trong thư mục tạm, không đi theo link ở cả cây cha
// lẫn nội dung. Gateway phục vụ bản sao trong scratch, không sửa tệp đầu vào.
async function copyFixture(value, dest) {
  const rel = relativeTemp(value);
  let path = tempRoot;
  for (const part of rel.split(sep)) {
    path = join(path, part);
    await regular(path, true);
  }
  async function copyTree(from, to) {
    await mkdir(to);
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const src = join(from, entry.name);
      const out = join(to, entry.name);
      if (entry.isDirectory()) {
        await regular(src, true);
        await copyTree(src, out);
      } else {
        await regular(src, false);
        await copyFile(src, out);
      }
    }
  }
  await copyTree(path, dest);
}

let app, dbProvider;
try {
  env.BLOB_DIR = join(isolated, 'blobs');
  env.TTS_AUDIO_DIR = join(isolated, 'audio');
  env.MEDIA_DIR = join(isolated, 'media');
  if (source.TTS_AUDIO_DIR) {
    await copyFixture(source.TTS_AUDIO_DIR, env.TTS_AUDIO_DIR);
    if (source.MEDIA_DIR) await copyFixture(source.MEDIA_DIR, env.MEDIA_DIR);
  }

  // update.spec.ts ghi tệp phiên bản theo đúng cổng (TTL 0). Không reset tệp
  // trước khi kiểm tra đường dẫn và link; nếu không chỉ định, dùng scratch riêng.
  env.APP_VERSIONS_FILE = join(isolated, 'app-versions.json');
  if (source.APP_VERSIONS_FILE) {
    const expected = `becutit-e2e-app-versions-${port}.json`;
    if (relativeTemp(source.APP_VERSIONS_FILE) !== expected) {
      throw new Error('APP_VERSIONS_FILE phải là tệp E2E theo đúng cổng trong thư mục tạm.');
    }
    const path = join(tempRoot, expected);
    try { await regular(path, false); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    env.APP_VERSIONS_FILE = path;
  }
  const zero = { latestBuild: 0, latestVersion: '0.0.0', minBuild: 0, minBuildEnforceAt: null, notes: null, downloadUrl: null, apkFile: null };
  const reset = join(isolated, 'versions-reset.json');
  await writeFile(reset, JSON.stringify({ web: zero, play: zero, apk: zero }), { flag: 'wx', mode: 0o600 });
  await rename(reset, env.APP_VERSIONS_FILE);

  // config.ts nạp dotenv lúc import. Dùng thư mục tạm rỗng và đường dẫn dotenv
  // không tồn tại; xóa toàn bộ môi trường thừa trước khi nạp bất kỳ module app.
  const systemRoot = source.SYSTEMROOT; // Windows native modules cần đường dẫn hệ điều hành.
  process.chdir(isolated);
  for (const key of Object.keys(process.env)) delete process.env[key];
  Object.assign(process.env, Object.fromEntries(Object.entries(env).filter(([, value]) => value !== undefined)), {
    HOME: isolated, USERPROFILE: isolated, TMPDIR: isolated, TEMP: isolated, TMP: isolated,
    BECUTIT_ENV_FILE: join(isolated, 'khong-co.env'),
    ...(systemRoot ? { SYSTEMROOT: systemRoot } : {})
  });
  const [{ buildApp }, { loadConfig }, { fixtureTutorProvider }, { GatewayError }] = await Promise.all([
    import('../dist/app.js'), import('../dist/config.js'), import('../test/fixtures/ai.mjs'), import('../dist/pipeline/RequestPipeline.js')
  ]);
  // Fixture riêng cho ghi âm tổng hợp của Playwright: lời chép định trước để
  // kiểm cuộc gọi qua Gateway thật; A3 không có vocabulary là tình huống test
  // nguồn bận chưa gọi nhà cung cấp, để kiểm báo lỗi và thử lại. Không gọi mạng.
  const fixtureStt = {
    name: 'test-e2e-stt',
    async transcribe(audio) {
      if (!audio.vocabulary?.length) {
        throw Object.assign(new GatewayError(503, 'llm_busy', 'Cu Tít đang bận, thử lại sau ít giây'), { providerCalls: 0 });
      }
      return { text: 'Xin chào bạn', confidence: 1, tokens: 0, provider: 'test-e2e-stt' };
    },
    // The consent-v4 route is intentionally fail-closed when no v4 chain is
    // configured. Give isolated browser tests an explicit local v4 adapter;
    // it uses the same deterministic transcript and runs the Gateway's consent
    // check immediately before the simulated provider dispatch.
    async transcribeModernV4(audio, beforeDispatch) {
      await beforeDispatch();
      return this.transcribe(audio);
    }
  };
  const config = loadConfig(env);
  let verifiedXpVersion = null;
  let blob;
  if (seedVerifiedXp) {
    const [{ createDbProvider }, { createBlobStore }, { seedAndPublish }] = await Promise.all([
      import('../dist/db/client.js'), import('../dist/services/blob/index.js'), import('../dist/services/content/bootstrap.js')
    ]);
    dbProvider = createDbProvider(config);
    blob = createBlobStore(config);
    const published = await seedAndPublish(await dbProvider.get(), blob);
    if (published.skipped || !published.version) throw new Error('Chưa phát hành nội dung XP E2E.');
    verifiedXpVersion = published.version;
  }
  app = await buildApp(config, {
    ...(dbProvider ? { db: dbProvider, blob } : {}),
    llm: fixtureTutorProvider('test-e2e-chat').provider,
    vision: fixtureTutorProvider('test-e2e-vision').provider,
    stt: fixtureStt, sttConsent4: fixtureStt, tts: null, identity: null
  });
  if (verifiedXpVersion !== null && await app.contentReady !== verifiedXpVersion) {
    throw new Error('Gateway E2E chưa nạp bản phát hành XP.');
  }
  await app.listen({ host: config.HOST, port: config.PORT });
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    try { await app.close(); } finally {
      try { await dbProvider?.close(); } finally { process.chdir(tempRoot); await rm(isolated, { recursive: true, force: true }); }
    }
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => close().then(() => process.exit(0), () => process.exit(1)));
  }
} catch (error) {
  await app?.close().catch(() => undefined);
  await dbProvider?.close().catch(() => undefined);
  process.chdir(tempRoot);
  await rm(isolated, { recursive: true, force: true });
  throw error;
}
