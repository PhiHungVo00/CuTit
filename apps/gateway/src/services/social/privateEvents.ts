import { and, asc, count, desc, eq, gt, inArray, isNull, lte, ne, type SQLWrapper } from 'drizzle-orm';
import {
  EventRejectionReasonSchema, type AdminEvent, type AdminEventCancelResult, type AdminEventDeleteResult, type AdminManagedEvents, type EventAction,
  type EventDraft, type EventDraftUpdate, type EventTransition, type LearnerEvent
} from '@vietlearning/contracts/api/private-event';
import type { GatewayConfig } from '../../config.js';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { getRoles } from '../admin/roles.js';
import { chatEligibilityFields, classifyChatUser, freshChatEligibility } from './eligibility.js';
import { boardEntry, rankBoard, sharesEligibleGroup } from './eventGroups.js';
import { countCorrect, pinQuestions } from './friendChallenges.js';

const { privateEvents: events, privateEventEntries: entries, privateEventPreviews: previews, users, socialProfiles } = schema;
type Event = typeof events.$inferSelect;
type Entry = typeof entries.$inferSelect;
const DAY = 86_400_000;
const unavailable = () => new GatewayError(404, 'event_unavailable');
const stale = () => new GatewayError(409, 'event_changed');
const forbidden = () => new GatewayError(403, 'event_forbidden');
export const EVENT_REJECTION_AUDIT = 'event.reject';
const LEGACY_EVENT_REJECTION_AUDIT = 'content.reject';

/** Bật sự kiện khi đủ các cờ và khóa quản trị; người dùng tự xét nhóm hợp lệ khi đọc/thi. */
export function eventsEnabled(config: GatewayConfig): boolean {
  return Boolean(config.CHAT_ENABLED && config.PRIVATE_EVENTS_ENABLED && config.ADMIN_API_ENABLED &&
    config.ADMIN_MFA_KEY && config.ADMIN_JWT_SECRET);
}

const base = (e: Event) => ({
  id: e.id, title: e.title, version: e.version, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString()
});

export function forStaff(e: Event, userId: string, now: Date): AdminEvent {
  if (e.state === 'cancelled') throw unavailable();
  return {
    ...base(e), mine: userId === e.createdBy, questions: e.questions,
    state: e.state !== 'published' ? e.state : now < e.startsAt ? 'scheduled' : now < e.endsAt ? 'live' : 'finalized'
  };
}

function forManagedStaff(e: Event, userId: string, now: Date): AdminManagedEvents['events'][number] {
  return {
    ...base(e), mine: userId === e.createdBy, questions: e.questions,
    state: e.state === 'cancelled' ? 'cancelled' : e.state !== 'published' ? e.state : now < e.startsAt ? 'scheduled' : now < e.endsAt ? 'live' : 'finalized',
    participation: { registered: 0, completed: 0 },
    rejectionReason: null,
    cancelledAt: e.cancelledAt ? e.cancelledAt.toISOString() : null,
    cancelledReason: e.cancelledReason ?? null
  };
}

// Ghi trước khi cấp đáp án, trong giao dịch giữ khóa sự kiện: nhân sự nào đã xem đáp án.
// Từ 21/12/2026 nhân sự là tài khoản quản trị riêng, không phải người học (spec tách tài khoản quản trị).
async function markPreview(db: Db, rows: Event[], adminId: string) {
  const seen = rows.filter((event) => event.createdBy !== adminId).map(({ id: eventId }) => ({ eventId, adminId }));
  if (seen.length) await db.insert(previews).values(seen).onConflictDoNothing();
}

async function staffEventRows(db: Db, actor: string, now: Date, includeCancelled = false) {
  const [latest] = await db.select({ version: schema.contentReleases.version }).from(schema.contentReleases)
    .orderBy(desc(schema.contentReleases.version)).limit(1);
  const rows = await db.select().from(events)
    .where(includeCancelled ? gt(events.expiresAt, now) : and(gt(events.expiresAt, now), ne(events.state, 'cancelled')))
    .orderBy(desc(events.startsAt), asc(events.id)).for('share');
  await markPreview(db, rows, actor);
  return { version: latest?.version ?? null, rows };
}

