import { randomUUID } from 'node:crypto';
import { and, count, eq, gte, inArray, isNotNull, lt, or } from 'drizzle-orm';
import { MAX_STREAK_PAIRS, type BeginRun, type FinishRun, type PairState, type ShareChoice } from '@vietlearning/contracts/api/diligence';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { isBlockedEitherWay, lockUsers, type Tx } from './blocks.js';
import { completeAnswers, gradingPlan, gradingPlanForHash } from './diligenceScore.js';
import { freshChatEligibility } from './eligibility.js';

const { friendships: friends, diligencePairs: pair, diligenceDays: days, diligenceRuns: runs, users } = schema;
type Friend = typeof friends.$inferSelect;
type Grant = typeof pair.$inferSelect;
const sentBy = (f: Friend, grant: Grant, user: string) => (f.userA === user) === grant.invitedByA;
const canWithdraw = (f: Friend, grant: Grant, user: string) => Boolean(grant.acceptedAt) || sentBy(f, grant, user);
const withdrawalScope = (user: string) => or(isNotNull(pair.acceptedAt),
  and(eq(friends.userA, user), eq(pair.invitedByA, true)),
  and(eq(friends.userB, user), eq(pair.invitedByA, false))
);
const unavailable = () => new GatewayError(404, 'diligence_unavailable');
const stale = () => new GatewayError(409, 'diligence_changed');
const DAY = 86_400_000;
const TTL = 30 * 60_000;
const date = (time: Date) => new Date(+time + 7 * 3_600_000).toISOString().slice(0, 10);
const sinceDay = (d: Date) => date(new Date(+d - 89 * DAY));
const mine = (user: string) => or(eq(friends.userA, user), eq(friends.userB, user));
const peer = (f: Friend, user: string) => f.userA === user ? f.userB : f.userA;
const pairInfo = (tx: Tx, user: string, id: string) =>
  tx.select().from(friends).where(and(eq(friends.id, id), mine(user)));
const activeFor = (tx: Db | Tx, user: string) =>
  tx.select({ f: friends, p: pair }).from(pair).innerJoin(friends, eq(pair.friendshipId, friends.id))
    .where(and(mine(user), isNotNull(pair.acceptedAt)));
const participation = (db: Db | Tx, user: string) =>
  db.select({ id: pair.friendshipId }).from(pair).innerJoin(friends, eq(pair.friendshipId, friends.id)).where(mine(user));

export async function purgeDiligence(db: Db, now: Date) {
  await db.transaction(async tx => {
    await tx.delete(runs).where(lt(runs.openedAt, new Date(+now - TTL)));
    await tx.delete(days).where(lt(days.date, sinceDay(now)));
  });
}
export async function hasDiligencePair(db: Db, user: string) {
  // Hints can mount the withdrawal UI even in a build which has the feature off.
  return (await db.select({ id: pair.friendshipId }).from(pair).innerJoin(friends, eq(pair.friendshipId, friends.id))
    .where(and(mine(user), withdrawalScope(user))).limit(1)).length > 0;
}
/** Chờ xóa là rút quyền, không phục hồi tự động khi tài khoản được khôi phục. */
export async function removeDiligenceFor(tx: Tx, user: string) {
  const pairs = await participation(tx, user);
  if (pairs.length) await tx.delete(pair).where(inArray(pair.friendshipId, pairs.map(x => x.id)));
  await tx.delete(runs).where(eq(runs.userId, user));
}

