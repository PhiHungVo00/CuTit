import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as pathJoin } from 'node:path';
import { desc, eq, sql } from 'drizzle-orm';
import { BUNDLED, setContentSource } from '@vietlearning/content';
import { testDbProvider } from './helpers.mjs';
import { attempts } from '../dist/services/social/diligence/schema.js';
import { schema } from '../dist/db/client.js';
import { FsBlobStore } from '../dist/services/blob/fsBlobStore.js';
import { seedAndPublish } from '../dist/services/content/bootstrap.js';
import { DiligenceLedger, confirmedXp } from '../dist/services/social/diligence/ledger.js';

const provider = testDbProvider();
const dir = mkdtempSync(pathJoin(tmpdir(), 'cutit-diligence-'));
let db, ledger, now, release;
const clock = () => new Date(now);
const change = { policy: 'lesson-v1', participate: true };
const day = 86400000;
const MON = Date.parse('2026-12-13T17:00:00.000Z');
const lessonId = 'u1l1';
const { users, socialProfiles, chatRestrictions, contentReleases, friendships } = schema;
const person = async (fields = {}, handle = true) => {
  const id = randomUUID();
  await db.insert(users).values({ id, isGuest: false, isAdult: true, ageDeclaredAt: fields.isAdult === null ? null : clock(), ...fields });
  await db.insert(socialProfiles).values({ userId: id, displayName: 'Mai', handle: handle ? 'm' + id.replaceAll('-', '').slice(0, 10) : null });
  return id;
};
const join = (actor) => ledger.optIn(actor, change);
const proposal = (grantId) => ({ grantId, lessonId, requestId: randomUUID() });
async function pair(a, b) {
  const [userA, userB] = [a, b].sort();
  const [p] = await db.insert(friendships).values({ userA, userB, createdAt: clock() }).returning();
  return p.id;
}
const hidden = (p) => assert.rejects(p, /^Error: unavailable$/);
const invalid = (p) => assert.rejects(p, /^Error: invalid$/);
const dictionary = new Map(BUNDLED.words.filter(w => /^w[1-4]$/.test(w.id)).flatMap(w => [[w.vi, w.en], [w.en, w.vi]]));
function solve(s, wrong = false) {
  const { kind, prompt, options } = s.question;
  if (kind === 'build') {
    const order = ['Chào', 'chị', 'ạ'].map(token => options.indexOf(token));
    assert.ok(order.every(i => i >= 0));
    return wrong ? order.reverse() : order;
  }
  const index = options.indexOf(dictionary.get(prompt));
  assert.ok(index >= 0);
  return wrong ? (index + 1) % options.length : index;
}
const submit = (actor, s, answer = solve(s)) => ledger.answer(actor, { session: s.session, step: s.step, answer });
async function finish(actor, s, wrong = []) {
  let steps = 0;
  while (s.question) {
    assert.ok(++steps <= 24);
    s = await submit(actor, s, solve(s, wrong.includes(s.step)));
  }
  return s;
}
const receipt = async (user, grant) => finish(user, await ledger.open(user, proposal(grant)));
before(async () => {
  db = await provider.get();
  for (const statement of readFileSync(new URL('./fixtures/diligence-ledger.sql', import.meta.url), 'utf8')
    .replace(/^--.*$/gm, '').split(';').filter(x => x.trim())) await db.execute(sql.raw(statement));
  const seeded = await seedAndPublish(db, new FsBlobStore(dir), { now: new Date('2026-12-01T12:00:00Z') });
  assert.equal(seeded.version, 1);
  [release] = await db.select().from(contentReleases).orderBy(desc(contentReleases.version));
  now = MON;
  ledger = new DiligenceLedger(db, { enabled: true, clock });
});
after(async () => {
  setContentSource(BUNDLED);
  await provider.close();
  rmSync(dir, { recursive: true, force: true });
});

