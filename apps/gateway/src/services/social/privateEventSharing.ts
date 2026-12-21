import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { and, eq, gt, isNotNull, isNull, lt, lte, notExists, or, sql } from 'drizzle-orm';
import { eventChibi, eventName, type SharingAction, type SharingPreference, type ProfileAction, type ProfilePreference } from '@vietlearning/contracts/api/private-event-sharing';
import { schema, type Db } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { chatEligibilityFields, classifyChatUser } from './eligibility.js';

const { privateEvents: events, privateEventEntries: entries, privateEventSharing: sharing, privateEventPreviews: previews,
  conversationMembers: members, conversations, staffRoles, users, identities, socialProfiles: profiles, userBlocks: blocks } = schema;
const unavailable = () => new GatewayError(404, 'event_unavailable');
const changed = () => new GatewayError(409, 'event_changed');

// Cùng một truy vấn xét quyền xem và lấy dữ liệu trên đúng dòng.
// Không ghép giữa hai phản hồi theo bí danh, hạng hay điểm.
async function visible(db: Db, group: string, actor: string, now: Date, id?: string, ownerOnly = false) {
  const rows = await db.select({
    id: events.id, title: events.title, expiresAt: events.expiresAt, user: users.id,
    alias: entries.anonymousId, score: entries.score, revision: sharing.revision, grant: sharing.grant, chibi: sharing.chibi,
    ...chatEligibilityFields(db, now),
    avatar: schema.profileChibis.design,
    name: sql<string | null>`CASE WHEN lower(${profiles.displayName}) <> lower(${profiles.handle})
      AND NOT EXISTS (SELECT 1 FROM ${identities} WHERE ${identities.userId} = ${users.id}
        AND ${identities.provider} = 'password' AND ${identities.subject} = lower(${profiles.displayName}))
      THEN ${profiles.displayName} END`
  }).from(events)
    .innerJoin(conversations, eq(conversations.id, events.groupId))
    .innerJoin(entries, eq(entries.eventId, events.id))
    .innerJoin(users, eq(users.id, entries.userId))
    .innerJoin(profiles, eq(profiles.userId, users.id))
    .innerJoin(members, and(eq(members.conversationId, events.groupId), eq(members.userId, users.id)))
    .leftJoin(sharing, and(eq(sharing.eventId, events.id), eq(sharing.userId, users.id)))
    .leftJoin(schema.profileChibis, eq(schema.profileChibis.userId, users.id))
    // Nhân sự được migration 0025 chuyển sang admin_accounts giữ nguyên id: chặn theo id như trước khi tách
    .leftJoin(previews, and(eq(previews.eventId, events.id), eq(previews.adminId, users.id)))
    .leftJoin(staffRoles, eq(staffRoles.adminId, users.id))
    .where(and(
      eq(events.groupId, group), eq(conversations.kind, 'group'), eq(events.state, 'published'),
      id ? eq(events.id, id) : undefined, ownerOnly ? eq(users.id, actor) : lte(events.endsAt, now),
      gt(events.expiresAt, now), sql`${events.createdBy} IS DISTINCT FROM ${users.id}`,
      isNull(members.leftAt), lte(members.joinedAt, events.publishedAt), lt(members.joinedSeq, events.publishedSeq),
      isNull(staffRoles.adminId), isNull(previews.adminId), isNotNull(entries.score), eq(entries.withdrawn, false),
      sql`(SELECT count(*) FROM ${members} AS roster WHERE roster.conversation_id = ${events.groupId} AND roster.left_at IS NULL) <= 20`,
      notExists(db.select({ user: blocks.blockerId }).from(blocks).where(or(
        and(eq(blocks.blockerId, actor), eq(blocks.blockedId, users.id)),
        and(eq(blocks.blockedId, actor), eq(blocks.blockerId, users.id))
      )))
    )).orderBy(events.startsAt, events.id, entries.anonymousId);
  return rows.filter(row => classifyChatUser(row).ok && row.score !== null);
}
type Entry = Awaited<ReturnType<typeof visible>>[number];