async function eligible(db: Db | Tx, f: Friend, now: Date) {
  return (await freshChatEligibility(db, f.userA, now)).ok &&
    (await freshChatEligibility(db, f.userB, now)).ok &&
    !await isBlockedEitherWay(db, f.userA, f.userB);
}
async function withFriend<T>(db: Db, user: string, id: string, work: (tx: Tx, f: Friend) => Promise<T>) {
  return db.transaction(async tx => {
    const [pending] = await pairInfo(tx, user, id);
    if (!pending) return null;
    await lockUsers(tx, pending.userA, pending.userB);
    const [f] = await pairInfo(tx, user, id).for('share');
    if (!f || f.userA !== pending.userA || f.userB !== pending.userB) return null;
    return work(tx, f);
  });
}
async function pairState(tx: Tx, user: string, f: Friend, now: Date, enabled: boolean): Promise<PairState> {
  const [row] = await tx.select().from(pair).where(eq(pair.friendshipId, f.id));
  if (!enabled || !await eligible(tx, f, now))
    return row && canWithdraw(f, row, user) ? { mode: 'closed', revision: row.revision } : null;
  if (!row) return { mode: 'empty' };
  const isA = f.userA === user;
  if (!row.acceptedAt) return { mode: sentBy(f, row, user) ? 'outgoing' : 'incoming', revision: row.revision };
  const today = date(now);
  const [rowToday] = await tx.select().from(days).where(and(eq(days.revision, row.revision), eq(days.date, today)));
  const yesterday = date(new Date(+now - DAY));
  const current = row.lastSharedDay === today || row.lastSharedDay === yesterday ? row.sharedDays : 0;
  return {
    mode: 'active', revision: row.revision, days: current,
    selfToday: Boolean(isA ? rowToday?.aDone : rowToday?.bDone),
    peerToday: Boolean(isA ? rowToday?.bDone : rowToday?.aDone)
  };
}
export function readPair(db: Db, user: string, id: string, clock: () => Date, enabled: boolean) {
  return withFriend(db, user, id, (tx, f) => pairState(tx, user, f, clock(), enabled));
}
export async function chooseSharing(db: Db, user: string, body: ShareChoice, clock: () => Date, enabled: boolean) {
  const result = await withFriend(db, user, body.friendshipId, async (tx, f) => {
    const now = clock();
    const [row] = await tx.select().from(pair).where(eq(pair.friendshipId, f.id));
    const open = enabled && await eligible(tx, f, now);
    // A closed incoming invitation looks exactly like no grant, even on repeated End.
    // Never validate a revision the caller cannot see in this mode.
    if (body.action === 'end' && (!row || (!open && !canWithdraw(f, row, user))))
      return { state: open ? { mode: 'empty' as const } : null };
    if (body.action !== 'end' && !open) throw unavailable();
    if ((row?.revision ?? null) !== body.revision) throw stale();
    const isA = user === f.userA;
    if (body.action === 'end') {
      await tx.delete(pair).where(eq(pair.friendshipId, f.id)); // cascade xóa ngày và trạng thái cả hai bên
    } else {
      if (body.action === 'invite') {
        if (row) throw stale();
        // Giới hạn lời mời đang chờ do mình gửi cùng các chuỗi đang hoạt động.
        const countMine = await tx.select({ n: count() }).from(pair).innerJoin(friends, eq(pair.friendshipId, friends.id)).where(and(
          mine(user), withdrawalScope(user)
        ));
        if (countMine[0]!.n >= MAX_STREAK_PAIRS) throw new GatewayError(409, 'diligence_pair_limit');
        await tx.insert(pair).values({ friendshipId: f.id, invitedByA: isA, revision: randomUUID(), createdAt: now });
      } else {
        if (!row || row.acceptedAt || row.invitedByA === isA) throw stale();
        // Cả hai hàng người dùng đã khóa chung thứ tự, kể cả hai nơi Accept vào cùng lúc.
        if ((await activeFor(tx, f.userA)).length >= MAX_STREAK_PAIRS || (await activeFor(tx, f.userB)).length >= MAX_STREAK_PAIRS)
          throw new GatewayError(409, 'diligence_pair_limit');
        await tx.update(pair).set({ acceptedAt: now, revision: randomUUID() }).where(eq(pair.friendshipId, f.id));
      }
    }
    return { state: await pairState(tx, user, f, now, enabled) };
  });
  if (!result) throw unavailable();
  return result.state;
}