test('tắt mặc định, phải đồng ý riêng; không đọc điểm đồng bộ, không nhận XP, giờ, tài khoản hay đáp án tự chấm', async () => {
  const a = await person();
  assert.equal(confirmedXp(0, 0), 0);
  await hidden(new DiligenceLedger(db).optIn(a, change));
  await invalid(ledger.optIn(a, { participate: true }));
  await invalid(ledger.optIn(a, { ...change, policy: 'old' }));
  await hidden(ledger.open(a, proposal(randomUUID())));
  const grantId = await join(a);
  assert.equal(await join(a), grantId);
  const p = proposal(grantId);
  for (const extra of [{ xp: 9999 }, { userId: a }, { at: clock() }, { release: 1 }, { firstTryCorrect: 8 }, { source: 'sync' }])
    await invalid(ledger.open(a, { ...p, ...extra }));
  const s = await ledger.open(a, p);
  await invalid(ledger.answer(a, { session: s.session, step: 0, answer: 1, correct: true }));
  await invalid(submit(a, s, 4));
  await invalid(submit(a, s, [1, 1]));
  await invalid(ledger.answer(a, { session: s.session, step: 1, answer: 0 }));
  assert.deepEqual(await ledger.open(a, p), s);
});

test('không tạo đồng ý cho khách, trẻ, tuổi chưa rõ, thiếu handle, đang xóa hay bị hạn chế', async () => {
  for (const fields of [{ isGuest: true }, { isAdult: null }, { isAdult: false }, { deleteAt: clock() }])
    await hidden(join(await person(fields)));
  await hidden(join(await person({}, false)));
  const u = await person();
  await db.insert(chatRestrictions).values({ userId: u, kind: 'chat_ban', reason: 'QA' });
  await hidden(join(u));
});

test('đề phát hành thật 7 nghĩa + 1 ghép A8: không lộ khóa; lỗi lặp không tăng đúng lần đầu, không nhân đôi khi nộp đồng thời', async () => {
  const u = await person(), v = await person(), grant = await join(u);
  await join(v);
  const p = proposal(grant);
  const [first, again] = await Promise.all([ledger.open(u, p), ledger.open(u, p)]);
  assert.deepEqual(first, again);
  assert.deepEqual(Object.keys(first.question).sort(), ['kind', 'options', 'prompt']);
  await hidden(ledger.open(v, p));
  await hidden(submit(v, first));
  await hidden(ledger.open(u, proposal(grant)));
  let s = await submit(u, first, solve(first, true));
  assert.deepEqual(await submit(u, first), s); // không sửa đáp án đã ghi
  while (s.step < 6) s = await submit(u, s);
  assert.equal(s.question.kind, 'build');
  await invalid(submit(u, s, [0, 1, 1]));
  await invalid(submit(u, s, [0, 2]));
  s = await submit(u, s, solve(s, true));
  s = await submit(u, s);
  assert.equal(s.step, 8); // hai câu làm lại, không chốt non
  s = await submit(u, s);
  const [x, y] = await Promise.all([submit(u, s), submit(u, s)]);
  assert.deepEqual(x, y);
  assert.equal(x.total, 8);
  assert.equal(x.firstTryCorrect, 6);
  assert.equal(x.verifiedLessonXp, 18);
  assert.equal(x.release, 1);
  assert.deepEqual(await ledger.open(u, p), x);
  const rows = await db.select({ plan: attempts.plan, cursor: attempts.cursor }).from(attempts).where(eq(attempts.grantId, grant));
  assert.deepEqual(rows, [{ plan: null, cursor: 10 }]);
});

test('sai toàn bộ vẫn theo đúng công thức sau 2 lượt thử lại; học lại là phiên khác', async () => {
  const u = await person(), grant = await join(u);
  const s = await finish(u, await ledger.open(u, proposal(grant)), Array.from({length: 24}, (_, i) => i));
  assert.equal(s.firstTryCorrect, 0);
  assert.equal(s.verifiedLessonXp, 10);
  assert.equal(s.step, 24);
  const other = await receipt(u, grant);
  assert.notEqual(other.session, s.session);
  assert.equal(other.verifiedLessonXp, 25);
});

