import { and, asc, desc, eq, gt, isNull, lte, type SQLWrapper } from 'drizzle-orm';
import type { AdminEvent, EventAction, EventDraft, EventTransition, LearnerEvent } from '@vietlearning/contracts/api/private-event';
import type { GatewayConfig } from '../../config.js';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { getRoles } from '../admin/roles.js';
import { freshChatEligibility } from './eligibility.js';
import { isBlockedEitherWay } from './blocks.js';
import { countCorrect, pinQuestions } from './friendChallenges.js';

const { conversations, conversationMembers: members, privateEvents: events, privateEventEntries: entries, privateEventPreviews: previews } = schema;
type Event = typeof events.$inferSelect;
type Entry = typeof entries.$inferSelect;
type Member = typeof members.$inferSelect;
const DAY = 86_400_000;
const unavailable = () => new GatewayError(404, 'event_unavailable');
const stale = () => new GatewayError(409, 'event_changed');
const forbidden = () => new GatewayError(403, 'event_forbidden');

/** Một nhóm thử duy nhất, không nhận mã nhóm từ trình duyệt. */
export function pilotGroup(config: GatewayConfig) {
  return config.CHAT_ENABLED && config.PRIVATE_EVENTS_ENABLED && config.ADMIN_API_ENABLED &&
    config.ADMIN_MFA_KEY && config.ADMIN_JWT_SECRET ? config.PRIVATE_EVENTS_GROUP_ID : undefined;
}

const base = (e: Event) => ({
  id: e.id, title: e.title, version: e.version, startsAt: e.startsAt.toISOString(), endsAt: e.endsAt.toISOString()
});

export function forStaff(e: Event, userId: string, now: Date): AdminEvent {
  return {
    ...base(e), mine: userId === e.createdBy, questions: e.questions,
    state: e.state !== 'published' ? e.state : now < e.startsAt ? 'scheduled' : now < e.endsAt ? 'live' : 'finalized'
  };
}

async function roster(db: Db, groupId: string) {
  return db.select().from(members).where(and(eq(members.conversationId, groupId), isNull(members.leftAt))).limit(21);
}

/** Chỉ dùng trong giao dịch. Đọc lại số thứ tự nhóm sau khi chờ thao tác thêm, xóa hoặc đổi thành viên. */
async function groupForWrite(db: Db, groupId: string) {
  const [group] = await db.select({ seq: conversations.lastSeq }).from(conversations)
    .where(and(eq(conversations.id, groupId), eq(conversations.kind, 'group'))).for('share');
  if (!group) throw unavailable();
  const users = await roster(db, groupId);
  if (group.seq < 1 || users.length > 20) throw unavailable();
  return { ...group, users };
}

// Ghi trước khi cấp đáp án, trong giao dịch giữ khóa sự kiện: nhân sự nào đã xem đáp án.
// Từ 21/12/2026 nhân sự là tài khoản quản trị riêng, không phải người học (spec tách tài khoản quản trị).
async function markPreview(db: Db, rows: Event[], adminId: string) {
  const seen = rows.filter((event) => event.createdBy !== adminId).map(({ id: eventId }) => ({ eventId, adminId }));
  if (seen.length) await db.insert(previews).values(seen).onConflictDoNothing();
}

export async function staffEvents(db: Db, groupId: string, actor: string, now: Date) {
  return db.transaction(async (tx) => {
    const [latest] = await tx.select({ version: schema.contentReleases.version }).from(schema.contentReleases)
      .orderBy(desc(schema.contentReleases.version)).limit(1);
    const rows = await tx.select().from(events).where(and(eq(events.groupId, groupId), gt(events.expiresAt, now)))
      .orderBy(desc(events.startsAt), asc(events.id)).for('share');
    await markPreview(tx, rows, actor);
    return { version: latest?.version ?? null, events: rows.map((r) => forStaff(r, actor, now)) };
  });
}

export async function draftEvent(db: Db, groupId: string, id: string, actor: string, body: EventDraft, clock: () => Date) {
  const group = await groupForWrite(db, groupId);
  if (group.users.length < 2) throw unavailable();
  const startsAt = new Date(body.startsAt), endsAt = new Date(body.endsAt);
  const now = clock();
  if (startsAt <= now || endsAt <= startsAt || +endsAt - +startsAt > DAY || +endsAt - +now > 7 * DAY) {
    throw new GatewayError(400, 'event_schedule');
  }
  const pinned = await pinQuestions(db);
  if (pinned.version !== body.version) throw stale();
  const [row] = await db.insert(events).values({
    id, groupId, createdBy: actor, state: 'draft', title: body.title, ...pinned, startsAt, endsAt, expiresAt: new Date(+endsAt + DAY)
  }).returning();
  return forStaff(row!, actor, now);
}

export async function advanceEvent(db: Db, groupId: string, id: string, actor: string, action: EventTransition, clock: () => Date) {
  const group = await groupForWrite(db, groupId);
  const [event] = await db.select().from(events).where(and(eq(events.id, id), eq(events.groupId, groupId))).for('update');
  if (!event || group.users.length < 2) throw unavailable();
  const now = clock();
  const before = { submit: 'draft', approve: 'pending', publish: 'approved' };
  if (event.state !== before[action] || event.startsAt <= now || !event.createdBy) throw stale();
  if ((actor === event.createdBy) !== (action === 'submit')) throw forbidden();
  const state = { submit: 'pending', approve: 'approved', publish: 'published' } as const;
  const [row] = await db.update(events).set({
    state: state[action], ...(action === 'publish' ? { publishedAt: now, publishedSeq: group.seq } : {})
  }).where(eq(events.id, event.id)).returning();
  await markPreview(db, [row!], actor);
  return forStaff(row!, actor, now);
}

