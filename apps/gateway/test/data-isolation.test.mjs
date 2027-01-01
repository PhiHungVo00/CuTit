import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import { encodeWav } from '@vietlearning/audio-dsp';
import { BUNDLED, diligenceDigest, localizeText, sentenceText, verifiedXpDigest } from '@vietlearning/content';
import { DILIGENCE_POLICY as PAIR_POLICY } from '@vietlearning/contracts/api/diligence';
import { DILIGENCE_POLICY as XP_POLICY } from '@vietlearning/contracts/api/verifiedXp';
import { schema } from '../dist/db/client.js';
import { quotaDay } from '../dist/pipeline/QuotaStore.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { hashPassword } from '../dist/services/auth/password.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { ADMIN_ENV, fakeMail } from './admin-helpers.mjs';
import { guest, makeApp, testDbProvider } from './helpers.mjs';
import { befriend, member } from './social-helpers.mjs';

/**
 * S1.6 (kế hoạch SaaS): người A không đọc, không sửa được dữ liệu của người B trên MỌI route cần đăng nhập.
 *
 * Danh sách route lấy từ router thật (mọi cờ tính năng đều bật), không chép tay: thêm route mới mà không khai trong `CASES`
 * thì test "mọi route đều có ca kiểm" đỏ. Mỗi ca, A gửi yêu cầu bằng token của mình nhưng dùng id/mã của B, rồi kiểm ba điều:
 *   1. mã trả về đúng như khai;
 *   2. phản hồi không chứa chữ riêng nào của phía B (tên, tin nhắn, email, userId…);
 *   3. mọi dòng DB và tệp không thuộc CHÍNH A còn nguyên (kể cả của bạn A), và không có dòng mới nào gắn vào phía B: người,
 *      cuộc trò chuyện, cuộc gọi, sự kiện, lượt học… Ngoại lệ có chủ đích thì khai ngay ở ca (`links`, `may`).
 * Ca có `owner` gửi lại đúng yêu cầu đó bằng người có quyền: phải được, và lệnh ghi phải thật sự đổi DB. Nhờ vậy A bị từ chối
 * là vì không có quyền, không phải vì dữ liệu mẫu hỏng.
 *
 * A là người lạ có đủ quyền dùng app (tài khoản thật, có bạn, có nhóm riêng), không phải khách: không bị chặn sớm ở cổng khác.
 */
const PILOT_GROUP = randomUUID();
const PASSWORD = 'ca-phe-sua-da-42';
const ENV = {
  ...ADMIN_ENV,
  CHAT_ENABLED: 'true',
  DILIGENCE_ENABLED: 'true',
  FRIEND_CHALLENGES_ENABLED: 'true',
  PRIVATE_EVENTS_ENABLED: 'true',
  LIVE_CALL_ENABLED: 'true',
  LIVE_HEARTBEAT_SECONDS: '60', // máy chậm: phiên của c không bị coi là mất nhịp giữa chừng
  GEMINI_API_KEY: 'khoa-gia-'.repeat(3), // chỉ để mở route Live (ngắn hơn 20 ký tự bị coi là chưa có khóa); mọi AI trong test này là bản giả
  CONTENT_TTS_PROVIDER: 'none',
  PRIVATE_EVENT_SHARING_ENABLED: 'true',
  PRIVATE_EVENTS_GROUP_ID: PILOT_GROUP,
  ADMIN_BLOB_URL_SECRET: 'b'.repeat(40),
  RATE_LIMIT_PER_MINUTE: '100000',
  CHAT_RATE_LIMIT_PER_MINUTE: '1000',
  FRIEND_INVITE_RATE_LIMIT_PER_MINUTE: '1000'
};

/** Route dưới /v1 không cần đăng nhập. Thêm vào đây là một quyết định bảo mật: ghi rõ vì sao. */
const PUBLIC = new Set([
  // nơi lấy phiên; xác thực bằng chính mật khẩu / refresh token / mã
  'POST /v1/auth/register', 'POST /v1/auth/refresh', 'POST /v1/auth/recover', 'POST /v1/auth/login', 'POST /v1/auth/logout',
  'POST /v1/auth/password/forgot', 'POST /v1/auth/password/reset-email', 'POST /v1/auth/password/reset-backup',
  'POST /v1/auth/guest', 'POST /v1/auth/google', 'GET /v1/auth/nonce',
  // Chỉ boolean năng lực email chung, không định danh/tra tài khoản/gửi thư (auth-recovery-options.test.mjs).
  'GET /v1/auth/recovery-options',
  // Chỉ boolean cho biết có đang mở đăng ký tài khoản mật khẩu mới hay không, không định danh/tra tài khoản.
  'GET /v1/auth/registration-options',
  // nội dung khóa học và phiên bản app, giống nhau cho mọi người
  'GET /v1/app/version', 'GET /v1/content/manifest', 'GET /v1/content/packs/:file',
  // chữ ký HMAC 5 phút thay cho token (chat-attachments.test.mjs)
  'GET /v1/chat/blob',
  // ngoài /v1: tệp tiếng và ảnh của khóa học, giống nhau cho mọi người; kiểm sống
  'GET /audio/:file', 'GET /audio/packs/:file', 'GET /media/:file', 'GET /media/packs/:file', 'GET /media/fluent/:fluentName', 'GET /healthz', 'GET /healthz/db',
  // WebSocket: đăng nhập bằng khung `auth` đầu tiên, không bằng header (test riêng: ws*.test.mjs)
  'GET /ws'
]);

const root = mkdtempSync(join(tmpdir(), 'ct-isolation-'));
const dbp = testDbProvider();
const mail = fakeMail(true);
let transcript = '';
let app, db, routes;
/** Dữ liệu mẫu: b, c là bạn của nhau (nạn nhân); d vừa gửi lời mời cho b; a là người lạ, e là bạn của a. */
const w = {};

const send = (u, method, url, payload, headers = {}) =>
  app.inject({ method, url, headers: { ...u?.headers, ...headers }, ...(payload === undefined ? {} : { payload }) });
const ok = (r) => {
  assert.ok(r.statusCode >= 200 && r.statusCode < 300, `${r.statusCode}: ${r.body}`);
  return r.body ? r.json() : null;
};

// ---------- tệp mẫu ----------
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 5)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200, 5)]);
const WAV = Buffer.from(encodeWav(Float32Array.from({ length: 16000 }, (_, i) => Math.sin(i / 14) * 0.5), 16000));
const XP_LESSON = BUNDLED.course.units.flatMap((u) => u.lessons)
  .find((l) => l.exercises.some((x) => x.type === 'tone') && l.exercises.some((x) => x.type === 'speak'));