test('không tự chấm loại thiếu bằng chứng; phiên cũ giữ nguyên khi có phát hành mới, gói sai băm bị từ chối', async () => {
  const u = await person(), grant = await join(u);
  for (const lessonId of ['u0al1', 'u1l2', 'u1l5', 'none'])
    await hidden(ledger.open(u, { ...proposal(grant), lessonId }));
  const initial = await ledger.open(u, proposal(grant));
  const snapshot = structuredClone(release.snapshot);
  snapshot.words.find(w => w.id === 'w1').en = 'Not the original';
  await db.insert(contentReleases).values({ version: 2, publishedAt: clock(), snapshot, manifest: { ...release.manifest, publishedAt: clock().toISOString(), version: 2 } });
  try {
    const closed = await finish(u, initial);
    assert.equal(closed.release, 1);
    assert.equal(closed.verifiedLessonXp, 25);
    await hidden(ledger.open(u, proposal(grant)));
    // Cùng manifest phiên bản 2, phục hồi gói thật => mở được đề mới.
    await db.update(contentReleases).set({ snapshot: release.snapshot }).where(eq(contentReleases.version, 2));
    assert.equal((await ledger.open(u, proposal(grant))).release, 2);
  } finally { await db.delete(contentReleases).where(eq(contentReleases.version, 2)); }
});

test('riêng tư, ranh giới tuần VN, chuỗi không nhân đôi ngày, học lại vẫn tính; không có xếp hạng toàn hệ thống', async () => {
  now = MON - 1;
  const a = await person(), b = await person(), c = await person();
  const g = await join(a), pairId = await pair(a, b);
  await join(c);
  await hidden(ledger.compare(a, pairId));
  await join(b);
  await hidden(ledger.compare(c, pairId));
  await receipt(a, g);
  assert.deepEqual((await ledger.compare(a, pairId)).self, { verifiedLessonXp: 25, verifiedLessonDays: 1 });
  now++;
  assert.deepEqual((await ledger.compare(b, pairId)).peer, { verifiedLessonXp: 0, verifiedLessonDays: 1 });
  await receipt(a, g);
  await receipt(a, g);
  now += day;
  await receipt(a, g);
  const pairView = await ledger.compare(a, pairId);
  assert.deepEqual(pairView, { self: { verifiedLessonXp: 75, verifiedLessonDays: 3 }, peer: { verifiedLessonXp: 0, verifiedLessonDays: 0 } });
  now += 2 * day;
  assert.equal((await ledger.compare(a, pairId)).self.verifiedLessonDays, 0);
  now = MON;
});

test('chỉ từ mốc muộn hơn giữa hai lần bật và kết bạn; đổi quyền/chặn có hiệu lực ngay', async () => {
  now = MON;
  const a = await person(), b = await person(), g = await join(a);
  await receipt(a, g);
  now += 5;
  const id = await pair(a, b);
  await receipt(a, g);
  now += 5;
  await join(b);
  assert.equal((await ledger.compare(b, id)).peer.verifiedLessonXp, 0);
  await receipt(a, g);
  assert.equal((await ledger.compare(b, id)).peer.verifiedLessonXp, 25);
  await db.insert(schema.userBlocks).values({ blockerId: b, blockedId: a });
  await hidden(ledger.compare(a, id));
  await hidden(ledger.compare(b, id));
  await db.delete(schema.userBlocks).where(eq(schema.userBlocks.blockerId, b));
  await db.update(users).set({ deleteAt: clock() }).where(eq(users.id, b));
  await hidden(ledger.compare(a, id));
  await db.update(users).set({ deleteAt: null, isAdult: null, ageDeclaredAt: null }).where(eq(users.id, b));
  await hidden(ledger.compare(a, id));
  now = MON;
});

