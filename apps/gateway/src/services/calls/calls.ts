import { and, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from 'drizzle-orm';
import {
  CALL_LIMITS,
  CallErrorCode,
  ChatErrorCode,
  utf8ByteLength,
  type CallJoinInfo,
  type CallParticipant,
  type SystemEvent,
  type WsClientFrame
} from '@vietlearning/contracts/api';
import { schema, type Db, type DbProvider } from '../../db/client.js';
import { GatewayError } from '../../pipeline/RequestPipeline.js';
import { activeMembers, assertDmReachable, getMembership, type Tx } from '../chat/conversations.js';
import { assertEligible, type ChatEligibilityFn } from '../chat/eligibility.js';
import { appendSystemMessages } from '../chat/groups.js';
import { safePublish, toMessage, type MessageRow } from '../chat/messages.js';
import type { RealtimeBus } from '../realtime/RealtimeBus.js';
import type { CallBackend, CallRow, IceService } from './CallBackend.js';
import type { TurnBudget } from './budget.js';

/**
 * Dự án 4, Task 13 — cuộc gọi (spec mục 7): mời, nhấc/từ chối, bận, đầy, nhỡ 45 giây, quá hạn 6 giờ, báo hiệu `call.signal`.
 * Server KHÔNG xử lý media và KHÔNG đọc SDP/ICE: chỉ chuyển tiếp cho người đang ở trong cuộc gọi. Mọi thứ về cách nối media
 * (mesh/sfu) nằm sau `CallBackend`. Trạng thái người tham gia suy ra từ cột: `joined_at`/`left_at` (không có cột trạng thái riêng):
 *   invited = chưa vào, chưa rời · joined = đã vào, chưa rời · left = đã vào + đã rời · declined = chưa vào + đã rời.
 * Cổng điều kiện (`gate`) gọi NGOÀI giao dịch (PGlite một kết nối sẽ treo nếu gọi trong transaction).
 */
const { calls, callParticipants: cp, conversationMembers, conversations, socialProfiles, userBlocks, users } = schema;

const HOUR = 3_600_000;
/** gọi nhóm: mặc định mời mọi người nếu nhóm ≤ chừng này thành viên (spec 7.4) */
const GROUP_DEFAULT_INVITE_MAX_MEMBERS = 10;
/** call.state chứa tối đa chừng này người (khớp contract) */
const STATE_MAX = CALL_LIMITS.maxParticipants;
/** Người đã vào cuộc mà không còn WS nào quá chừng này thì bộ quét cho rời (lỗi #8 điện thoại thật). Cộng với hạn pong của WS. */
const OFFLINE_LEAVE_MS = 90_000;

export interface CallsDeps {
  db: DbProvider;
  bus: RealtimeBus;
  eligibility: ChatEligibilityFn;
  backend: CallBackend;
  ice: IceService;
  budget: TurnBudget;
  now: () => Date;
  maxParticipants: number;
  log: { warn: (o: object, msg: string) => void };
}

export interface CallsService {
  readonly budget: TurnBudget;
  start(userId: string, input: { conversationId: string; kind: 'voice' | 'video'; inviteIds?: string[] }): Promise<{ callId: string; join: CallJoinInfo }>;
  join(userId: string, callId: string): Promise<{ join: CallJoinInfo; participants: CallParticipant[] }>;
  decline(userId: string, callId: string): Promise<void>;
  leave(userId: string, callId: string): Promise<void>;
  /** Thu hồi quyền (khóa chat): rời/từ chối MỌI cuộc gọi còn mở của người này ngay (không đợi bộ quét) */
  leaveAll(userId: string): Promise<void>;
  stats(userId: string, callId: string, relaySeconds: number): Promise<void>;
  iceServers(userId: string, callId: string): ReturnType<IceService['iceFor']>;
  handleFrame(userId: string, frame: WsClientFrame): Promise<void>;
  /** Việc theo thời gian: 45 giây không ai nhấc → `no_answer`; mở quá 6 giờ → `timeout`. Test gọi tay với đồng hồ giả. */
  sweep(): Promise<void>;
  /**
   * Như `sweep()` nhưng KHÔNG chạm DB khi biết chắc không còn cuộc gọi mở (để Neon được ngủ).
   * Lần đầu sau khi khởi động luôn quét (bắt cuộc gọi treo từ lần chạy trước). Trả `true` nếu lần này có chạm DB.
   */
  sweepIfNeeded(): Promise<boolean>;
}

const notFound = () => new GatewayError(404, CallErrorCode.callNotFound, 'Cuộc gọi không còn');
const notMember = () => new GatewayError(403, CallErrorCode.notAMember, 'Bạn không ở trong cuộc trò chuyện này');
const unavailable = () => new GatewayError(404, CallErrorCode.peerUnavailable, 'Người này không còn khả dụng để gọi');
const busy = () => new GatewayError(409, CallErrorCode.callBusy, 'Đang trong một cuộc gọi khác');

type Part = { userId: string; joinedAt: Date | null; leftAt: Date | null; name: string | null };
const stateOf = (p: Pick<Part, 'joinedAt' | 'leftAt'>): CallParticipant['state'] =>
  p.joinedAt ? (p.leftAt ? 'left' : 'joined') : p.leftAt ? 'declined' : 'invited';
const ORDER: Record<CallParticipant['state'], number> = { joined: 0, invited: 1, declined: 2, left: 3 };

export function createCalls(deps: CallsDeps): CallsService {
  const { db, bus, eligibility, backend, ice, budget, now, maxParticipants, log } = deps;
  const iceHits = new Map<string, number[]>();
  /** Có thể còn cuộc gọi mở không (bộ nhớ, một instance). `true` lúc khởi động để lần quét đầu bắt cuộc gọi treo. */
  let mayHaveOpenCalls = true;
  /** Tăng mỗi lần `start()`: lần kiểm "hết cuộc gọi mở" chỉ được tắt cờ nếu không có `start()` nào xen vào giữa. */
  let startGen = 0;
  /** `callId:userId` → lúc bộ quét thấy người đã vào cuộc này không còn WS nào (xem `sweepOffline`) */
  const offlineSince = new Map<string, number>();
  /** Hạn 30 lần/giờ/người cho MỌI đường làm Gateway cấp ICE (`/ice` và vào lại cuộc gọi đang ở trong). Vượt → 429. */
  function takeIceToken(userId: string): void {
    const t = now().getTime();
    const hits = (iceHits.get(userId) ?? []).filter((x) => x > t - HOUR);
    if (hits.length >= CALL_LIMITS.iceRequestsPerHour) {
      iceHits.set(userId, hits);
      throw new GatewayError(429, CallErrorCode.callRate, 'Yêu cầu quá nhiều, thử lại sau', { retryAfterSec: 600 });
    }
    hits.push(t);
    iceHits.set(userId, hits);
    if (iceHits.size > 5000) for (const [k, v] of iceHits) if (!v.some((x) => x > t - HOUR)) iceHits.delete(k);
  }

  // ------------------------------------------------------------ truy vấn dùng chung
  async function load(q: Db | Tx, callId: string): Promise<CallRow | null> {
    const [c] = await q.select().from(calls).where(eq(calls.id, callId));
    return c ?? null;
  }
  async function lockCall(tx: Tx, callId: string): Promise<CallRow | null> {
    const [c] = await tx.select().from(calls).where(eq(calls.id, callId)).for('update');
    return c ?? null;
  }
  async function parts(q: Db | Tx, callId: string): Promise<Part[]> {
    return q
      .select({ userId: cp.userId, joinedAt: cp.joinedAt, leftAt: cp.leftAt, name: socialProfiles.displayName })
      .from(cp)
      .leftJoin(socialProfiles, eq(socialProfiles.userId, cp.userId))
      .where(eq(cp.callId, callId))
      .orderBy(cp.invitedAt);
  }
  const toParticipants = (ps: readonly Part[]): CallParticipant[] =>
    ps.map((p) => ({ userId: p.userId, displayName: p.name ?? '', state: stateOf(p) }));

  /** Cuộc gọi đang mở mà người này đang ở trong (đã vào, chưa rời) — khác `exceptCallId` */
  async function activeCallOf(q: Db | Tx, userId: string, exceptCallId?: string): Promise<string | null> {
    const [r] = await q
      .select({ id: cp.callId })
      .from(cp)
      .innerJoin(calls, eq(calls.id, cp.callId))
      .where(and(eq(cp.userId, userId), isNotNull(cp.joinedAt), isNull(cp.leftAt), isNull(calls.endedAt), exceptCallId ? ne(cp.callId, exceptCallId) : undefined))
      .limit(1);
    return r?.id ?? null;
  }
  async function lockUser(tx: Tx, userId: string): Promise<void> {
    // NO KEY UPDATE: tuần tự hóa cùng một người nhưng không chặn khóa KEY SHARE của khóa ngoại (A gọi B và B gọi A đồng thời không deadlock)
    await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for('no key update');
  }
  async function nameOf(q: Db, userId: string): Promise<string> {
    const [r] = await q.select({ n: socialProfiles.displayName }).from(socialProfiles).where(eq(socialProfiles.userId, userId));
    return r?.n ?? '';
  }
  async function eligibleAmong(d: Db, ids: readonly string[]): Promise<string[]> {
    const ok: string[] = [];
    for (let i = 0; i < ids.length; i += 25) {
      const slice = ids.slice(i, i + 25);
      const rs = await Promise.all(slice.map((u) => eligibility(d, u)));
      slice.forEach((u, k) => rs[k].ok && ok.push(u));
    }
    return ok;
  }

  // ------------------------------------------------------------ phát khung
  const broadcastState = async (callId: string): Promise<void> => {
    try {
      const d = await db.get();
      const ps = await parts(d, callId);
      const list = toParticipants(ps)
        .sort((a, b) => ORDER[a.state] - ORDER[b.state])
        .slice(0, STATE_MAX);
      const to = ps.filter((p) => p.joinedAt && !p.leftAt).map((p) => p.userId);
      safePublish(bus, to, { t: 'call.state', callId, participants: list });
    } catch {
      // client bù bằng REST join
    }
  };
  const announceEnd = async (call: CallRow, reason: NonNullable<CallRow['endReason']>, userIds: readonly string[], row: MessageRow | null): Promise<void> => {
    try {
      safePublish(bus, userIds, { t: 'call.end', callId: call.id, reason });
      if (row) {
        const members = (await activeMembers(await db.get(), call.conversationId)).map((m) => m.userId);
        safePublish(bus, members, { t: 'msg', message: toMessage(row, '', new Set()) });
      }
    } catch {
      // client bù bằng REST
    }
  };

  // ------------------------------------------------------------ kết thúc
  /** Gọi TRONG giao dịch đã khóa dòng cuộc gọi. Ghi `ended_at`, rời mọi người, ghi tin hệ thống. */
  async function endInTx(tx: Tx, call: CallRow, reason: NonNullable<CallRow['endReason']>, at: Date): Promise<{ row: MessageRow; userIds: string[] }> {
    const ps = await parts(tx, call.id);
    const answeredAt = ps.filter((p) => p.userId !== call.initiatorId && p.joinedAt).map((p) => p.joinedAt as Date).sort((a, b) => a.getTime() - b.getTime())[0];
    await tx.update(calls).set({ endedAt: at, endReason: reason }).where(eq(calls.id, call.id));
    await tx.update(cp).set({ leftAt: at }).where(and(eq(cp.callId, call.id), isNull(cp.leftAt)));
    const event: SystemEvent = answeredAt
      ? { type: 'call_ended', callId: call.id, kind: call.kind, durationSec: Math.max(0, Math.round((at.getTime() - answeredAt.getTime()) / 1000)) }
      : { type: 'call_missed', callId: call.id, kind: call.kind };
    const { rows } = await appendSystemMessages(tx, call.conversationId, [event], at);
    return { row: rows[0], userIds: ps.map((p) => p.userId) };
  }

  /**
   * Sau khi có người rời/từ chối (trong giao dịch, đã khóa): hết người trong cuộc → `hangup`; chỉ còn người gọi và mọi người
   * đã từ chối → `declined`; 1-1 đã nhấc máy mà chỉ còn một người → `hangup`. Còn lại (gọi nhóm): cuộc gọi tiếp tục. Trả về thông tin để phát khung SAU commit, hoặc null.
   */
  async function settle(tx: Tx, call: CallRow, at: Date): Promise<{ reason: NonNullable<CallRow['endReason']>; userIds: string[]; row: MessageRow } | null> {
    const ps = await parts(tx, call.id);
    const joined = ps.filter((p) => p.joinedAt && !p.leftAt).length;
    const pending = ps.filter((p) => !p.joinedAt && !p.leftAt).length;
    const answered = ps.some((p) => p.userId !== call.initiatorId && p.joinedAt);
    let reason: NonNullable<CallRow['endReason']> | null = null;
    if (joined === 0) reason = 'hangup';
    else if (joined === 1 && pending === 0) {
      if (!answered) reason = 'declined';
      else {
        // 1-1: người kia đã rời thì không còn ai để nói chuyện (để mở thì màn bên kia kẹt "đang đổ chuông")
        const [conv] = await tx.select({ kind: conversations.kind }).from(conversations).where(eq(conversations.id, call.conversationId));
        if (conv?.kind === 'dm') reason = 'hangup';
      }
    }
    if (!reason) return null;
    const e = await endInTx(tx, call, reason, at);
    return { reason, ...e };
  }

  // ------------------------------------------------------------ nghiệp vụ
  async function start(userId: string, input: { conversationId: string; kind: 'voice' | 'video'; inviteIds?: string[] }) {
    // Bật cờ TRƯỚC khi ghi DB: mọi lần kiểm bắt đầu sau đây đều thấy thế hệ mới (không mất cuộc gọi vừa mở)
    mayHaveOpenCalls = true;
    startGen++;
    const d = await db.get();
    await assertEligible(d, eligibility, userId);
    const at = now();
    const { conv } = await getMembership(d, userId, input.conversationId);
    const members = (await activeMembers(d, conv.id)).map((m) => m.userId);
    let invitees: string[];
    if (conv.kind === 'dm') {
      const peer = members.find((m) => m !== userId);
      if (!peer) throw unavailable();
      await assertDmReachable(d, userId, peer, eligibility);
      if (await activeCallOf(d, peer)) throw busy();
      invitees = [peer];
    } else if (conv.kind === 'group') {
      const explicit = input.inviteIds ? [...new Set(input.inviteIds)].filter((u) => u !== userId) : null;
      if (explicit && explicit.some((u) => !members.includes(u))) throw unavailable();
      const base = explicit ?? (members.length <= GROUP_DEFAULT_INVITE_MAX_MEMBERS ? members.filter((u) => u !== userId) : []);
      invitees = await eligibleAmong(d, base);
      if (invitees.length) {
        const blocked = await d
          .select({ a: userBlocks.blockerId, b: userBlocks.blockedId })
          .from(userBlocks)
          .where(or(and(eq(userBlocks.blockerId, userId), inArray(userBlocks.blockedId, invitees)), and(eq(userBlocks.blockedId, userId), inArray(userBlocks.blockerId, invitees))));
        const bad = new Set(blocked.flatMap((r) => [r.a, r.b]));
        invitees = invitees.filter((u) => !bad.has(u));
        const inCall = await d
          .select({ u: cp.userId })
          .from(cp)
          .innerJoin(calls, eq(calls.id, cp.callId))
          .where(and(inArray(cp.userId, invitees), isNotNull(cp.joinedAt), isNull(cp.leftAt), isNull(calls.endedAt)));
        const busySet = new Set(inCall.map((r) => r.u));
        invitees = invitees.filter((u) => !busySet.has(u));
      }
    } else {
      throw new GatewayError(404, ChatErrorCode.conversationNotFound, 'Không gọi được trong cuộc trò chuyện này');
    }

    const row = await d.transaction(async (tx) => {
      await lockUser(tx, userId);
      if (await activeCallOf(tx, userId)) throw busy();
      const [{ n }] = await tx
        .select({ n: sql<number>`count(*)::int` })
        .from(calls)
        .where(and(eq(calls.initiatorId, userId), sql`${calls.startedAt} > ${new Date(at.getTime() - HOUR).toISOString()}::timestamptz`));
      if (n >= CALL_LIMITS.startsPerHour) {
        throw new GatewayError(429, ChatErrorCode.chatRate, 'Bạn gọi quá nhiều trong một giờ, thử lại sau', { retryAfterSec: 600 });
      }
      const [c] = await tx.insert(calls).values({ conversationId: conv.id, kind: input.kind, initiatorId: userId, startedAt: at }).returning();
      await tx.insert(cp).values([{ callId: c.id, userId, invitedAt: at, joinedAt: at }, ...invitees.map((u) => ({ callId: c.id, userId: u, invitedAt: at }))]);
      return c;
    });

    let join: CallJoinInfo;
    try {
      await backend.createRoom(row);
      join = await backend.joinInfo(row, userId);
    } catch (err) {
      log.warn({ reason: err instanceof Error ? err.name : 'error' }, 'call backend failed');
      await d.transaction(async (tx) => {
        const c = await lockCall(tx, row.id);
        if (c && !c.endedAt) await tx.update(calls).set({ endedAt: now(), endReason: 'error' }).where(eq(calls.id, row.id));
        await tx.update(cp).set({ leftAt: now() }).where(and(eq(cp.callId, row.id), isNull(cp.leftAt)));
      });
      throw new GatewayError(503, CallErrorCode.turnUnavailable, 'Chưa gọi được lúc này, thử lại sau');
    }
    if (join.mode !== row.mode) await d.update(calls).set({ mode: join.mode }).where(eq(calls.id, row.id));

    if (invitees.length) {
      const fromName = await nameOf(d, userId);
      safePublish(bus, invitees, { t: 'call.invite', callId: row.id, cid: conv.id, kind: input.kind, from: { id: userId, displayName: fromName } });
    }
    return { callId: row.id, join };
  }

  async function join(userId: string, callId: string) {
    const d = await db.get();
    await assertEligible(d, eligibility, userId);
    const c0 = await load(d, callId);
    if (!c0 || c0.endedAt) throw notFound();
    const { conv } = await getMembership(d, userId, c0.conversationId);
    // 1-1: còn là bạn, không chặn nhau, người kia còn đủ điều kiện (có thể đã chặn/hủy kết bạn trong lúc chuông). Gọi NGOÀI giao dịch.
    if (conv.kind === 'dm') {
      const peer = (await activeMembers(d, conv.id)).map((m) => m.userId).find((m) => m !== userId);
      if (!peer) throw unavailable();
      await assertDmReachable(d, userId, peer, eligibility);
    }
    const at = now();
    const call = await d.transaction(async (tx) => {
      await lockUser(tx, userId);
      const c = await lockCall(tx, callId);
      if (!c || c.endedAt) throw notFound();
      if (await activeCallOf(tx, userId, callId)) throw busy();
      const ps = await parts(tx, callId);
      const mine = ps.find((p) => p.userId === userId);
      // chặn hai chiều với BẤT KỲ ai đang ở trong cuộc gọi (nhóm): không nối media với người đã chặn/bị chặn
      const inside = ps.filter((p) => p.joinedAt && !p.leftAt && p.userId !== userId).map((p) => p.userId);
      if (inside.length) {
        const bl = await tx
          .select({ a: userBlocks.blockerId, b: userBlocks.blockedId })
          .from(userBlocks)
          .where(or(and(eq(userBlocks.blockerId, userId), inArray(userBlocks.blockedId, inside)), and(eq(userBlocks.blockedId, userId), inArray(userBlocks.blockerId, inside))));
        if (bl.some((r) => r.a === userId)) throw new GatewayError(403, ChatErrorCode.blocked, 'Bạn đã chặn một người đang trong cuộc gọi');
        if (bl.length) throw unavailable();
      }
      const already = Boolean(mine?.joinedAt && !mine.leftAt);
      if (already) takeIceToken(userId);
      else {
        if (ps.filter((p) => p.joinedAt && !p.leftAt).length >= maxParticipants) {
          throw new GatewayError(409, CallErrorCode.callFull, 'Cuộc gọi đã đủ người');
        }
        // vào lại: GIỮ joinedAt của lượt đầu để `relay_seconds` cộng dồn không bị kẹp theo lượt mới (kẹp lỏng, không thiếu)
        if (mine) await tx.update(cp).set({ joinedAt: mine.joinedAt ?? at, leftAt: null }).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
        else await tx.insert(cp).values({ callId, userId, invitedAt: at, joinedAt: at });
      }
      return c;
    });
    const info = await backend.joinInfo(call, userId);
    const participants = toParticipants(await parts(d, callId));
    await broadcastState(callId);
    return { join: info, participants };
  }

  async function decline(userId: string, callId: string): Promise<void> {
    await leaveOrDecline(userId, callId);
  }
  async function leave(userId: string, callId: string): Promise<void> {
    await leaveOrDecline(userId, callId);
  }

  async function leaveAll(userId: string): Promise<void> {
    const d = await db.get();
    const open = await d
      .select({ id: cp.callId })
      .from(cp)
      .innerJoin(calls, eq(calls.id, cp.callId))
      .where(and(eq(cp.userId, userId), isNull(cp.leftAt), isNull(calls.endedAt)));
    for (const { id } of open) await leaveOrDecline(userId, id).catch((e: unknown) => log.warn({ err: String(e) }, 'leaveAll: không rời được cuộc gọi'));
  }

  async function leaveOrDecline(userId: string, callId: string): Promise<void> {
    const d = await db.get();
    const c0 = await load(d, callId);
    if (!c0) throw notFound();
    if (c0.endedAt) return;
    const at = now();
    const ended = await d.transaction(async (tx) => {
      const c = await lockCall(tx, callId);
      if (!c || c.endedAt) return null;
      const [mine] = await tx.select().from(cp).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
      if (!mine || mine.leftAt) return null;
      await tx.update(cp).set({ leftAt: at }).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
      const s = await settle(tx, c, at);
      return s ? { call: c, ...s } : { call: c };
    });
    if (!ended) return;
    if ('reason' in ended) await announceEnd(ended.call, ended.reason, ended.userIds, ended.row);
    else await broadcastState(callId);
  }

  async function stats(userId: string, callId: string, relaySeconds: number): Promise<void> {
    const d = await db.get();
    const [mine] = await d.select().from(cp).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
    if (!mine) throw notMember();
    if (!mine.joinedAt) return;
    // không tin tuyệt đối: kẹp theo thời gian thực đã ở trong cuộc gọi; không bao giờ giảm
    const until = (mine.leftAt ?? now()).getTime();
    const elapsed = Math.max(0, Math.floor((until - mine.joinedAt.getTime()) / 1000));
    const next = Math.min(relaySeconds, elapsed);
    // GREATEST ngay trong UPDATE: hai /stats đồng thời không làm tổng giảm
    if (next > mine.relaySeconds) await d.update(cp).set({ relaySeconds: sql`greatest(${cp.relaySeconds}, ${next})` }).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
  }

  /** Chỉ cấp cho người ĐANG Ở TRONG cuộc gọi đó (đã vào, chưa rời, cuộc gọi chưa kết thúc): không cấp relay "chui" ngoài ngân sách. */
  async function iceServers(userId: string, callId: string) {
    const d = await db.get();
    await assertEligible(d, eligibility, userId);
    const c = await load(d, callId);
    if (!c || c.endedAt) throw notFound();
    const [mine] = await d.select().from(cp).where(and(eq(cp.callId, callId), eq(cp.userId, userId)));
    if (!mine || !mine.joinedAt || mine.leftAt) throw notMember();
    await getMembership(d, userId, c.conversationId); // bị xóa khỏi nhóm giữa cuộc gọi → không cấp nữa
    takeIceToken(userId);
    return ice.iceFor(userId);
  }

  async function relaySignal(from: string, callId: string, to: string, data: Record<string, unknown>): Promise<void> {
    if (utf8ByteLength(JSON.stringify(data)) > CALL_LIMITS.signalMaxBytes) {
      safePublish(bus, [from], { t: 'error', code: 'signal_too_large', ref: callId });
      return;
    }
    if (from === to) return;
    const d = await db.get();
    const rows = await d
      .select({ u: cp.userId })
      .from(cp)
      .innerJoin(calls, eq(calls.id, cp.callId))
      .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, calls.conversationId), eq(conversationMembers.userId, cp.userId), isNull(conversationMembers.leftAt)))
      .where(and(eq(cp.callId, callId), inArray(cp.userId, [from, to]), isNotNull(cp.joinedAt), isNull(cp.leftAt), isNull(calls.endedAt)));
    // cả người gửi lẫn người nhận phải đang ở trong cuộc gọi; ngoài ra bỏ im lặng (không lộ ai ở trong)
    if (rows.length !== 2) return;
    safePublish(bus, [to], { t: 'call.signal', callId, from, data });
  }

  async function handleFrame(userId: string, frame: WsClientFrame): Promise<void> {
    try {
      switch (frame.t) {
        case 'call.accept':
        case 'call.join':
          await join(userId, frame.callId);
          return;
        case 'call.decline':
          await decline(userId, frame.callId);
          return;
        case 'call.leave':
          await leave(userId, frame.callId);
          return;
        case 'call.signal':
          await relaySignal(userId, frame.callId, frame.to, frame.data);
          return;
        default:
          return;
      }
    } catch (err) {
      const code = err instanceof GatewayError ? err.code : 'internal_error';
      if (!(err instanceof GatewayError)) log.warn({ reason: err instanceof Error ? err.name : 'error' }, 'call frame failed');
      const ref = 'callId' in frame ? frame.callId : undefined;
      safePublish(bus, [userId], { t: 'error', code, ...(ref ? { ref } : {}) });
    }
  }

  async function sweep(): Promise<void> {
    const d = await db.get();
    const at = now();
    const ringBefore = new Date(at.getTime() - CALL_LIMITS.ringMs).toISOString();
    const staleBefore = new Date(at.getTime() - CALL_LIMITS.staleCallHours * HOUR).toISOString();
    const stale = await d.select({ id: calls.id }).from(calls).where(and(isNull(calls.endedAt), lte(calls.startedAt, sql`${staleBefore}::timestamptz`)));
    const ringing = await d
      .select({ id: calls.id })
      .from(calls)
      .where(
        and(
          isNull(calls.endedAt),
          lte(calls.startedAt, sql`${ringBefore}::timestamptz`),
          sql`not exists (select 1 from call_participants p where p.call_id = ${calls.id} and p.joined_at is not null and p.user_id is distinct from ${calls.initiatorId})`
        )
      );
    const todo = new Map<string, 'timeout' | 'no_answer'>();
    for (const r of ringing) todo.set(r.id, 'no_answer');
    for (const r of stale) todo.set(r.id, 'timeout');
    for (const [id, reason] of todo) {
      try {
        const ended = await d.transaction(async (tx) => {
          const c = await lockCall(tx, id);
          if (!c || c.endedAt) return null;
          if (reason === 'no_answer') {
            // danh sách chuông đọc ngoài giao dịch: có thể vừa có người nhấc máy trước khi ta giữ được khóa
            const answered = (await parts(tx, id)).some((p) => p.userId !== c.initiatorId && p.joinedAt);
            if (answered) return null;
          }
          const e = await endInTx(tx, c, reason, at);
          return { call: c, ...e };
        });
        if (ended) await announceEnd(ended.call, reason, ended.userIds, ended.row);
      } catch (err) {
        log.warn({ reason: err instanceof Error ? err.name : 'error' }, 'call sweep failed for one call');
      }
    }
    await sweepOffline(d, at);
  }

  /**
   * Lỗi #8 thử điện thoại thật: mất mạng/rút cáp/tắt app giữa cuộc gọi thì client không kịp gửi `leave`, server giữ người đó
   * "đang trong cuộc gọi" tới 6 giờ → mọi lần gọi sau đều 409 `call_busy`. Người ĐÃ VÀO cuộc mà không còn kết nối WS nào
   * (trên mọi máy của tài khoản) suốt `OFFLINE_LEAVE_MS` thì cho rời như bấm gác máy.
   * - Còn WS ở bất kỳ máy nào (gọi ở nền giữ WS qua `holdBackground`, hoặc máy khác cùng tài khoản) → không đụng tới.
   * - Đổi mạng rồi nối lại trước khi hết ân hạn → đếm lại từ đầu.
   * - Người mới được mời (chưa vào) không thuộc diện này: đã có luật 45 giây.
   * Mốc "thấy mất kết nối lần đầu" giữ trong bộ nhớ (một instance, giống `RealtimeHub`); khởi động lại thì đếm lại từ đầu.
   */
  async function sweepOffline(d: Db, at: Date): Promise<void> {
    const rows = await d
      .select({ callId: cp.callId, userId: cp.userId })
      .from(cp)
      .innerJoin(calls, eq(calls.id, cp.callId))
      .where(and(isNotNull(cp.joinedAt), isNull(cp.leftAt), isNull(calls.endedAt)));
    const seen = new Set<string>();
    for (const { callId, userId } of rows) {
      const key = `${callId}:${userId}`;
      seen.add(key);
      if (bus.isOnline(userId)) {
        offlineSince.delete(key);
        continue;
      }
      const since = offlineSince.get(key);
      if (since === undefined) {
        offlineSince.set(key, at.getTime());
        continue;
      }
      if (at.getTime() - since < OFFLINE_LEAVE_MS) continue;
      offlineSince.delete(key);
      await leaveOrDecline(userId, callId).catch((err: unknown) =>
        log.warn({ reason: err instanceof Error ? err.name : 'error' }, 'call sweep: không cho rời được người mất kết nối')
      );
    }
    for (const key of offlineSince.keys()) if (!seen.has(key)) offlineSince.delete(key);
  }

  async function sweepIfNeeded(): Promise<boolean> {
    if (!mayHaveOpenCalls) return false;
    const gen = startGen;
    await sweep();
    const d = await db.get();
    const open = await d.select({ id: calls.id }).from(calls).where(isNull(calls.endedAt)).limit(1);
    // Chỉ tắt cờ khi không còn cuộc gọi mở VÀ không có `start()` xen vào lúc đang chờ truy vấn (truy vấn có thể đọc trạng thái cũ)
    if (open.length === 0 && startGen === gen) mayHaveOpenCalls = false;
    return true;
  }

  return { budget, start, join, decline, leave, leaveAll, stats, iceServers, handleFrame, sweep, sweepIfNeeded };
}