// Không lưu danh sách những người không đồng ý. Người rời rồi vào lại không được đọc vòng cũ.
function invited(event: Event, member: Member | undefined) {
  // createGroup ghi tin số 1, addMembers luôn ghi ít nhất một tin và lưu
  // joinedSeq = số TRƯỚC khi thêm. Bằng mốc phát hành là vào SAU khi phát hành,
  // dù yêu cầu đã lấy giờ trước đó. Không tạo khe trống trong số tin nhắn.
  return member && event.publishedAt && event.publishedSeq !== null &&
    member.joinedAt <= event.publishedAt && member.joinedSeq < event.publishedSeq;
}

// Nhân sự soạn/duyệt dùng tài khoản quản trị riêng. Nhưng migration 0025 chuyển nhân sự cũ sang admin_accounts
// GIỮ NGUYÊN id (bí mật TOTP gắn id), nên tài khoản học cũ của họ trùng id quản trị: vẫn chặn theo id vai trò và
// dấu "đã xem đáp án" để người đã biết đáp án không tranh điểm bằng tài khoản học (rà kiến trúc 21/12/2026).
async function learner(db: Db, userId: string, now: Date) {
  return (await freshChatEligibility(db, userId, now)).ok && (await getRoles(db, userId)).length === 0;
}
const previewedBy = (eventId: string | SQLWrapper, userId: string | SQLWrapper) =>
  and(eq(previews.eventId, eventId), eq(previews.adminId, userId));

async function standings(db: Db, event: Event, viewer: string, users: Member[], now: Date) {
  const submitted = await db.select({ entry: entries }).from(entries)
    .leftJoin(previews, previewedBy(entries.eventId, entries.userId))
    .where(and(eq(entries.eventId, event.id), isNull(previews.adminId)));
  const visible: { alias: string; score: number; mine: boolean }[] = [];
  for (const { entry: row } of submitted) {
    if (row.withdrawn || row.score === null || !invited(event, users.find((m) => m.userId === row.userId))) continue;
    if (row.userId !== viewer && (!(await learner(db, row.userId, now)) ||
      await isBlockedEitherWay(db, viewer, row.userId))) continue;
    visible.push({ alias: row.anonymousId.slice(0, 8), score: row.score, mine: row.userId === viewer });
  }
  return visible.sort((a, b) => b.score - a.score || a.alias.localeCompare(b.alias))
    .map((r) => ({ ...r, rank: 1 + visible.filter((p) => p.score > r.score).length }));
}

async function present(db: Db, e: Event, userId: string, users: Member[], row: Entry | undefined, now: Date): Promise<LearnerEvent | null> {
  const common = base(e);
  if (row?.withdrawn) return { ...common, state: 'withdrawn' };
  if (now >= e.endsAt) {
    if (!row || row.score === null) return null;
    return { ...common, state: 'finalized', standings: await standings(db, e, userId, users, now) };
  }
  if (!row) return { ...common, state: 'invited' };
  if (now < e.startsAt) return { ...common, state: 'waiting' };
  if (row.score !== null) return { ...common, state: 'submitted' };
  return { ...common, state: 'play', questions: e.questions.map(({ prompt, options }) => ({ prompt, options })) };
}

export async function listEvents(db: Db, groupId: string, userId: string, now: Date) {
  const users = await roster(db, groupId);
  const viewer = users.find((m) => m.userId === userId);
  const available: LearnerEvent[] = [];
  if (!viewer || users.length > 20 || !(await learner(db, userId, now))) return { events: available };
  const rows = await db.select({ event: events, entry: entries }).from(events)
    .leftJoin(entries, and(eq(entries.eventId, events.id), eq(entries.userId, userId)))
    .leftJoin(previews, previewedBy(events.id, userId))
    .where(and(eq(events.groupId, groupId), eq(events.state, 'published'), gt(events.expiresAt, now), isNull(previews.adminId)))
    .orderBy(asc(events.startsAt));
  for (const { event, entry } of rows) {
    if (!invited(event, viewer) || event.createdBy === userId) continue;
    const value = await present(db, event, userId, users, entry ?? undefined, now);
    if (value) available.push(value);
  }
  return { events: available };
}

export async function playEvent(db: Db, groupId: string, id: string, userId: string, body: EventAction, clock: () => Date) {
  return db.transaction(async (tx) => {
    const { users } = await groupForWrite(tx, groupId);
    const [e] = await tx.select().from(events).where(and(eq(events.id, id), eq(events.groupId, groupId),
      eq(events.state, 'published'))).for('update');
    const now = clock();
    if (!e || e.createdBy === userId || e.expiresAt <= now || !invited(e, users.find((m) => m.userId === userId)) ||
      !(await learner(tx, userId, now))) throw unavailable();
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
    return (await present(tx, e, userId, users, row, now))!;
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