test('đang bị khóa vẫn rút đồng ý ngay cả khi dịch vụ tắt; không phục sinh điểm, phiên hay quyền cũ', async () => {
  const u = await person(), g = await join(u);
  await receipt(u, g);
  const s = await ledger.open(u, proposal(g));
  await db.insert(chatRestrictions).values({ userId: u, kind: 'chat_ban', reason: 'QA' });
  await hidden(submit(u, s));
  const off = new DiligenceLedger(db);
  await off.withdraw(u);
  await off.withdraw(u);
  const rows = grant => db.select({ id: attempts.id }).from(attempts).where(eq(attempts.grantId, grant));
  assert.deepEqual(await rows(g), []);
  await db.delete(chatRestrictions).where(eq(chatRestrictions.userId, u));
  const replacement = await join(u);
  assert.notEqual(g, replacement);
  await hidden(submit(u, s));
  await hidden(ledger.open(u, proposal(g)));
  await receipt(u, replacement);
  await db.delete(users).where(eq(users.id, u));
  assert.deepEqual(await rows(replacement), []);
});

test('chặn phiên hết hạn, giữ mã yêu cầu cũ không thể mở lại', async () => {
  now = MON;
  const u = await person(), g = await join(u), p = proposal(g);
  const s = await ledger.open(u, p);
  now += 30 * 60_000;
  await hidden(submit(u, s));
  await hidden(ledger.open(u, p));
  const next = await ledger.open(u, proposal(g));
  assert.notEqual(next.session, s.session);
  await hidden(submit(u, s));
  now = MON;
});

test('điểm, lịch học, bài hoàn tất tự đồng bộ không làm đổi kết quả; rút đồng ý không xóa tiến độ cá nhân', async () => {
  const a = await person(), b = await person(), pairId = await pair(a, b);
  const { dailyActivity: daily, lessonProgress: lessons } = schema;
  await db.insert(daily).values({ userId: a, day: '2026-12-14', seconds: 9999, xp: 9999, freezeUsed: true });
  await db.insert(lessons).values({ userId: a, lessonId, status: 'completed', bestScore: 100, completedAt: clock() });
  const personal = async () => [
    ...await db.select().from(daily).where(eq(daily.userId, a)),
    ...await db.select().from(lessons).where(eq(lessons.userId, a))
  ];
  const original = await personal();
  const grant = await join(a);
  await join(b);
  assert.deepEqual((await ledger.compare(b, pairId)).peer, { verifiedLessonXp: 0, verifiedLessonDays: 0 });
  await receipt(a, grant);
  assert.deepEqual((await ledger.compare(b, pairId)).peer, { verifiedLessonXp: 25, verifiedLessonDays: 1 });
  await ledger.withdraw(a);
  await hidden(ledger.compare(b, pairId));
  assert.deepEqual(await personal(), original);
});

test('đổi bạn hoặc ngừng chia sẻ trong lúc đang học không làm lộ lượt mở trước đó', async () => {
  const a = await person(), b = await person(), grant = await join(a);
  await join(b);
  let link = await pair(a, b);
  const first = await ledger.open(a, proposal(grant));
  await db.delete(friendships).where(eq(friendships.id, link));
  await hidden(ledger.compare(b, link));
  now++;
  link = await pair(a, b);
  await finish(a, first);
  assert.equal((await ledger.compare(b, link)).peer.verifiedLessonXp, 0);
  const second = await ledger.open(a, proposal(grant));
  await ledger.withdraw(b);
  now++;
  await join(b);
  await finish(a, second);
  assert.equal((await ledger.compare(b, link)).peer.verifiedLessonXp, 0);
  now = MON;
});

test('đồng thời hai mã yêu cầu khác nhau chỉ có một lượt; rút quyền đua với nộp cuối không để lại dữ liệu', async () => {
  const u = await person(), [g, same] = await Promise.all([join(u), join(u)]);
  assert.equal(g, same);
  const results = await Promise.allSettled([ledger.open(u, proposal(g)), ledger.open(u, proposal(g))]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.message, 'unavailable');
  let s = results.find(r => r.status === 'fulfilled').value;
  while (s.step < 7) s = await submit(u, s);
  const [last, revoke] = await Promise.allSettled([submit(u, s), ledger.withdraw(u)]);
  assert.equal(revoke.status, 'fulfilled');
  if (last.status === 'rejected') assert.equal(last.reason.message, 'unavailable');
  else assert.equal(last.value.verifiedLessonXp, 25);
  assert.deepEqual(await db.select().from(attempts).where(eq(attempts.grantId, g)), []);
  await hidden(submit(u, s));
});