const slots = XP_LESSON.exercises.filter((x) => x.type !== 'teach');
const toneSlot = slots.findIndex((x) => x.type === 'tone');
const speakSlot = slots.findIndex((x) => x.type === 'speak');
const speakText = localizeText(sentenceText(BUNDLED.sentences.find((s) => s.id === slots[speakSlot].sentence)), 'north');

/** Biểu mẫu nhiều phần: `fields` đi trước tệp */
function form(fields, file) {
  const boundary = '----isolation';
  const chunks = Object.entries(fields).map(([name, v]) =>
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${v}\r\n`));
  if (file) {
    chunks.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.name}"; filename="t"\r\nContent-Type: ${file.type}\r\n\r\n`),
      file.data, Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(chunks), headers: { 'content-type': `multipart/form-data; boundary=${boundary}` } };
}
const audio = (fields) => form(fields, { name: 'audio', type: 'audio/wav', data: WAV });
const chatImage = (cid) => form({ meta: JSON.stringify({ cid }) }, { name: 'file', type: 'image/png', data: PNG });
const upload = async (u, cid) => {
  const f = chatImage(cid);
  return ok(await send(u, 'POST', '/v1/chat/attachments', f.payload, f.headers)).attachmentId;
};
const say = async (u, cid, body) => ok(await send(u, 'POST', `/v1/chat/conversations/${cid}/messages`, { clientMsgId: randomUUID(), kind: 'text', body })).id;
const startCall = async (u, conversationId) => ok(await send(u, 'POST', '/v1/calls', { conversationId, kind: 'voice' })).callId;
const pushBody = (token, consentId) => ({ optIn: true, consentId, token, platform: 'android', appBuild: 1, locale: 'vi' });

// ---------- dữ liệu mẫu ----------
const at = () => new Date().toISOString();
const card = (front) => ({ itemRef: 'word:chung', front, back: 'x', source: 'drill', ease: 250, intervalDays: 1, repetitions: 1, dueAt: '2026-01-01T00:00:00.000Z' });
const today = () => new Date().toISOString().slice(0, 10);

async function withPassword(u, username) {
  await db.insert(schema.identities).values({ userId: u.userId, provider: 'password', subject: username, display: username });
  await db.insert(schema.passwordCredentials).values({ userId: u.userId, passwordHash: await hashPassword(PASSWORD) });
}
async function xpOn(u) {
  ok(await send(u, 'POST', '/v1/sync', { events: [{ clientEventId: randomUUID(), at: at(), type: 'consent.grant', key: 'voice', version: '4' }] }));
  return ok(await send(u, 'POST', '/v1/diligence/xp/choice', { share: true, revision: null, policy: XP_POLICY })).revision;
}
const xpStart = async (revision) => ({
  revision, kind: 'lesson', target: XP_LESSON.id, dialect: 'north', contentHash: await verifiedXpDigest(XP_LESSON.exercises, 'north', BUNDLED)
});

