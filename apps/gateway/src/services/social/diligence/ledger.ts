import { randomUUID } from 'node:crypto';
import { and, eq, gte, isNotNull, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { schema, type Db } from '../../../db/client.js';
import { streakFrom } from '../../learner/repo.js';
import { isBlockedEitherWay, lockUsers, type Tx } from '../blocks.js';
import { freshChatEligibility } from '../eligibility.js';
import { weekStartOf } from '../friends.js';
import { attempts, grants, type Attempt } from './schema.js';
import { grade, pin } from './questions.js';

const POLICY = 'lesson-v1';
const consent = z.object({ policy: z.literal(POLICY), participate: z.literal(true) }).strict();
const id = z.string().uuid().refine(value => value === value.toLowerCase());
const start = z.object({ lessonId: z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/), grantId: id, requestId: id }).strict();
const response = z.object({
  session: id, step: z.number().int().min(0).max(95),
  answer: z.union([z.number().int().min(0).max(3), z.array(z.number().int().min(0).max(31)).min(1).max(32)])
}).strict();
const vnDay = (at: Date) => new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
const unavailable = (): never => { throw Error('unavailable'); };
const invalid = (): never => { throw Error('invalid'); };

/** Bản quy tắc lesson-v1, đối chiếu packages/state/src/gamification.ts::lessonXp.
 * Đây chỉ là XP bài đã chấm, không thay XP cá nhân và không cấp thêm XP qua đồng bộ. */
export function confirmedXp(total: number, firstRight: number): number {
  if (total <= 0) return 0;
  const accuracy = Math.max(0, Math.min(1, firstRight / total));
  return 10 + Math.round(10 * accuracy) + (accuracy === 1 ? 5 : 0);
}

function view(s: Attempt, now: Date) {
  const base = { session: s.id, step: s.cursor, release: s.release };
  if (s.completedAt) {
    return { ...base, total: s.total, firstTryCorrect: s.firstRight, verifiedLessonXp: confirmedXp(s.total, s.firstRight) };
  }
  if (!s.plan || now >= s.expiresAt) return unavailable();
  const { kind, prompt, options } = s.plan.questions[s.plan.steps[s.cursor]];
  return { ...base, question: { kind, prompt, options } };
}

async function current(tx: Tx, actor: string, now: Date) {
  if (!(await freshChatEligibility(tx, actor, now)).ok) return unavailable();
  const [grant] = await tx.select().from(grants).where(eq(grants.userId, actor));
  if (!grant || grant.policy !== POLICY || grant.grantedAt > now) return unavailable();
  return grant;
}

async function summary(tx: Tx, grantId: string, since: Date, now: Date) {
  const rows = await tx.select({ at: attempts.completedAt, total: attempts.total, right: attempts.firstRight })
    .from(attempts).where(and(eq(attempts.grantId, grantId), gte(attempts.openedAt, since), lte(attempts.completedAt, now)))
    .limit(10_001);
  if (rows.length > 10_000) return unavailable(); // không cắt chuỗi để trả kết quả không đủ
  const days = new Set<string>();
  const today = vnDay(now);
  const monday = weekStartOf(today);
  let verifiedLessonXp = 0;
  for (const row of rows) {
    if (!row.at) continue;
    const day = vnDay(row.at);
    days.add(day);
    if (day >= monday) verifiedLessonXp += confirmedXp(row.total, row.right);
  }
  return { verifiedLessonXp, verifiedLessonDays: streakFrom(days, today) };
}

/** Thử nghiệm cô lập, không có route. actor lấy từ xác thực của Gateway, không phải phần thân yêu cầu.
 * Mọi thay đổi và đọc cặp đều khóa user trước, cùng thứ tự với kết bạn/chặn. */
export class DiligenceLedger {
  constructor(private readonly db: Db, private readonly opts: { enabled?: boolean; clock?: () => Date } = {}) {}

  private now() {
    return this.opts.clock?.() ?? new Date();
  }

  private withActor<T>(actor: string, run: (tx: Tx, now: Date) => Promise<T>) {
    if (this.opts.enabled !== true || !id.safeParse(actor).success) return unavailable();
    return this.db.transaction(async tx => {
      await lockUsers(tx, actor, actor);
      return run(tx, this.now());
    });
  }

  async optIn(actor: string, input: unknown) {
    if (!consent.safeParse(input).success) return invalid();
    return this.withActor(actor, async (tx, now) => {
      if (!(await freshChatEligibility(tx, actor, now)).ok) return unavailable();
      const [grant] = await tx.select().from(grants).where(eq(grants.userId, actor));
      if (grant) return grant.policy === POLICY ? grant.id : unavailable();
      const grantId = randomUUID();
      await tx.insert(grants).values({ id: grantId, userId: actor, policy: POLICY, grantedAt: now });
      return grantId;
    });
  }