test('tối đa 32 lần mở mỗi đợt đồng ý trong ngày VN; có thể học tiếp khi qua ngày mới', async () => {
  const a = await person(), g = await join(a);
  for (let i = 0; i < 32; ++i) {
    await ledger.open(a, proposal(g));
    now += 30 * 60_000;
  }
  await hidden(ledger.open(a, proposal(g)));
  now = MON + day;
  assert.equal((await ledger.open(a, proposal(g))).step, 0);
  now = MON;
});

test('hai người có XP bằng nhau vẫn giữ kết quả ngang nhau; không lấy chuỗi, tên hay ID để phá hòa', async () => {
  now = MON - 1;
  const a = await person(), b = await person(), link = await pair(a, b);
  const ga = await join(a), gb = await join(b);
  await receipt(b, gb); // tuần cũ
  now++;
  await receipt(a, ga);
  await receipt(b, gb);
  const x = await ledger.compare(a, link), y = await ledger.compare(b, link);
  assert.deepEqual(x, {
    self: { verifiedLessonXp: 25, verifiedLessonDays: 1 },
    peer: { verifiedLessonXp: 25, verifiedLessonDays: 2 }
  });
  assert.deepEqual(y, { self: x.peer, peer: x.self });
  await receipt(b, gb);
  await receipt(a, ga);
  assert.equal((await ledger.compare(a, link)).peer.verifiedLessonXp, 50);
  now += day;
  await receipt(a, ga);
  const z = await ledger.compare(a, link);
  assert.equal(z.self.verifiedLessonDays, z.peer.verifiedLessonDays);
  assert.notEqual(z.self.verifiedLessonXp, z.peer.verifiedLessonXp);
  now = MON;
});

test('tiếp tục được từ một instance khác, giờ hoàn tất do máy chủ quyết định; tắt thì không được đọc hay ghi', async () => {
  now = MON - 1;
  const a = await person(), b = await person(), link = await pair(a, b);
  const ga = await join(a);
  await join(b);
  const p = proposal(ga);
  const s = await ledger.open(a, p);
  const other = new DiligenceLedger(db, { enabled: true, clock });
  const disabled = new DiligenceLedger(db);
  await hidden(disabled.open(a, p));
  await hidden(disabled.answer(a, { session: s.session, step: 0, answer: solve(s) }));
  await hidden(disabled.compare(b, link));
  assert.equal(await other.optIn(a, change), ga);
  assert.deepEqual(await other.open(a, p), s);
  now++;
  const next = await other.answer(a, { session: s.session, step: 0, answer: solve(s) });
  const closed = await finish(a, next);
  assert.deepEqual(await other.open(a, p), closed);
  assert.deepEqual((await other.compare(b, link)).peer, { verifiedLessonXp: 25, verifiedLessonDays: 1 });
});

test('phạm vi v1: không bỏ câu chưa chấm được để cấp XP cho bài hỗn hợp hoặc nhập vai', async () => {
  const u = await person(), grantId = await join(u);
  const lessons = release.snapshot.course.units.flatMap(unit => unit.lessons);
  // Ghim 15 bài gốc. Thêm bài mới vào khóa học không thay đổi bộ kiểm này.
  const mixed = ['u1l2', 'u1l3', 'u1l4', 'u2l1', 'u2l2', 'u2l3', 'u2l4', 'u3l1', 'u3l2', 'u3l3', 'u3l4'];
  const roleplays = ['u1l5', 'u2l5', 'u3l5'];
  for (const lessonId of [...mixed, ...roleplays]) {
    const lesson = lessons.find(l => l.id === lessonId);
    assert.ok(lesson, lessonId);
    if (roleplays.includes(lessonId)) assert.ok(lesson.roleplay);
    else assert.ok(lesson.exercises.some(e => e.type === 'tone' || e.type === 'speak'));
    await hidden(ledger.open(u, { ...proposal(grantId), lessonId }));
  }
  assert.deepEqual(await db.select().from(attempts).where(eq(attempts.grantId, grantId)), []);
  assert.equal((await receipt(u, grantId)).verifiedLessonXp, 25);
});