async function seed() {
  const ctx = { app, db: () => dbp.get(), clock: { now: new Date() }, call: (u, m, url, p) => send(u, m, url, p) };
  w.a = await member(ctx, 'An Ke La');
  w.b = await member(ctx, 'Binh Bi Mat');
  w.c = await member(ctx, 'Cam Bi Mat');
  w.d = await member(ctx, 'Dung Bi Mat');
  w.e = await member(ctx, 'Em Ban An');
  w.bc = await befriend(ctx, w.b, w.c);
  w.ae = await befriend(ctx, w.a, w.e);
  ok(await send(w.d, 'POST', '/v1/friends/requests', { handle: w.b.handle }));
  w.request = ok(await send(w.b, 'GET', '/v1/friends/requests')).requests[0].id;

  // tài khoản
  await withPassword(w.a, 'ankela');
  await withPassword(w.b, 'binhbimat');
  w.email = 'binh.bimat@example.com';
  ok(await send(w.b, 'POST', '/v1/me/email/start', { email: w.email, currentPassword: PASSWORD }));
  w.code = /\b\d{6}\b/.exec(mail.sent.at(-1).body)[0];
  // vé gộp cấp cho khách g để gộp vào b; khách h là người cầm nhầm
  [w.g, w.h] = (await Promise.all([guest(app), guest(app)])).map((x) => ({ headers: x.headers, userId: x.body.userId }));
  w.ticket = 'ticket-' + randomUUID();
  await db.insert(schema.authChallenges).values({
    kind: 'merge_ticket', keyHash: createHash('sha256').update(w.ticket).digest('hex'), userId: w.g.userId, subject: w.b.userId,
    expiresAt: new Date(Date.now() + 600_000)
  });

  // tiến độ học
  w.eventId = randomUUID();
  ok(await send(w.b, 'POST', '/v1/sync', { events: [
    { clientEventId: w.eventId, at: at(), type: 'srs.upsert', card: card('the bi mat cua Binh') },
    { clientEventId: randomUUID(), at: at(), type: 'xp.add', source: 'lesson', amount: 777, day: today() },
    { clientEventId: randomUUID(), at: at(), type: 'activity.set', day: today(), seconds: 4321 }
  ] }));
  ok(await send(w.b, 'PUT', '/v1/preferences', { voiceId: 'giong-bi-mat', speed: 1, dialect: 'south', correctionLevel: 'strict', persona: 'be_cu_tit', uiLanguage: 'vi' }));
  w.placement = randomUUID();
  ok(await send(w.b, 'POST', '/v1/placement/next', { sessionId: w.placement }));
  ok(await send(w.b, 'PUT', '/v1/me/avatar', { image: JPG.toString('base64'), chibi: '00000000' }));
  // d đang mời b và nằm trong gợi ý của c: hai lối xem ảnh khi chưa là bạn
  ok(await send(w.d, 'PUT', '/v1/me/avatar', { image: JPG.toString('base64') }));

  // hạn mức AI đã dùng hôm nay
  await db.insert(schema.aiUsage).values(['turn', 'llm', 'stt'].map((capability) => ({ userId: w.b.userId, usageDayUtc: quotaDay(), capability, units: 6 })));

  // góp ý
  const fb = form({ meta: JSON.stringify(feedbackMeta('gop y bi mat cua Binh')) });
  w.feedback = ok(await send(w.b, 'POST', '/v1/feedback', fb.payload, fb.headers)).id;
  await db.update(schema.feedbackReports).set({ userUnread: true }).where(eq(schema.feedbackReports.id, w.feedback));

  // chat của b và c: một cuộc 1-1, một nhóm (cũng là nhóm chạy sự kiện riêng)
  w.dm = ok(await send(w.b, 'POST', '/v1/chat/conversations', { peerFriendshipId: w.bc })).id;
  w.message = await say(w.b, w.dm, 'tin nhan bi mat');
  w.loose = await upload(w.b, w.dm);
  w.attached = await upload(w.b, w.dm);
  ok(await send(w.b, 'POST', `/v1/chat/conversations/${w.dm}/messages`, { clientMsgId: randomUUID(), kind: 'image', attachmentId: w.attached }));
  w.group = PILOT_GROUP;
  const long = new Date(Date.now() - 7_200_000);
  await db.insert(schema.conversations).values({ id: w.group, kind: 'group', title: 'nhom bi mat', lastSeq: 1, createdBy: w.b.userId });
  await db.insert(schema.conversationMembers).values([
    { conversationId: w.group, userId: w.b.userId, role: 'owner', joinedAt: long },
    { conversationId: w.group, userId: w.c.userId, role: 'member', joinedAt: long }
  ]);
  w.groupMessage = await say(w.b, w.group, 'tin nhom bi mat');

  // cảnh báo từ quản trị gửi cho b
  await db.insert(schema.chatReports).values({
    reporterId: w.c.userId, reportedUserId: w.b.userId, conversationId: w.dm, reason: 'spam', snapshot: [], status: 'actioned', action: 'warn', resolvedAt: new Date()
  });

  [{ id: w.notice }] = await db.insert(schema.profileNotices).values({ userId: w.b.userId, target: 'name', kind: 'change', reason: 'other' }).returning({ id: schema.profileNotices.id });

  // chat của a và e
  w.dmAE = ok(await send(w.a, 'POST', '/v1/chat/conversations', { peerFriendshipId: w.ae })).id;
  await say(w.e, w.dmAE, 'chao An');
  w.groupAE = ok(await send(w.a, 'POST', '/v1/chat/conversations', { title: 'nhom cua An', memberIds: [w.e.userId] })).id;

  // nhóm của c, d, e: đủ để c có hai người trong Gợi ý kết bạn mà không động tới bạn bè của b
  const [mates] = await db.insert(schema.conversations).values({ kind: 'group', title: 'nhom goi y bi mat', createdBy: w.c.userId }).returning({ id: schema.conversations.id });
  await db.insert(schema.conversationMembers).values([w.c, w.d, w.e].map((u, i) => ({ conversationId: mates.id, userId: u.userId, role: i ? 'member' : 'owner', joinedAt: long })));

  // sự kiện riêng trong nhóm của b: một đã kết thúc (có bảng điểm), một đang diễn ra
  const questions = Array.from({ length: 5 }, (_, i) => ({ prompt: `cau bi mat ${i}`, options: ['1', '2', '3', '4'], correct: 0 }));
  const event = (from, to) => ({
    groupId: w.group, title: 'su kien bi mat', state: 'published', version: 1, questions,
    startsAt: new Date(Date.now() + from), endsAt: new Date(Date.now() + to), expiresAt: new Date(Date.now() + 86_400_000),
    publishedAt: new Date(Date.now() - 3_600_000), publishedSeq: 1
  });
  [{ id: w.ended }, { id: w.live }] = await db.insert(schema.privateEvents)
    .values([event(-1_800_000, -60_000), event(-60_000, 3_600_000)]).returning({ id: schema.privateEvents.id });
  await db.insert(schema.privateEventEntries).values([
    { eventId: w.ended, userId: w.b.userId, score: 3 }, { eventId: w.ended, userId: w.c.userId, score: 2 }
  ]);

  // học cùng bạn, XP kiểm chứng, thử thách
  const choice = { friendshipId: w.bc, policy: PAIR_POLICY };
  const invited = ok(await send(w.b, 'POST', '/v1/diligence/choice', { ...choice, action: 'invite', revision: null }));
  w.pairRevision = ok(await send(w.c, 'POST', '/v1/diligence/choice', { ...choice, action: 'accept', revision: invited.revision })).revision;
  const lesson = BUNDLED.course.units.flatMap((u) => u.lessons).find((l) => l.id === 'u1l1');
  w.pairStart = { target: lesson.id, dialect: 'north', contentHash: await diligenceDigest(lesson.exercises, 'north', BUNDLED) };
  w.pairRun = ok(await send(w.b, 'POST', '/v1/diligence/start', w.pairStart)).run;
  w.xpA = await xpOn(w.a);
  w.xpB = await xpOn(w.b);
  await xpOn(w.c);
  w.xpRun = ok(await send(w.b, 'POST', '/v1/diligence/xp/start', await xpStart(w.xpB))).run;
  w.round = ok(await send(w.b, 'POST', `/v1/friend-challenges/${w.bc}`, { action: 'invite' })).roundId;

  // thông báo đẩy, cuộc gọi
  w.token = 'token-bi-mat-' + randomUUID();
  w.consent = randomUUID();
  ok(await send(w.b, 'POST', '/v1/chat/push-tokens', pushBody(w.token, w.consent)));
  w.call = await startCall(w.b, w.dm);

  // Phiên gọi trực tiếp nằm trong RAM của Gateway: phải mở qua route. a cũng đồng ý để không bị chặn sớm ở cổng đồng ý.
  await db.insert(schema.consents).values([w.a, w.c].map((u) => ({ userId: u.userId, key: 'live', version: '1' })));
  const opened = await send(w.c, 'POST', '/v1/live/session', LIVE_BODY);
  assert.equal(opened.statusCode, 200, opened.body);
  w.liveCall = opened.json().sessionId;

  // Chữ chỉ có ở phía b, c, d. Id trong đường dẫn không tính: A đã biết để gửi.
  w.secrets = ['Bi Mat', 'bi mat', 'giong-bi-mat', 'binhbimat', 'bimat@', w.token, w.xpB, w.pairRevision,
    w.b.userId, w.c.userId, w.d.userId, w.b.handle, w.c.handle, w.d.handle];
}
const LIVE_BODY = { persona: 'be_cu_tit', dialect: 'north', level: 1, explanationLanguage: 'vi', video: false };
const feedbackMeta = (body) => ({
  kind: 'bug', body, context: { appVersion: '1.0.0', build: 'abc', platform: 'web', osVersion: 'x', locale: 'vi', route: '/', recentRoutes: ['/'] }
});

// ---------- ảnh chụp DB và kho tệp ----------
/** Bộ đếm chung của máy chủ, đổi theo mọi yêu cầu và không thuộc về ai */
const SHARED_COUNTERS = new Set(['ai_global_usage']);
async function dump() {
  await app.audit.flush();
  const list = async (q) => { const r = await db.execute(q); return r.rows ?? r; };
  const rows = new Set();
  for (const { t } of await list(sql`select tablename as t from pg_tables where schemaname = 'public'`)) {
    if (SHARED_COUNTERS.has(t)) continue;
    // rate_counter: khóa đã băm nên không biết của ai, chỉ để giới hạn tần suất
    const where = t === 'auth_challenges' ? sql` where kind <> 'rate_counter'` : sql``;
    for (const { r } of await list(sql`select row_to_json(x)::text as r from ${sql.identifier(t)} x${where}`)) rows.add(`${t} ${r}`);
  }
  for (const f of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!f.isFile() || f.parentPath.includes('.tmp')) continue;
    const path = join(f.parentPath, f.name);
    rows.add(`tệp ${path.slice(root.length + 1)} ${createHash('sha256').update(readFileSync(path)).digest('hex')}`);
  }
  return rows;
}
const xpRun = async () => (await db.select().from(schema.verifiedXpRuns).where(eq(schema.verifiedXpRuns.id, w.xpRun)))[0];
const has = (row, ids) => ids.some((id) => row.includes(id));
const minus = (x, y) => [...x].filter((r) => !y.has(r));