export async function staffEvents(db: Db, actor: string, now: Date) {
  return db.transaction(async (tx) => {
    const { version, rows } = await staffEventRows(tx, actor, now, false);
    return { version, events: rows.map((row) => forStaff(row, actor, now)) };
  });
}

export async function managedStaffEvents(db: Db, actor: string, now: Date): Promise<AdminManagedEvents> {
  return db.transaction(async (tx) => {
    const { version, rows } = await staffEventRows(tx, actor, now, true);
    const published = rows.filter((row) => row.state === 'published' || row.state === 'cancelled').map((row) => row.id);
    const totals = published.length ? await tx.select({
      id: entries.eventId, registered: count(), completed: count(entries.score)
    }).from(entries)
      .where(and(inArray(entries.eventId, published), eq(entries.withdrawn, false)))
      .groupBy(entries.eventId) : [];
    const participation = new Map(totals.map(({ id, registered, completed }) => [id, { registered, completed }]));

    const ownDrafts = rows.filter((row) => row.state === 'draft' && row.createdBy === actor).map((row) => row.id);
    const log = schema.adminAuditLog;
    const rejections = ownDrafts.length ? await tx.selectDistinctOn([log.targetId], {
      id: log.targetId, meta: log.meta
    }).from(log)
      .where(and(
        eq(log.targetType, 'private_event'),
        inArray(log.action, [EVENT_REJECTION_AUDIT, LEGACY_EVENT_REJECTION_AUDIT]),
        inArray(log.targetId, ownDrafts)
      ))
      .orderBy(asc(log.targetId), desc(log.id)) : [];
    const reasons = new Map(rejections.map(({ id, meta }) => [id, EventRejectionReasonSchema.safeParse(meta.reason).data]));

    return { version, events: rows.map((row) => ({
      ...forManagedStaff(row, actor, now),
      participation: participation.get(row.id) ?? { registered: 0, completed: 0 },
      rejectionReason: reasons.get(row.id) ?? null
    })) };
  });
}

function draftSchedule(body: EventDraftUpdate, now: Date) {
  const startsAt = new Date(body.startsAt), endsAt = new Date(body.endsAt);
  if (startsAt <= now || endsAt <= startsAt || +endsAt - +startsAt > DAY || +endsAt - +now > 7 * DAY) {
    throw new GatewayError(400, 'event_schedule');
  }
  return { startsAt, endsAt, expiresAt: new Date(+endsAt + DAY) };
}

export async function draftEvent(db: Db, id: string, actor: string, body: EventDraft, clock: () => Date) {
  const now = clock();
  const schedule = draftSchedule(body, now);
  const pinned = await pinQuestions(db);
  if (pinned.version !== body.version) throw stale();
  const [row] = await db.insert(events).values({
    id, groupId: null, createdBy: actor, state: 'draft', title: body.title, ...pinned, ...schedule
  }).returning();
  return forStaff(row!, actor, now);
}

export async function updateEventDraft(db: Db, id: string, actor: string, body: EventDraftUpdate, clock: () => Date) {
  const [event] = await db.select().from(events).where(eq(events.id, id)).for('update');
  const now = clock();
  if (!event || event.expiresAt <= now) throw unavailable();
  if (event.createdBy !== actor) throw forbidden();
  if (event.state !== 'draft') throw stale();
  const [row] = await db.update(events).set({
    title: body.title, ...draftSchedule(body, now)
  }).where(eq(events.id, id)).returning();
  return forStaff(row!, actor, now);
}

export async function deleteEventDraft(
  db: Db,
  id: string,
  actor: string,
  isOwner: boolean,
  clock: () => Date
): Promise<AdminEventDeleteResult> {
  const [event] = await db.select().from(events).where(eq(events.id, id)).for('update');
  const now = clock();
  if (!event || event.expiresAt <= now) throw unavailable();
  if (event.createdBy !== actor && !isOwner) throw forbidden();
  if (event.state !== 'draft') throw stale();
  await db.delete(events).where(eq(events.id, id));
  return { id, deleted: true };
}