  async withdraw(actor: string) {
    if (!id.safeParse(actor).success) return invalid();
    await this.db.transaction(async tx => {
      await lockUsers(tx, actor, actor);
      await tx.delete(grants).where(eq(grants.userId, actor)); // FK dọn cả lượt đã hoàn tất và đang chờ
    });
  }

  async open(actor: string, input: unknown) {
    const p = start.safeParse(input);
    if (!p.success) return invalid();
    const { grantId, lessonId, requestId } = p.data;
    return this.withActor(actor, async (tx, now) => {
      if ((await current(tx, actor, now)).id !== grantId) return unavailable();
      const mine = eq(attempts.grantId, grantId);
      const [found] = await tx.select().from(attempts).where(and(mine, eq(attempts.requestId, requestId)));
      if (found) return found.lesson === lessonId ? view(found, now) : unavailable();

      // Hết hạn: bỏ khóa/đề nhưng giữ mã yêu cầu để gói cũ không mở lượt mới.
      await tx.update(attempts).set({ plan: null }).where(and(mine, isNotNull(attempts.plan), lte(attempts.expiresAt, now)));
      const midnight = new Date(vnDay(now) + 'T00:00:00+07:00');
      const recent = await tx.select({ completed: attempts.completedAt, expires: attempts.expiresAt })
        .from(attempts).where(and(mine, or(gte(attempts.openedAt, midnight), isNotNull(attempts.plan)))).limit(32);
      if (recent.length >= 32 || recent.some(s => !s.completed && s.expires > now)) return unavailable();

      const pinned = await pin(tx, lessonId, now);
      const [created] = await tx.insert(attempts).values({
        id: randomUUID(), grantId, requestId, lesson: lessonId, ...pinned,
        openedAt: now, expiresAt: new Date(now.getTime() + 30 * 60_000), total: pinned.plan.questions.length
      }).returning();
      return view(created, now);
    });
  }

  async answer(actor: string, input: unknown) {
    const p = response.safeParse(input);
    if (!p.success) return invalid();
    const { session, step, answer } = p.data;
    return this.withActor(actor, async (tx, now) => {
      const grant = await current(tx, actor, now);
      const [s] = await tx.select().from(attempts)
        .where(and(eq(attempts.id, session), eq(attempts.grantId, grant.id))).for('update');
      if (!s || now < s.openedAt) return unavailable();
      if (step > s.cursor) return invalid();
      if (s.completedAt || step < s.cursor) return view(s, now);
      if (!s.plan || now >= s.expiresAt) return unavailable();
      const { questions, steps } = s.plan;
      const slot = steps[step];
      const correct = grade(questions[slot], answer);
      // Câu lặp luôn nối sau toàn bộ lượt đầu, không thể thay đổi điểm lần đầu.
      const firstRight = s.firstRight + Number(step < s.total && correct);
      if (!correct && steps.filter(i => i === slot).length < 3) steps.push(slot);
      const cursor = step + 1;
      const done = cursor === steps.length;
      const [next] = await tx.update(attempts).set({
        cursor, firstRight, completedAt: done ? now : null, plan: done ? null : s.plan
      }).where(eq(attempts.id, s.id)).returning();
      return view(next, now);
    });
  }

  async compare(actor: string, friendshipId: string) {
    if (this.opts.enabled !== true || !id.safeParse(actor).success || !id.safeParse(friendshipId).success) return unavailable();
    const f = schema.friendships;
    const membership = and(eq(f.id, friendshipId), or(eq(f.userA, actor), eq(f.userB, actor)));
    return this.db.transaction(async tx => {
      const [initial] = await tx.select().from(f).where(membership);
      if (!initial) return unavailable();
      const peer = initial.userA === actor ? initial.userB : initial.userA;
      await lockUsers(tx, actor, peer);
      const [live] = await tx.select().from(f).where(and(membership, eq(f.userA, initial.userA), eq(f.userB, initial.userB))).for('update');
      if (!live || actor === peer || await isBlockedEitherWay(tx, actor, peer)) return unavailable();
      const now = this.now();
      const a = await current(tx, actor, now);
      const b = await current(tx, peer, now);
      const since = new Date(Math.max(live.createdAt.getTime(), a.grantedAt.getTime(), b.grantedAt.getTime()));
      return { self: await summary(tx, a.id, since, now), peer: await summary(tx, b.id, since, now) };
    });
  }
}