// ---------- bảng ca kiểm ----------
const DENY = [403, 404];
const own = (route, status, o = {}) => ({ route, status, ...o });
/** `p` = tham số đường dẫn · `q` = query · `body` · `form` · `prep` chạy trước · `owner` = [người có quyền, mã mong đợi, đổi DB?] · `proof` kiểm thêm sau cùng
 *  `as` = người gửi thay cho a · `links` = được tạo dòng gắn với b · `may` = dòng của người khác mà ca này được đổi (đầu dòng trong `dump`) */
const deny = (route, o = {}) => ({ route, status: DENY, ...o });
/** Mã gợi ý trong danh sách của c: gắn với người xem nên a cầm được cũng vô dụng */
const suggestedToC = async (displayName) => {
  w.suggestion = ok(await send(w.c, 'GET', '/v1/friends/suggestions')).suggestions.find((s) => s.displayName === displayName).id;
};
const msg = (extra) => ({ clientMsgId: randomUUID(), ...extra });

const CASES = [
  // ===== dữ liệu của chính người gọi: userId chỉ lấy từ token =====
  own('GET /v1/srs/due', 200),
  own('GET /v1/analytics/summary', 200, { check: (r) => assert.deepEqual([r.studyMinutes, r.streakDays], [0, 0]) }),
  own('GET /v1/preferences', 200),
  own('GET /v1/announcements', 200, { why: 'thông báo chung của chủ app, không gắn người nhận' }),
  own('PUT /v1/preferences', 200, { body: () => ({ voiceId: 'v', speed: 1, dialect: 'north', correctionLevel: 'gentle', persona: 'p', uiLanguage: 'en' }) }),
  // trùng clientEventId và itemRef với b: ghi vào kho của a, không đụng thẻ của b
  own('POST /v1/sync', 200, {
    body: () => ({ events: [{ clientEventId: w.eventId, at: at(), type: 'srs.upsert', card: card('the cua An') }] }),
    check: (r) => {
      assert.deepEqual([r.accepted, r.snapshot.userId, r.snapshot.srs.map((c) => c.front)], [[w.eventId], w.a.userId, ['the cua An']]);
      assert.deepEqual([r.snapshot.xp.total, r.snapshot.activity], [0, {}]); // b có 777 XP và 4321 giây học
    }
  }),
  own('GET /v1/quota', 200, { check: (r) => assert.deepEqual([r.turns.used, r.llmTokens.used, r.sttSeconds.used], [0, 0, 0]) }),
  own('GET /v1/live/status', 200, { check: (r) => assert.deepEqual([r.enabled, r.remainingSeconds], [true, 1200]) }), // c đang giữ 300 giây
  own('POST /v1/live/session', 200, { body: () => LIVE_BODY, check: (r) => assert.notEqual(r.sessionId, w.liveCall) }),
  deny('POST /v1/live/session/:id/heartbeat', { p: () => ({ id: w.liveCall }), owner: ['c', 204, false] }), // nhịp chỉ ở RAM
  deny('POST /v1/live/session/:id/end', { p: () => ({ id: w.liveCall }), owner: ['c', 200] }),
  own('POST /v1/live/words', 503, { why: 'không nhận mã của ai; bộ test này không có LLM', body: () => ({ turns: [{ role: 'assistant', text: 'Xin chào' }] }) }),
  own('PUT /v1/me/age', 200, { body: () => ({ birthYear: 1990 }) }),
  own('GET /v1/me/avatar', 404, { why: 'a chưa có ảnh; không được trả ảnh của người khác' }),
  own('PUT /v1/me/avatar', 204, { body: () => ({ image: JPG.toString('base64') }) }),
  own('DELETE /v1/me/avatar', 204),
  own('GET /v1/me/identities', 200),
  own('GET /v1/me/export', 200, { check: (r) => assert.equal(r.account.id, w.a.userId), why: 'gom mọi bảng của người gọi (account-export.test.mjs kiểm từng bảng)' }),
  own('GET /v1/me/profile-notices', 200, { check: (r) => assert.deepEqual(r.items, []) }),
  deny('POST /v1/me/profile-notices/:id/dismiss', { p: () => ({ id: w.notice }), owner: ['b', 204, true] }),
  own('GET /v1/feedback/mine', 200, { check: (r) => assert.deepEqual(r.items, []) }),
  own('GET /v1/feedback/mine/unread-count', 200, { check: (r) => assert.equal(r.count, 0) }),
  own('POST /v1/feedback', 200, { form: () => form({ meta: JSON.stringify(feedbackMeta('gop y cua nguoi la')) }) }),
  own('GET /v1/friends', 200, { check: (r) => assert.equal(r.friends.length, 1) }),
  own('PUT /v1/friends/profile', 200, { body: () => ({ displayName: 'An Moi' }) }),
  own('POST /v1/friends/invite', 200),
  own('POST /v1/friends/accept', 404, { body: () => ({ code: 'ABCD2345' }), why: 'mã mời là quyền do người mời trao; mã sai thì không được gì' }),
  own('POST /v1/friends/search', 200, { body: () => ({ q: 'Dung Bi Mat' }), check: (r) => assert.deepEqual(r.results, []), why: 'người lạ chưa bật tìm theo tên thì không ra' }),
  deny('POST /v1/friends/search/:id/invite', { p: () => ({ id: 'a'.repeat(32) }), body: () => ({ q: 'Dung Bi Mat' }) }),
  own('GET /v1/friends/search-setting', 200, { check: (r) => assert.equal(r.findableByName, false) }),
  own('PUT /v1/friends/search-setting', 200, { body: () => ({ findableByName: true }) }),
  own('GET /v1/friends/requests', 200, { check: (r) => assert.deepEqual(r.requests, []) }),
  own('GET /v1/friends/suggestions', 200, { check: (r) => assert.deepEqual(r.suggestions, []) }),
  own('GET /v1/chat/settings', 200),
  own('PUT /v1/chat/settings', 200, { body: () => ({ showReadReceipts: false }) }),
  own('PUT /v1/chat/handle', 409, {
    prep: () => db.update(schema.socialProfiles).set({ handleChangedAt: null }).where(eq(schema.socialProfiles.userId, w.a.userId)),
    body: () => ({ handle: w.b.handle }), why: 'không giành được tên của b' }),
  own('GET /v1/chat/conversations', 200, { check: (r) => assert.deepEqual(r.conversations.map((c) => c.id).sort(), [w.dmAE, w.groupAE].sort()) }),
  own('GET /v1/chat/conversations/unread', 200, { check: (r) => assert.deepEqual(r, { total: 1, conversations: 1 }) }),
  own('GET /v1/chat/warnings', 200, { check: (r) => assert.deepEqual(r.warnings, []) }),
  { route: 'GET /v1/chat/blocks', status: 200, why: 'a không thấy danh sách chặn của b',
    prep: () => db.insert(schema.userBlocks).values({ blockerId: w.b.userId, blockedId: w.h.userId }),
    check: (r) => assert.deepEqual(r.blocked, []), owner: ['b', 200, false] },
  { route: 'GET /v1/chat/warnings', status: 200, as: 'c', check: (r) => assert.deepEqual(r.warnings, []), why: 'người báo cáo không thấy cảnh báo gửi cho b' },
  own('POST /v1/chat/push-capability', 204),
  own('POST /v1/chat/push-tokens', 204, { body: () => pushBody('token-cua-an-' + randomUUID(), randomUUID()) }),
  own('GET /v1/diligence', 200, { q: '?list=1', check: (r) => assert.deepEqual(r, { active: false, incomingIds: [], pairIds: [] }) }),
  own('POST /v1/diligence/start', 200, { body: () => w.pairStart, check: (r) => assert.equal(r, null) }),
  own('GET /v1/diligence/xp', 200, { check: (r) => assert.equal(r.revision, w.xpA) }),
  own('GET /v1/friend-challenges', 200, { check: (r) => assert.deepEqual(r.rounds, []) }),
  own('GET /v1/private-events', 200, { check: (r) => assert.deepEqual(r.events, []) }),
  own('GET /v1/private-events/sharing', 200, { check: (r) => assert.deepEqual(r.events, []) }),
  own('GET /v1/private-events/sharing-v3', 200, { check: (r) => assert.deepEqual(r.events, []) }),

  // ===== AI và nội dung chung: không đọc dữ liệu người học nào, chỉ trừ hạn mức của người gọi =====
  own('POST /v1/chat/turn', 503, { body: () => ({ sessionId: w.placement, userText: 'Xin chào' }), why: 'test không cấu hình AI, không trả lời mẫu' }),
  own('POST /v1/chat/summarize', 503, { body: () => ({ sessionId: w.placement, history: [{ role: 'user', text: 'Xin chào' }] }), why: 'test không cấu hình AI' }),
  own('POST /v1/speech/transcribe', 200, { form: () => audio({}) }),
  own('POST /v1/speech/synthesize', [200, 503], { body: () => ({ text: 'xin chào' }) }),
  own('GET /v1/speech/voices', 200),
  own('POST /v1/practice/explain', 200, { body: () => ({ kind: 'choice', question: 'q', answer: 'a' }) }),
  own('POST /v1/practice/generate', 200, { body: () => ({ type: 'quiz' }) }),
  own('POST /v1/practice/grade', 200, { body: () => ({ drillId: 'quiz:w1', userAnswer: 'x' }) }),
  own('POST /v1/sentence/check', [200, 404], { body: () => ({ tokens: ['Tôi', 'ăn'] }) }),
  own('GET /v1/pitch/reference/:id', 200, { p: () => ({ id: 'ma' }) }),
  own('POST /v1/culture/ask', 200, { body: () => ({ question: 'Ngày Tết' }) }),
  own('POST /v1/vision/label', 503, { body: () => ({ imageBase64: PNG.toString('base64') }), why: 'test không cấu hình Vision, không tạo nhãn mẫu' }),

  // ===== học tập: id của b =====
  deny('POST /v1/placement/next', { body: () => ({ sessionId: w.placement }), owner: ['b', 200] }),
  deny('POST /v1/feedback/:id/read', { p: () => ({ id: w.feedback }), owner: ['b', 204] }),
  { route: 'POST /v1/speech/assess', status: 200, why: 'vẫn chấm phát âm cho a, nhưng không ghi vào lượt XP của b',
    prep: () => { transcript = speakText; }, form: () => audio({ expectedText: speakText, run: w.xpRun, slot: speakSlot }), owner: ['b', 200],
    proof: async () => assert.equal((await xpRun()).speech[speakSlot], true) },
  { route: 'POST /v1/diligence/tone', status: 200, form: () => audio({ run: w.xpRun, slot: toneSlot }),
    check: (r) => assert.deepEqual(r, { recorded: false }), owner: ['b', 200],
    proof: async () => assert.ok(toneSlot in (await xpRun()).speech) },
  deny('POST /v1/diligence/xp/start', { body: () => xpStart(w.xpB), owner: ['b', 200] }),
  { route: 'POST /v1/diligence/xp/resume', status: 200,
    why: 'lượt thật của b: a không biết có lượt, b kiểm được đúng lượt mà không đổi DB',
    body: async () => ({ ...(await xpStart(w.xpB)), run: w.xpRun }),
    check: (r) => assert.equal(r, null), owner: ['b', 200, false],
    proof: async () => {
      const before = await dump();
      const payload = { ...(await xpStart(w.xpB)), run: w.xpRun };
      const owned = await send(w.b, 'POST', '/v1/diligence/xp/resume', payload);
      assert.equal(owned.statusCode, 200);
      assert.deepEqual(owned.json(), { run: w.xpRun });
      assert.deepEqual(await dump(), before, 'resume chỉ đọc, không đổi cả dữ liệu của chính chủ');
    } },
  // b nhận 400 (thiếu câu trả lời) = tìm thấy lượt; a nhận 404 = không có lượt đó
  deny('POST /v1/diligence/xp/finish', { body: () => ({ run: w.xpRun, answers: ['x'] }), owner: ['b', 400, false] }),
  { route: 'POST /v1/diligence/xp/compare', status: 200, body: () => ({ friendshipId: w.bc }), check: (r) => assert.equal(r, null), owner: ['b', 200, false] },
  { route: 'POST /v1/diligence/xp/choice', status: 409, body: () => ({ share: false, revision: w.xpB, policy: XP_POLICY }), owner: ['b', 200] },

  // ===== bạn bè =====
  deny('GET /v1/friends/:id/avatar', { p: () => ({ id: w.bc }), owner: ['c', 200] }),
  deny('GET /v1/friends/requests/:id/avatar', { p: () => ({ id: w.request }), owner: ['b', 200] }),
  deny('GET /v1/friends/suggestions/:id/avatar', { prep: () => suggestedToC('Dung Bi Mat'), p: () => ({ id: w.suggestion }), owner: ['c', 200] }),
  deny('GET /v1/users/:id/avatar', { p: () => ({ id: w.b.userId }), owner: ['c', 200] }),
  deny('GET /v1/diligence/:id/avatar/:side', { p: () => ({ id: w.bc, side: 'peer' }), owner: ['c', 200] }),
  deny('PUT /v1/friends/:id/goal', { p: () => ({ id: w.bc }), body: () => ({ goalMinutes: 120 }), owner: ['b', 200] }),
  deny('POST /v1/friends/:id/quest-active', { p: () => ({ id: w.bc }), body: () => ({ questActive: false }), owner: ['b', 200] }),
  deny('POST /v1/friend-challenges/:friendshipId', { p: () => ({ friendshipId: w.bc }), body: () => ({ action: 'invite' }) }),
  deny('POST /v1/friend-challenges/:friendshipId', { p: () => ({ friendshipId: w.bc }), body: () => ({ action: 'accept', roundId: w.round }), owner: ['c', 200] }),
  { route: 'POST /v1/diligence/pair', status: 200, body: () => ({ friendshipId: w.bc }), check: (r) => assert.equal(r, null), owner: ['b', 200, false] },
  deny('POST /v1/diligence/finish', { body: () => ({ run: w.pairRun, answers: ['x'] }), owner: ['b', 400, false] }),
  deny('POST /v1/diligence/choice', { body: () => ({ friendshipId: w.bc, action: 'end', revision: w.pairRevision, policy: PAIR_POLICY }), owner: ['b', 200] }),

  // ===== sự kiện riêng của nhóm =====
  deny('GET /v1/private-events/:id/board-v2', { p: () => ({ id: w.ended }), owner: ['b', 200] }),
  deny('GET /v1/private-events/:id/board-v3', { p: () => ({ id: w.ended }), owner: ['b', 200] }),
  deny('POST /v1/private-events/:id', { p: () => ({ id: w.live }), body: () => ({ action: 'join', consent: true }), owner: ['c', 200] }),
  deny('POST /v1/private-events/:id/sharing', {
    prep: async () => { w.sharing = ok(await send(w.b, 'GET', '/v1/private-events/sharing')).events[0].revision; },
    p: () => ({ id: w.ended }), body: () => ({ revision: w.sharing, chibi: null }), owner: ['b', 200] }),
  deny('POST /v1/private-events/:id/sharing-v3', {
    prep: async () => { w.sharing = ok(await send(w.b, 'GET', '/v1/private-events/sharing-v3')).events[0].revision; },
    p: () => ({ id: w.ended }), body: () => ({ revision: w.sharing, showProfile: true }), owner: ['b', 200] }),

  // ===== cuộc gọi của b và c =====
  deny('GET /v1/calls/:id/ice', { p: () => ({ id: w.call }), owner: ['b', 200] }),
  deny('POST /v1/calls/:id/join', { p: () => ({ id: w.call }), owner: ['c', 200] }),
  deny('POST /v1/calls/:id/stats', { p: () => ({ id: w.call }), body: () => ({ relaySeconds: 0 }), owner: ['c', 204, false] }),
  { route: 'POST /v1/calls/:id/decline', status: 204, why: 'im lặng bỏ qua: người ngoài không có gì để từ chối', p: () => ({ id: w.call }), owner: ['c', 204] },
  { route: 'POST /v1/calls/:id/leave', status: 204, why: 'như decline', prep: async () => { w.call = await startCall(w.b, w.dm); }, p: () => ({ id: w.call }), owner: ['b', 204] },
  deny('POST /v1/calls', { body: () => ({ conversationId: w.dm, kind: 'voice' }), owner: ['b', 200] }),
  // nhóm của a nhưng kéo b vào
  deny('POST /v1/calls', { body: () => ({ conversationId: w.groupAE, kind: 'voice', inviteIds: [w.b.userId] }) }),

  // ===== chat: cuộc trò chuyện, tin, tệp của b và c =====
  deny('GET /v1/chat/conversations/:id', { p: () => ({ id: w.dm }), owner: ['c', 200] }),
  deny('GET /v1/chat/conversations/:id/messages', { p: () => ({ id: w.dm }), owner: ['c', 200] }),
  deny('POST /v1/chat/conversations/:id/read', { p: () => ({ id: w.dm }), body: () => ({ seq: 2 }), owner: ['c', 204] }),
  deny('POST /v1/chat/conversations', { body: () => ({ peerFriendshipId: w.bc }), owner: ['c', 200, false] }),
  deny('POST /v1/chat/conversations', { body: () => ({ title: 'keo vao', memberIds: [w.b.userId] }) }),
  deny('POST /v1/chat/conversations/:id/messages', { p: () => ({ id: w.dm }), body: () => msg({ kind: 'text', body: 'chen vao' }), owner: ['c', 200] }),
  // gắn tệp của b vào tin trong cuộc trò chuyện của a để đọc trộm
  { route: 'POST /v1/chat/conversations/:id/messages', status: [400, 403, 404], p: () => ({ id: w.dmAE }), body: () => msg({ kind: 'image', attachmentId: w.loose }) },
  deny('POST /v1/chat/conversations/:id/hide', { p: () => ({ id: w.dm }), owner: ['c', 204] }),
  deny('POST /v1/chat/conversations/:id/unhide', { p: () => ({ id: w.dm }), owner: ['c', 204] }),
  deny('PUT /v1/chat/conversations/:id/mute', { p: () => ({ id: w.dm }), body: () => ({ mutedUntil: '2027-01-01T00:00:00.000Z' }), owner: ['c', 204] }),
  deny('POST /v1/chat/attachments', { form: () => chatImage(w.dm), owner: ['c', 200] }),
  deny('GET /v1/chat/attachments/:id/url', { p: () => ({ id: w.attached }), owner: ['c', 200] }),
  deny('GET /v1/chat/attachments/:id/url', { p: () => ({ id: w.loose }), owner: ['b', 200] }),
  deny('POST /v1/chat/messages/:id/recall', { p: () => ({ id: w.message }), owner: ['b', 204] }),
  deny('POST /v1/chat/messages/:id/restore', { p: () => ({ id: w.message }), owner: ['b', 204] }),
  deny('POST /v1/chat/reports', { body: () => ({ conversationId: w.dm, reportedUserId: w.b.userId, reason: 'spam' }), owner: ['c', 200] }),
  // cuộc trò chuyện của a, nhưng xin chụp tin của b làm bằng chứng
  deny('POST /v1/chat/reports', { body: () => ({ conversationId: w.dmAE, reportedUserId: w.e.userId, messageId: w.message, reason: 'spam' }) }),
  deny('POST /v1/chat/reports', { body: () => ({ conversationId: w.dmAE, reportedUserId: w.b.userId, reason: 'spam' }) }),

  // ===== nhóm của b và c =====
  deny('GET /v1/chat/groups/:id/members', { p: () => ({ id: w.group }), owner: ['c', 200] }),
  deny('GET /v1/chat/groups/:id/readers', { p: () => ({ id: w.group }), q: '?seq=2', owner: ['c', 200] }),
  deny('POST /v1/chat/groups/:id/members', { p: () => ({ id: w.group }), body: () => ({ memberIds: [w.e.userId] }) }),
  deny('POST /v1/chat/groups/:id/members', { p: () => ({ id: w.groupAE }), body: () => ({ memberIds: [w.b.userId] }), why: 'b không phải bạn của a' }),
  deny('PUT /v1/chat/groups/:id/title', { p: () => ({ id: w.group }), body: () => ({ title: 'doi ten' }), owner: ['b', 204] }),
  deny('PUT /v1/chat/groups/:id/members/:userId/role', { p: () => ({ id: w.group, userId: w.c.userId }), body: () => ({ role: 'admin' }), owner: ['b', 204] }),
  // chủ nhóm này không có quyền gì với thành viên nhóm khác
  deny('PUT /v1/chat/groups/:id/members/:userId/role', { p: () => ({ id: w.groupAE, userId: w.c.userId }), body: () => ({ role: 'member' }) }),
  deny('POST /v1/chat/groups/:id/leave', { p: () => ({ id: w.group }), body: () => ({}) }),
  deny('DELETE /v1/chat/groups/:id/members/:userId', { p: () => ({ id: w.groupAE, userId: w.c.userId }) }),
  deny('DELETE /v1/chat/groups/:id/members/:userId', { p: () => ({ id: w.group, userId: w.c.userId }), owner: ['b', 204] }),
  deny('DELETE /v1/chat/groups/:id', { p: () => ({ id: w.group }), owner: ['b', 204] }),

  // ===== thông báo đẩy: luôn 204 để không lộ token của ai, nhưng không xóa =====
  { route: 'DELETE /v1/chat/push-tokens/:token', status: 204, p: () => ({ token: w.token }), owner: ['b', 204] },
  { route: 'POST /v1/chat/push-tokens', status: 204, may: () => ['push_tokens '], why: 'chủ đích (push/tokens.ts): token là bí mật của máy, ai trình được thì máy đổi sang tài khoản đó',
    prep: async () => ok(await send(w.b, 'POST', '/v1/chat/push-tokens', pushBody(w.token, w.consent))), body: () => pushBody(w.token, randomUUID()) },
  { route: 'DELETE /v1/chat/push-consents/:consentId', status: 204,
    prep: async () => ok(await send(w.b, 'POST', '/v1/chat/push-tokens', pushBody(w.token, w.consent))), p: () => ({ consentId: w.consent }), owner: ['b', 204] },
  own('GET /v1/push/preferences', 200),
  { route: 'PUT /v1/push/announcements', status: 204, may: () => ['push_tokens '], why: 'tắt opt-in chỉ đụng thiết bị của chính mình; không lộ token người khác',
    body: () => ({ optIn: false, consentId: w.consent }) },
  { route: 'DELETE /v1/push/announcements/:consentId', status: 204,
    prep: async () => {
      await db.insert(schema.pushTokens).values({
        userId: w.b.userId, token: 'a'.repeat(28) + '99', platform: 'android', appBuild: 1, locale: 'vi',
        announcementsOptIn: true, announcementsConsentId: w.consent
      });
    },
    p: () => ({ consentId: w.consent }), owner: ['b', 204] },

  // ===== hủy quan hệ =====
  deny('POST /v1/friends/requests/:id/accept', { p: () => ({ id: w.request }) }),
  deny('POST /v1/friends/requests/:id/decline', { p: () => ({ id: w.request }), owner: ['b', 200] }),
  // chỉ người gửi rút được: lời mời mới của d, vì lời mời trước b vừa từ chối
  deny('DELETE /v1/friends/requests/:id', {
    prep: async () => { w.request = ok(await send(w.d, 'POST', '/v1/friends/requests', { handle: w.b.handle })).requestId; },
    p: () => ({ id: w.request }), owner: ['d', 200] }),
  deny('DELETE /v1/friends/:id', { p: () => ({ id: w.bc }), owner: ['b', 200] }),
  deny('POST /v1/friends/suggestions/:id/invite', { prep: () => suggestedToC('Dung Bi Mat'), p: () => ({ id: w.suggestion }), owner: ['c', 200] }),
  deny('DELETE /v1/friends/suggestions/:id', { prep: () => suggestedToC('Em Ban An'), p: () => ({ id: w.suggestion }), owner: ['c', 200] }),
  { route: 'POST /v1/friends/requests', status: 200, links: true, why: 'gửi lời mời là quyền của mọi người; b tự quyết', body: () => ({ handle: w.b.handle }) },
  { route: 'PUT /v1/chat/blocks/:userId', status: 200, links: true, why: 'chặn chỉ ghi danh sách của a', p: () => ({ userId: w.b.userId }) },
  { route: 'DELETE /v1/chat/blocks/:userId', status: 200, prep: async () => ok(await send(w.b, 'PUT', `/v1/chat/blocks/${w.d.userId}`)),
    why: 'chỉ gỡ khỏi danh sách của a, không gỡ của b', p: () => ({ userId: w.d.userId }), owner: ['b', 200] },

  // ===== tài khoản =====
  own('POST /v1/me/identities/google', 503, { body: () => ({ idToken: 'x'.repeat(30), nonce: 'n'.repeat(20) }), why: 'quyền là token do Google ký (auth-google.test.mjs); test không cấu hình Google' }),
  own('POST /v1/me/email/start', 401, { body: () => ({ email: 'an@example.com', currentPassword: 'sai-mat-khau' }) }),
  // email b đang chờ xác minh: a xin mã được, nhưng mã của b vẫn còn (ca kế: b dùng mã đó)
  own('POST /v1/me/email/start', 202, { body: () => ({ email: w.email, currentPassword: PASSWORD }) }),
  { route: 'POST /v1/me/email/verify', status: 400, why: 'mã gửi cho b', body: () => ({ email: w.email, code: w.code }), owner: ['b', 200] },
  deny('DELETE /v1/me/identities/:id', {
    prep: async () => {
      const i = schema.identities;
      [{ id: w.identity }] = await db.select({ id: i.id }).from(i).where(and(eq(i.userId, w.b.userId), eq(i.provider, 'email')));
    },
    p: () => ({ id: w.identity }), owner: ['b', 200] }),
  { route: 'POST /v1/me/merge', status: 409, as: 'h', why: 'vé gộp cấp cho khách g', body: () => ({ mergeTicket: w.ticket, strategy: 'merge' }), owner: ['g', 200] },
  own('POST /v1/me/backup-code', 200, { body: () => ({ currentPassword: PASSWORD }) }),
  // đổi mật khẩu thu hồi mọi phiên cũ; các ca sau tiếp tục bằng token mới trả về
  own('POST /v1/me/password', 200, {
    body: () => ({ currentPassword: PASSWORD, newPassword: 'bun-bo-hue-cay-77' }),
    check: (r) => { w.a.headers = { authorization: `Bearer ${r.accessToken}` }; }
  }),
  own('POST /v1/me/restore', 200, { body: () => ({}) }),
  // cuối cùng: a xóa tài khoản, không kéo theo gì của người khác; chỉ quyền trưởng nhóm của a chuyển cho e
  own('DELETE /v1/me', 200, { body: () => ({ mode: 'now' }), may: () => [`conversation_members {"conversation_id":"${w.groupAE}","user_id":"${w.e.userId}"`],
    proof: async () => {
      const m = schema.conversationMembers;
      const rows = await db.select().from(m).where(eq(m.conversationId, w.groupAE));
      assert.deepEqual(rows.filter((x) => !x.leftAt).map((x) => [x.userId, x.role]), [[w.e.userId, 'owner']]);
    } })
];