export async function rejectEvent(db: Db, id: string, actor: string, clock: () => Date) {
  const [event] = await db.select().from(events).where(eq(events.id, id)).for('update');
  const now = clock();
  if (!event || event.expiresAt <= now) throw unavailable();
  if (event.state !== 'pending' || !event.createdBy) throw stale();
  if (event.createdBy === actor) throw forbidden();
  const [row] = await db.update(events).set({ state: 'draft' }).where(eq(events.id, id)).returning();
  await markPreview(db, [row!], actor);
  return forStaff(row!, actor, now);
}

/** Hủy sự kiện đã lên lịch hoặc đang diễn ra (published && now < endsAt). */
export async function cancelEvent(db: Db, id: string, _actor: string, reason: string, clock: () => Date): Promise<AdminEventCancelResult> {
  const [event] = await db.select().from(events).where(eq(events.id, id)).for('update');
  const now = clock();
  if (!event || event.expiresAt <= now) throw unavailable();
  if (event.state !== 'published' || now >= event.endsAt) throw stale();
  const [row] = await db.update(events).set({
    state: 'cancelled', cancelledAt: now, cancelledReason: reason
  }).where(eq(events.id, id)).returning();
  return {
    id: row!.id,
    state: 'cancelled',
    cancelledAt: row!.cancelledAt!.toISOString(),
    cancelledReason: row!.cancelledReason!
  };
}

export async function advanceEvent(db: Db, id: string, actor: string, action: EventTransition, clock: () => Date) {
  const [event] = await db.select().from(events).where(eq(events.id, id)).for('update');
  if (!event) throw unavailable();
  const now = clock();
  const before = { submit: 'draft', approve: 'pending', publish: 'approved' };
  if (event.state !== before[action] || event.startsAt <= now || !event.createdBy) throw stale();
  if ((actor === event.createdBy) !== (action === 'submit')) throw forbidden();
  const state = { submit: 'pending', approve: 'approved', publish: 'published' } as const;
  // published_seq giữ 0 theo ràng buộc cũ; điều kiện nhóm xét bằng published_at.
  const [row] = await db.update(events).set({
    state: state[action], ...(action === 'publish' ? { publishedAt: now, publishedSeq: 0 } : {})
  }).where(eq(events.id, event.id)).returning();
  await markPreview(db, [row!], actor);
  return forStaff(row!, actor, now);
}

// Nhân sự soạn/duyệt dùng tài khoản quản trị riêng. Nhưng migration 0025 chuyển nhân sự cũ sang admin_accounts
// GIỮ NGUYÊN id (bí mật TOTP gắn id), nên tài khoản học cũ của họ trùng id quản trị: vẫn chặn theo id vai trò và
// dấu "đã xem đáp án" để người đã biết đáp án không tranh điểm bằng tài khoản học (rà kiến trúc 21/12/2026).
async function learner(db: Db, userId: string, now: Date) {
  return (await freshChatEligibility(db, userId, now)).ok && (await getRoles(db, userId)).length === 0;
}
const previewedBy = (eventId: string | SQLWrapper, userId: string | SQLWrapper) =>
  and(eq(previews.eventId, eventId), eq(previews.adminId, userId));

// Bảng điểm V1 chỉ trả bí danh; người xem không còn trong danh sách thì trả null.
async function standings(db: Db, event: Event, viewer: string, now: Date) {
  const rows = await db.select({
    alias: entries.anonymousId, score: entries.score, userId: entries.userId,
    ...chatEligibilityFields(db, now)
  }).from(entries)
    .innerJoin(events, eq(events.id, entries.eventId))
    .innerJoin(users, eq(users.id, entries.userId))
    .leftJoin(socialProfiles, eq(socialProfiles.userId, users.id))
    .where(and(eq(entries.eventId, event.id), boardEntry(db, viewer)));
  const visible = rows
    .filter((row) => classifyChatUser(row).ok && row.score !== null)
    .map((row) => ({ alias: row.alias.slice(0, 8), score: row.score!, mine: row.userId === viewer }));
  if (!visible.some((row) => row.mine)) return null;
  return rankBoard(visible, (row) => row.mine);
}

