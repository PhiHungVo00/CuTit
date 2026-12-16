import { randomUUID } from 'node:crypto';
import { and, count, eq, gt, gte, isNull, lt, lte, or } from 'drizzle-orm';
import {
  DILIGENCE_POLICY, type BeginRun, type FinishRun, type ShareChoice, type ShareState
} from '@vietlearning/contracts/api/diligence';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { streakFrom } from '../learner/repo.js';
import { isBlockedEitherWay, lockUsers, type Tx } from './blocks.js';
import { gradingPlan, score } from './diligenceScore.js';
import { freshChatEligibility } from './eligibility.js';
import { weekStartOf } from './friends.js';

const { diligenceChoices: choices, diligenceRuns: runs, friendships } = schema;
const unavailable = () => new GatewayError(404, 'diligence_unavailable');
const stale = () => new GatewayError(409, 'diligence_changed');
const DAY = 86_400_000;
const TTL = 30 * 60_000;
const day = (d: Date) => new Date(+d + 7 * 3_600_000).toISOString().slice(0, 10);
const start = (key: string) => new Date(key + 'T00:00:00+07:00');
const cutoff = (now: Date) => start(day(new Date(+now - 89 * DAY)));

export async function purgeDiligence(db: Db, now: Date) {
  await db.delete(runs).where(or(
    and(isNull(runs.completedAt), lte(runs.openedAt, new Date(+now - TTL))),
    lt(runs.completedAt, cutoff(now))
  ));
}

async function read(db: Db, user: string) {
  const [row] = await db.select().from(choices).where(eq(choices.userId, user));
  return row;
}
export async function shareState(db: Db, user: string, now: Date, enabled: boolean): Promise<ShareState> {
  const row = await read(db, user);
  if (!enabled || (row?.grantedAt && row.policy !== DILIGENCE_POLICY) || !(await freshChatEligibility(db, user, now)).ok)
    return row?.grantedAt ? { mode: 'withdraw', revision: row.revision } : null;
  return { mode: row?.grantedAt ? 'on' : 'off', revision: row?.revision ?? null };
}

/** Khóa theo chủ tài khoản. Phiên/lệnh cũ không thể bật lại hoặc ghi tiếp sau khi rút đồng ý. */
export function chooseSharing(db: Db, user: string, body: ShareChoice, clock: () => Date, enabled: boolean) {
  return db.transaction(async tx => {
    await lockUsers(tx, user, user);
    const now = clock();
    const row = await read(tx, user);
    if (body.share && (!enabled || !(await freshChatEligibility(tx, user, now)).ok)) throw unavailable();
    if ((row?.revision ?? null) !== body.revision || Boolean(row?.grantedAt) === body.share) throw stale();
    if (row) await tx.delete(runs).where(eq(runs.grant, row.revision));
    const value = { revision: randomUUID(), policy: body.policy, grantedAt: body.share ? now : null };
    await tx.insert(choices).values({ userId: user, ...value }).onConflictDoUpdate({ target: choices.userId, set: value });
    return shareState(tx, user, now, enabled);
  });
}

async function active(db: Db, user: string, now: Date) {
  const c = await read(db, user);
  return c && c.grantedAt && c.grantedAt <= now && c.policy === DILIGENCE_POLICY &&
    (await freshChatEligibility(db, user, now)).ok ? { grant: c.revision, since: c.grantedAt } : null;
}

export function beginRun(db: Db, user: string, body: BeginRun, clock: () => Date) {
  return db.transaction(async tx => {
    await lockUsers(tx, user, user);
    const now = clock();
    const c = await active(tx, user, now);
    if (c?.grant !== body.revision) throw unavailable();
    const [used] = await tx.select({ n: count() }).from(runs)
      .where(and(eq(runs.grant, c.grant), gte(runs.openedAt, start(day(now)))));
    if ((used?.n ?? 0) >= 32) throw new GatewayError(429, 'diligence_daily_limit');
    const { kind, target, dialect } = body;
    const plan = await gradingPlan(tx, kind, target, dialect, now);
    if (!plan || plan.contentHash !== body.contentHash) return null;
    const [run] = await tx.insert(runs).values({
      kind, target, dialect, version: plan.version, grant: c.grant, openedAt: now
    }).returning({ run: runs.id });
    return run!;
  });
}