/** Đọc cây route của find-my-way: mỗi cấp thụt 4 ký tự, đoạn con nối thẳng vào đoạn cha */
function listRoutes() {
  const out = [];
  const stack = [];
  for (const line of app.printRoutes({ commonPrefix: false }).split('\n')) {
    const m = /^((?:│ {3}| {4})*)[├└]── (\S+)(?: \(([^)]+)\))?$/.exec(line);
    if (!m) continue;
    const depth = m[1].length / 4;
    stack.length = depth;
    stack.push(m[2]);
    for (const method of (m[3] ?? '').split(', ')) if (method && method !== 'HEAD' && method !== 'OPTIONS') out.push(`${method} ${stack.join('')}`);
  }
  return out;
}
const fill = (route, p = {}) => {
  const [method, path] = route.split(' ');
  return [method, path.replace(/:(\w+)/g, (_, k) => encodeURIComponent(p[k] ?? randomUUID()))];
};

before(async () => {
  app = await makeApp({ ...ENV, BLOB_DIR: root }, {
    db: dbp, mail, llm: null, vision: null, identity: null,
    live: { name: 'test', mint: async () => ({ token: 'khoa-tam', model: 'm', url: 'wss://live.invalid/' }) },
    stt: { name: 'test', transcribe: async () => ({ text: transcript || 'xin chào', confidence: 1 }) },
    push: { provider: { name: 'test', send: async () => ({ invalid: [] }) } }
  });
  await app.ready();
  db = await dbp.get();
  await seedAndPublish(db, new FsBlobStore(root));
  routes = listRoutes();
  await seed();
});
after(async () => {
  await app?.close();
  await dbp.close();
  rmSync(root, { recursive: true, force: true });
});