// Thử nghiệm một Gateway như cổng chat. Mỗi lần khởi động/tắt-mở đều mất khóa:
// không tự bật lại tên cũ, kể cả sau khi hạ phiên bản rồi nâng lại.
export function eventSharing(group: string, clock: () => Date) {
  const key = randomBytes(32);
  const mac = (...parts: unknown[]) => createHmac('sha256', key).update(JSON.stringify(parts)).digest('hex');
  function preview(row: Entry) {
    const name = eventName.safeParse(row.name).data ?? null;
    const scope = mac('owner', row.id, row.user).slice(0, 32);
    const revision = scope + mac('view', row.id, row.user, row.alias, name, row.revision).slice(0, 32);
    const chibi = eventChibi.safeParse(row.chibi).data ?? null;
    const optedIn = name && chibi && row.grant === mac('show', revision, chibi);
    return { id: row.id, title: row.title, name, revision, chibi: optedIn ? chibi : null } satisfies SharingPreference;
  }

  function profilePreview(row: Entry) {
    const base = preview(row);
    const avatar = row.avatar;
    const shared = base.name && row.chibi === 'profile' && row.grant === mac('show', base.revision, 'profile');
    // Lúc BẬT phải khớp nhân vật đang xem. Sau đó chỉ quyền V3 được theo các lần lưu mới của Hồ sơ.
    const revision = base.revision.slice(0, 32) + mac('view-profile', base.revision, avatar).slice(0, 32);
    return { id: row.id, title: row.title, name: base.name, revision, avatar,
      mode: shared ? 'profile' : base.chibi ? 'legacy' : 'alias' } satisfies ProfilePreference;
  }

  const readBoard = <T>(identity: (row: Entry) => T) => async (db: Db, id: string, actor: string) => {
    const rows = await visible(db, group, actor, clock(), id);
    const viewer = rows.find(r => r.user === actor);
    if (!viewer) throw unavailable();
    const validForMs = Math.min(15_000, +viewer.expiresAt - +clock());
    if (validForMs <= 0) throw unavailable();
    const standings = rows.map(row => ({
      alias: row.alias.slice(0, 8), score: row.score!, mine: row.user === actor,
      rank: 1 + rows.filter(r => r.score! > row.score!).length, identity: identity(row)
    })).sort((a, b) => b.score - a.score || a.alias.localeCompare(b.alias));
    return { validForMs, standings };
  };

  async function write(db: Db, id: string, actor: string, action: SharingAction | ProfileAction) {
    return db.transaction(async tx => {
      // Cùng khóa hàng users với trigger thu quyền ở 0021, kể cả khi chưa có dòng chia sẻ.
      // Lấy khóa trước khi đọc điều kiện; sau đó khóa lượt nộp như V1 để tuần tự với rút bài.
      const [user] = await tx.select({ id: users.id }).from(users).where(eq(users.id, actor)).for('no key update');
      if (!user) throw unavailable();
      const where = and(eq(entries.eventId, id), eq(entries.userId, actor));
      const [entry] = await tx.select({ id: entries.eventId }).from(entries).where(where).for('update');
      if (!entry) throw unavailable();
      const [row] = await visible(tx, group, actor, clock(), id, true);
      if (!row) throw unavailable();
      const follow = 'showProfile' in action;
      const current = follow ? profilePreview(row) : preview(row);
      const chibi = follow ? (action.showProfile ? 'profile' : null) : action.chibi;
      // Tắt luôn thắng yêu cầu cũ cùng người/cùng sự kiện. Bật phải khớp bản xem trước mới nhất.
      if (action.revision.slice(0, 32) !== current.revision.slice(0, 32) ||
        (chibi && (!current.name || action.revision !== current.revision))) throw changed();
      const revision = randomUUID();
      const next = { ...row, revision, chibi };
      const grant = chibi ? mac('show', preview(next).revision, chibi) : null;
      await tx.insert(sharing).values({ eventId: id, userId: actor, revision, chibi, grant })
        .onConflictDoUpdate({ target: [sharing.eventId, sharing.userId], set: { revision, chibi, grant } });
      return { ...next, grant };
    });
  }

  return {
    async settings(db: Db, actor: string) {
      const rows = await visible(db, group, actor, clock(), undefined, true);
      // Bản cũ không thể biểu diễn “đang theo Hồ sơ”. Không báo sai rằng đã ẩn.
      // Không khóa việc quản lý các sự kiện V2 khác nếu người học đang dùng cả hai phiên bản.
      const compatible = rows.filter(row => profilePreview(row).mode !== 'profile');
      if (rows.length && !compatible.length) throw changed();
      return { events: compatible.map(preview) };
    },
    async profileSettings(db: Db, actor: string) {
      return { events: (await visible(db, group, actor, clock(), undefined, true)).map(profilePreview) };
    },
    board: readBoard(row => {
      const { name, chibi } = preview(row);
      return name && chibi ? { name, chibi } : null;
    }),
    profileBoard: readBoard(row => {
      const { name, avatar, mode } = profilePreview(row);
      return name && mode === 'profile' ? { name, avatar } : null;
    }),
    async set(db: Db, id: string, actor: string, action: SharingAction) {
      return preview(await write(db, id, actor, action));
    },
    async setProfile(db: Db, id: string, actor: string, action: ProfileAction) {
      return profilePreview(await write(db, id, actor, action));
    }
  };
}