export function finishRun(db: Db, user: string, body: FinishRun, clock: () => Date) {
  return db.transaction(async tx => {
    await lockUsers(tx, user, user);
    const now = clock();
    const c = await active(tx, user, now);
    if (!c) throw unavailable();
    const [run] = await tx.select().from(runs).where(and(eq(runs.id, body.run), eq(runs.grant, c.grant))).for('update');
    if (!run) throw unavailable();
    if (run.xp !== null) return { xp: run.xp };
    if (run.openedAt > now || +now - +run.openedAt >= TTL) throw stale();
    const plan = await gradingPlan(tx, run.kind, run.target, run.dialect, now);
    if (!plan || plan.version !== run.version || (run.kind !== 'lesson' && run.kind !== 'test')) throw stale();
    const xp = score(run.kind, plan.questions, body.answers);
    if (xp === null) throw new GatewayError(400, 'diligence_invalid_answers');
    await tx.update(runs).set({ completedAt: now, xp }).where(eq(runs.id, run.id));
    return { xp };
  });
}

async function totals(db: Db, grant: string, since: Date, now: Date) {
  const today = day(now);
  const week = weekStartOf(today);
  const rows = await db.select({ at: runs.completedAt, xp: runs.xp }).from(runs).where(and(
    eq(runs.grant, grant), gt(runs.xp, 0), gte(runs.openedAt, since),
    gte(runs.completedAt, cutoff(now)), lte(runs.completedAt, now)
  ));
  const dates = new Set<string>();
  let xp = 0;
  for (const row of rows) {
    if (row.at && row.xp) {
      const date = day(row.at);
      dates.add(date);
      if (date >= week) xp += row.xp;
    }
  }
  return { xp, days: streakFrom(dates, today) };
}

/** Dùng cùng một phép kiểm cho hai số liệu và ảnh trên bảng; không trả lý do hoặc ID người dùng cho client. */
function withSharedPair<T>(db: Db, user: string, friendshipId: string, clock: () => Date,
  run: (tx: Tx, pair: { other: string; me: { grant: string }; them: { grant: string }; since: Date; now: Date }) => T) {
  return db.transaction(async tx => {
    const filter = and(eq(friendships.id, friendshipId), or(eq(friendships.userA, user), eq(friendships.userB, user)));
    const [pair] = await tx.select().from(friendships).where(filter);
    if (!pair) return null;
    await lockUsers(tx, pair.userA, pair.userB);
    const [current] = await tx.select().from(friendships).where(filter).for('share');
    if (!current || current.userA !== pair.userA || current.userB !== pair.userB) return null;
    const now = clock();
    const other = pair.userA === user ? pair.userB : pair.userA;
    const me = await active(tx, user, now);
    const them = await active(tx, other, now);
    if (!me || !them || await isBlockedEitherWay(tx, user, other)) return null;
    const since = new Date(Math.max(+me.since, +them.since, +pair.createdAt));
    return run(tx, { other, me, them, since, now });
  });
}

export function comparePair(db: Db, user: string, friendshipId: string, clock: () => Date) {
  return withSharedPair(db, user, friendshipId, clock, async (tx, { me, them, since, now }) =>
    ({ self: await totals(tx, me.grant, since, now), peer: await totals(tx, them.grant, since, now) }));
}

export function diligenceAvatarOwner(db: Db, user: string, friendshipId: string, side: 'self' | 'peer', clock: () => Date) {
  return withSharedPair(db, user, friendshipId, clock, (_tx, { other }) => side === 'self' ? user : other);
}