test('mọi route của người học đều có ca kiểm hoặc được khai là công khai', () => {
  const v1 = routes.filter((r) => !r.includes(' /admin/v1/'));
  assert.ok(v1.length > 100, `chỉ đọc được ${v1.length} route: định dạng printRoutes đã đổi?`);
  const covered = new Set([...CASES.map((c) => c.route), ...PUBLIC]);
  assert.deepEqual(v1.filter((r) => !covered.has(r)), [], 'route mới chưa có ca kiểm tách dữ liệu: thêm vào CASES');
  assert.deepEqual([...covered].filter((r) => !v1.includes(r)), [], 'ca kiểm trỏ tới route không còn');
});

test('không có token thì mọi route cần đăng nhập trả 401', async () => {
  for (const route of routes.filter((r) => !r.includes(' /admin/v1/') && !PUBLIC.has(r))) {
    assert.equal((await send(null, ...fill(route))).statusCode, 401, route);
  }
});

test('token người học không mở được route quản trị nào', async () => {
  const admin = routes.filter((r) => r.includes(' /admin/v1/') && !r.includes('/admin/v1/auth/'));
  assert.ok(admin.length > 20);
  for (const route of admin) {
    const r = await send(w.b, ...fill(route));
    // Chỉ 401/403: 400 nghĩa là yêu cầu đã lọt qua cổng quyền tới chỗ kiểm thân. /blob dùng chữ ký trong URL: thiếu thì 403
    assert.ok([401, 403].includes(r.statusCode), `${route}: ${r.statusCode}`);
  }
});