export async function readyFor(db: Db, user: string, now: Date, enabled: boolean, list = false) {
  const incomingIds: string[] = [], pairIds: string[] = [];
  const canShare = enabled && (await freshChatEligibility(db, user, now)).ok;
  if (!canShare && !list) return { active: false, incomingIds };
  const rows = await db.select({ f: friends, p: pair }).from(pair)
    .innerJoin(friends, eq(pair.friendshipId, friends.id)).where(mine(user));
  let active = false;
  for (const { f, p } of rows) {
    const sentByMe = sentBy(f, p, user);
    // Đang tắt/thiếu điều kiện: chỉ liệt kê cặp mình từng đồng ý hoặc mời, để còn rút được.
    // Không gửi tên, trạng thái/ngày học hoặc lời mời tới chưa đồng ý trong chế độ này.
    if (list && canWithdraw(f, p, user) && !await isBlockedEitherWay(db, f.userA, f.userB)) pairIds.push(f.id);
    if (canShare && (p.acceptedAt ? p.acceptedAt <= now : !sentByMe) && await eligible(db, f, now)) {
      if (p.acceptedAt) active = true;
      else incomingIds.push(f.id);
    }
  }
  return { active, incomingIds, ...(list ? { pairIds } : {}) };
}
export function beginRun(db: Db, user: string, body: BeginRun, clock: () => Date) {
  return db.transaction(async tx => {
    await lockUsers(tx, user, user);
    const now = clock();
    if (!(await freshChatEligibility(tx, user, now)).ok) return null;
    const revisions = [];
    for (const row of await activeFor(tx, user))
      if (row.p.acceptedAt! <= now && await eligible(tx, row.f, now)) revisions.push(row.p.revision);
    if (!revisions.length) return null;
    const [used] = await tx.select({ n: count() }).from(runs).where(and(eq(runs.userId, user), gte(runs.openedAt, new Date(+now - TTL))));
    if ((used?.n ?? 0) >= 16) throw new GatewayError(429, 'diligence_daily_limit');
    const plan = await gradingPlanForHash(tx, body.target, body.dialect, body.contentHash, now);
    if (!plan) return null;
    const [run] = await tx.insert(runs).values({
      userId: user, revisions, target: body.target, dialect: body.dialect, version: plan.version, openedAt: now
    }).returning({ run: runs.id });
    return run!;
  });
}

export function finishRun(db: Db, user: string, body: FinishRun, clock: () => Date) {
  return db.transaction(async tx => {
    const filter = and(eq(runs.id, body.run), eq(runs.userId, user));
    const [candidate] = await tx.select().from(runs).where(filter);
    if (!candidate) throw unavailable();
    const relevant = (await activeFor(tx, user)).filter(row => candidate.revisions.includes(row.p.revision));
    const owners = [...new Set([user, ...relevant.map(row => peer(row.f, user))])];
    await tx.select({ id: users.id }).from(users).where(inArray(users.id, owners)).orderBy(users.id).for('no key update');
    const now = clock();
    const [run] = await tx.select().from(runs).where(filter).for('update');
    if (!run || !(await freshChatEligibility(tx, user, now)).ok) throw unavailable();
    if (run.recorded !== null) return { recorded: run.recorded };
    if (run.openedAt > now || +now - +run.openedAt >= TTL) throw stale();
    const plan = await gradingPlan(tx, run.target, run.dialect, now, run.version);
    if (!plan || plan.version !== run.version) throw stale();
    if (!completeAnswers(plan.questions, body.answers)) throw new GatewayError(400, 'diligence_invalid_answers');
    let recorded = false;
    for (const row of relevant) {
      const [f] = await pairInfo(tx, user, row.f.id).for('share');
      const [grant] = await tx.select().from(pair).where(eq(pair.friendshipId, row.f.id));
      if (!f || f.userA !== row.f.userA || f.userB !== row.f.userB || grant?.revision !== row.p.revision ||
          !grant.acceptedAt || grant.acceptedAt > run.openedAt || !await eligible(tx, f, now)) continue;
      const sides = f.userA === user ? { aDone: true } : { bDone: true };
      const day = date(now);
      const [marked] = await tx.insert(days).values({ revision: grant.revision, date: day, ...sides })
        .onConflictDoUpdate({ target: [days.revision, days.date], set: sides }).returning();
      // Khóa theo cả hai người trước khi tới đây: chỉ lượt thứ hai của NGÀY MỚI tăng đúng một.
      if (marked?.aDone && marked.bDone && (!grant.lastSharedDay || grant.lastSharedDay < day)) {
        const count = grant.lastSharedDay === date(new Date(+now - DAY)) ? grant.sharedDays + 1 : 1;
        await tx.update(pair).set({ lastSharedDay: day, sharedDays: count }).where(eq(pair.revision, grant.revision));
      }
      recorded = true;
    }
    await tx.update(runs).set({ completedAt: now, recorded, revisions: [] }).where(filter);
    return { recorded };
  });
}
export function diligenceAvatarOwner(db: Db, user: string, id: string, side: 'self' | 'peer', clock: () => Date) {
  return withFriend(db, user, id, async (tx, f) => {
    const [row] = await tx.select().from(pair).where(eq(pair.friendshipId, f.id));
    return row?.acceptedAt && await eligible(tx, f, clock()) ? side === 'self' ? user : peer(f, user) : null;
  });
}