async function present(db: Db, e: Event, userId: string, row: Entry | undefined, now: Date): Promise<LearnerEvent | null> {
  const common = base(e);
  if (row?.withdrawn) return { ...common, state: 'withdrawn' };
  if (now >= e.endsAt) {
    if (!row || row.score === null) return null;
    const board = await standings(db, e, userId, now);
    return board ? { ...common, state: 'finalized', standings: board } : null;
  }
  if (!row) return { ...common, state: 'invited' };
  if (now < e.startsAt) return { ...common, state: 'waiting' };
  if (row.score !== null) return { ...common, state: 'submitted' };
  return { ...common, state: 'play', questions: e.questions.map(({ prompt, options }) => ({ prompt, options })) };
}

export async function listEvents(db: Db, userId: string, now: Date) {
  const available: LearnerEvent[] = [];
  if (!(await learner(db, userId, now))) return { events: available };
  const rows = await db.select({ event: events, entry: entries }).from(events)
    .leftJoin(entries, and(eq(entries.eventId, events.id), eq(entries.userId, userId)))
    .leftJoin(previews, previewedBy(events.id, userId))
    .where(and(eq(events.state, 'published'), gt(events.expiresAt, now), isNull(previews.adminId),
      sharesEligibleGroup(userId, userId)))
    .orderBy(asc(events.startsAt));
  for (const { event, entry } of rows) {
    if (event.createdBy === userId) continue;
    const value = await present(db, event, userId, entry ?? undefined, now);
    if (value) available.push(value);
  }
  return { events: available };
}

export async function playEvent(db: Db, id: string, userId: string, body: EventAction, clock: () => Date) {
  return db.transaction(async (tx) => {
    const [e] = await tx.select().from(events).where(and(eq(events.id, id), eq(events.state, 'published'))).for('update');
    const now = clock();
    if (!e || e.createdBy === userId || e.expiresAt <= now || !(await learner(tx, userId, now))) throw unavailable();
    // Sau khi khóa sự kiện mới xét nhóm hợp lệ bằng truy vấn riêng.
    const [eligible] = await tx.select({ id: events.id }).from(events)
      .where(and(eq(events.id, id), sharesEligibleGroup(userId, userId))).limit(1);
    if (!eligible) throw unavailable();
    const seen = await tx.select().from(previews).where(previewedBy(id, userId));
    if (seen.length) throw unavailable();
    const key = and(eq(entries.eventId, id), eq(entries.userId, userId));
    const [prior] = await tx.select().from(entries).where(key);
    if (body.action === 'withdraw') {
      if (!prior) throw stale();
      await tx.update(entries).set({ withdrawn: true, score: null }).where(key);
      return { ...base(e), state: 'withdrawn' as const };
    }
    if (e.endsAt <= now || prior?.withdrawn) throw stale();
    let row = prior;
    if (body.action === 'join') {
      if (!prior) [row] = await tx.insert(entries).values({ userId, eventId: id }).returning();
    } else {
      if (!prior || e.startsAt > now) throw stale();
      if (prior.score === null) {
        [row] = await tx.update(entries).set({ score: countCorrect(e.questions, body.answers) }).where(key).returning();
      }
    }
    return (await present(tx, e, userId, row, now))!;
  });
}

/** Lượt dọn dùng đồng hồ có sẵn; tắt tính năng thì chỉ chạy đến khi dọn hết bản cũ. */
export function sweepPrivateEvents(provider: DbProvider, enabled: boolean) {
  let drained = false;
  return async (now: Date) => {
    if (!enabled && drained) return;
    const db = await provider.get();
    if (!enabled) {
      const [last] = await db.select({ at: events.expiresAt }).from(events).orderBy(desc(events.expiresAt)).limit(1);
      if (!last) { drained = true; return; }
      if (last.at <= now) {
        await db.delete(events).where(lte(events.expiresAt, now));
        drained = true;
        return;
      }
    }
    await db.delete(events).where(lte(events.expiresAt, now));
  };
}