test('A không đọc, không sửa được dữ liệu của B trên từng route', async (t) => {
  // tin mới làm đổi last_seq của chính cuộc trò chuyện đó, dòng này không ghi ai gửi
  const ownConversations = [w.dmAE, w.groupAE].map((id) => `conversations {"id":"${id}"`);
  for (const [i, c] of CASES.entries()) {
    await t.test(`${i + 1}. ${c.route}${c.why ? ` (${c.why})` : ''}`, async () => {
      await c.prep?.();
      const [method, path] = fill(c.route, c.p?.());
      const f = c.form?.();
      const payload = f ? f.payload : await c.body?.();
      const request = (u) => send(u, method, path + (c.q ?? ''), payload, f?.headers);

      const actor = w[c.as ?? 'a'];
      // Tính theo từng ca: w.call đổi giữa chừng
      const theirs = [w.b, w.c, w.d, w.g].filter((u) => u !== actor).map((u) => u.userId)
        .concat(w.dm, w.group, w.bc, w.call, w.ended, w.live, w.xpRun, w.pairRun, w.round, w.message, w.attached, w.loose, w.feedback, w.request);
      const allowed = (row) => row.includes(actor.userId) || [...ownConversations, ...(c.may?.() ?? [])].some((p) => row.startsWith(p));

      const start = await dump();
      const r = await request(actor);
      const end = await dump();
      assert.ok([c.status].flat().includes(r.statusCode), `mã ${r.statusCode}: ${r.body}`);
      for (const s of c.as === 'c' ? [w.b.userId] : w.secrets) assert.ok(!r.body.includes(s), `phản hồi lộ "${s}": ${r.body}`);
      c.check?.(r.json());
      assert.deepEqual(minus(start, end).filter((row) => !allowed(row)), [], 'dữ liệu của người khác bị đổi hoặc xóa');
      if (!c.links) assert.deepEqual(minus(end, start).filter((row) => has(row, theirs)), [], 'có dòng mới gắn vào người khác');

      if (c.owner) {
        const [who, status, changes = method !== 'GET'] = c.owner;
        const o = await request(w[who]);
        assert.equal(o.statusCode, status, `người có quyền (${who}) nhận ${o.statusCode}: ${o.body}`);
        const last = changes && await dump();
        if (last) assert.ok(minus(last, end).length || minus(end, last).length, 'người có quyền gửi mà DB không đổi: ca này không chứng minh được gì');
      }
      await c.proof?.();
    });
  }
});
