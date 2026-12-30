import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { CALL_LIMITS, type Message } from '@vietlearning/contracts/api';
import { schema, type DbProvider } from '../../db/client.js';
import type { ChatEligibilityFn } from '../chat/eligibility.js';
import type { RealtimeBus } from '../realtime/RealtimeBus.js';
import { buildCallEndPayload, buildCallPayload, buildPayload, type PushLocale } from './payload.js';
import type { PushLog, PushProvider } from './PushProvider.js';
import { activeTokensOf, disableTokens, purgeStalePushTokens } from './tokens.js';

const { callParticipants, calls, chatMessages, conversationMembers, conversations, friendships, socialProfiles, userBlocks } = schema;

/** Hằng số quy tắc gửi (spec 5.6/8.3). */
export const PUSH_RULES = {
  /** trì hoãn rồi kiểm "đã đọc / đã vào nền trước" */
  delayMs: 3000,
  /** nhóm từ chừng này thành viên: tắt thông báo mặc định */
  largeGroupMembers: 200,
  /** token/lần gọi nhà cung cấp */
  batchSize: 500,
  /** các lần chờ trước mỗi lần thử lại (tổng 1 + 3 lần thử) */
  retryDelaysMs: [1_000, 5_000, 20_000] as readonly number[],
  /** trần số thông báo đang chờ (chặn phình bộ nhớ khi có bão tin) */
  maxPending: 20_000,
  /** số `deliver` chạy đồng thời (một bão tin không được rút cạn kết nối DB) */
  maxConcurrent: 20,
  purgeEveryMs: 6 * 3600_000
} as const;

export interface PushNotifierDeps {
  db: DbProvider;
  bus: RealtimeBus;
  provider: PushProvider | null;
  enabled?: () => Promise<boolean>;
  messageEnabled?: () => Promise<boolean>;
  callEnabled?: () => Promise<boolean>;
  eligibility: ChatEligibilityFn;
  log: PushLog;
  now?: () => Date;
  delayMs?: number;
  /** test: rút ngắn thời gian kiểm chứng foreground khi gọi */
  callProbeMs?: number;
  retryDelaysMs?: readonly number[];
  /** chỉ test: ngưỡng "nhóm lớn" */
  largeGroupMembers?: number;
}

export interface PushNotifier {
  /** Chạy NGAY mọi thông báo đang chờ trì hoãn và đợi xong (dùng cho test/tắt máy êm) */
  flush(): Promise<void>;
  /** Hủy việc chờ, chờ việc đang chạy xong, bỏ đăng ký bus */
  stop(): Promise<void>;
}

/** hàng chờ KHÔNG giữ nội dung tin (chỉ định danh); nội dung đọc lại từ DB lúc gửi */
type Ref = { cid: string; seq: number; senderId: string };
type Pending = { timer: NodeJS.Timeout; userId: string; ref: Ref };
const sanitize = (err: unknown): string => (err instanceof Error && err.name === 'PushError' ? err.message : err instanceof Error ? err.name : 'error');

/**
 * Nối thông báo đẩy vào lõi chat QUA BUS (`bus.subscribe`): chat không biết push tồn tại, và push chỉ chạy SAU commit
 * (khung `msg` chỉ phát sau commit), nên lỗi push không thể làm hỏng việc gửi tin.
 *
 * Quy tắc (mỗi người nhận): khung `msg` mới của người khác → chờ 3 giây (nhiều tin cùng cuộc trong lúc chờ GỘP thành một,
 * lấy tin mới nhất) → bỏ qua nếu: đang có WS ở nền trước; đã đọc tới tin này; đã tắt tiếng cuộc trò chuyện; nhóm ≥ 200 người;
 * không còn là thành viên; không còn đủ điều kiện chat; đã chặn người gửi; không có token. Nội dung theo `show_push_preview`.
 */
export function startPushNotifier(deps: PushNotifierDeps): PushNotifier {
  const { bus, provider, db, eligibility, log } = deps;
  const now = deps.now ?? (() => new Date());
  const delayMs = deps.delayMs ?? PUSH_RULES.delayMs;
  const callProbeMs = Math.max(0, Math.min(2000, deps.callProbeMs ?? 2000));
  const retryDelays = deps.retryDelaysMs ?? PUSH_RULES.retryDelaysMs;
  const largeGroup = deps.largeGroupMembers ?? PUSH_RULES.largeGroupMembers;
  const pending = new Map<string, Pending>();
  const inflight = new Set<Promise<void>>();
  const sleepers = new Set<{ timer: NodeJS.Timeout; resolve: (ok: boolean) => void }>();
  /** callId → việc đẩy chuông của từng người (true = đã gửi tới nhà cung cấp); dùng khi cuộc gọi kết thúc để thu thông báo */
  const rung = new Map<string, Map<string, Promise<boolean>>>();
  let stopped = false;

  const sleep = (ms: number): Promise<boolean> =>
    new Promise((resolve) => {
      if (stopped) return resolve(false);
      const s = { timer: setTimeout(() => (sleepers.delete(s), resolve(true)), ms).unref(), resolve };
      sleepers.add(s);
    });

  const track = (p: Promise<void>): void => {
    inflight.add(p);
    void p.finally(() => inflight.delete(p));
  };

  /** gửi một mẻ ≤ 500 token, thử lại có giới hạn token gặp lỗi tạm; lỗi nhà cung cấp chỉ ghi log gọn */
  async function sendBatch(userId: string, tokens: string[], msg: ReturnType<typeof buildPayload>, call?: { foreground: () => boolean; stillRinging: () => Promise<boolean>; onSend: () => void }): Promise<void> {
    if (!provider) return;
    let todo = tokens;
    const original = new Map<string, string>();
    for (let attempt = 0; ; attempt++) {
      const d = await db.get();
      if (msg.data.type !== 'call_end' && ((call ? call.foreground() : bus.isForeground(userId)) || !(await eligibility(d, userId)).ok)) return;
      const current = new Map<string, string>();
      for (const row of await activeTokensOf(d, userId)) {
        if (row.consentId && (!attempt || original.get(row.token) === row.consentId)) {
          current.set(row.token, row.consentId);
          if (!attempt) original.set(row.token, row.consentId);
        }
      }
      todo = todo.filter((t) => current.has(t));
      if (!todo.length || stopped) return;
      if (call && (!(await call.stillRinging()) || call.foreground() || stopped)) return;
      if (deps.enabled && !(await deps.enabled())) return;
      // call_end chỉ thu chuông đã gửi. Vẫn thu nếu công tắc chuông riêng vừa tắt.
      const enabled = msg.data.type === 'msg' ? deps.messageEnabled : msg.data.type === 'call' ? deps.callEnabled : undefined;
      if (enabled && !(await enabled())) return;
      call?.onSend();
      let retry: string[] = [];
      try {
        const r = await provider.send(todo, msg, current);
        if (r.invalid.length) await disableTokens(await db.get(), r.invalid, now());
        retry = r.retry ?? [];
        if (r.config) log.warn({ rejected: r.config, report: true }, 'push rejected by provider: kiểm project_id/nội dung (token KHÔNG bị vô hiệu)');
      } catch (err) {
        log.warn({ reason: sanitize(err), attempt }, 'push send failed');
        if (err instanceof Error && err.name === 'PushError' && !(err as { retryable?: boolean }).retryable) return; // lỗi vĩnh viễn: không giữ chỗ thử lại
        retry = todo;
      }
      if (!retry.length) return;
      if (attempt >= retryDelays.length) {
        log.warn({ dropped: retry.length }, 'push dropped after retries');
        return;
      }
      if (!(await sleep(retryDelays[attempt]))) return;
      todo = retry;
    }
  }

  async function deliver(userId: string, ref: Ref): Promise<void> {
    if (!provider || stopped) return;
    if (bus.isForeground(userId)) return; // đang nhìn app: WS đã đưa tin
    const d = await db.get();
    // Đọc lại tin từ DB ngay trước khi gửi: đã thu hồi/xóa (kể cả tài khoản người gửi bị xóa) ⇒ KHÔNG đẩy; nội dung lấy từ DB, không từ khung bus
    const [row] = await d
      .select({ kind: chatMessages.kind, body: chatMessages.body, deletedAt: chatMessages.deletedAt, senderId: chatMessages.senderId, name: socialProfiles.displayName })
      .from(chatMessages)
      .leftJoin(socialProfiles, eq(socialProfiles.userId, chatMessages.senderId))
      .where(and(eq(chatMessages.conversationId, ref.cid), eq(chatMessages.seq, ref.seq)));
    if (!row || row.deletedAt || !row.senderId || row.kind === 'system') return;
    const m = { cid: ref.cid, seq: ref.seq, kind: row.kind, body: row.body ?? undefined, sender: { id: row.senderId, displayName: row.name ?? '' } };
    const [mem] = await d
      .select({
        lastRead: conversationMembers.lastReadSeq,
        mutedUntil: conversationMembers.mutedUntil,
        kind: conversations.kind,
        members: sql<number>`(select count(*)::int from conversation_members x where x.conversation_id = ${conversations.id} and x.left_at is null)`,
        preview: sql<boolean>`coalesce(${socialProfiles.showPushPreview}, false)`
      })
      .from(conversationMembers)
      .innerJoin(conversations, eq(conversations.id, conversationMembers.conversationId))
      .leftJoin(socialProfiles, eq(socialProfiles.userId, conversationMembers.userId))
      .where(and(eq(conversationMembers.conversationId, m.cid), eq(conversationMembers.userId, userId), isNull(conversationMembers.leftAt)));
    if (!mem) return;
    if (mem.lastRead >= m.seq) return; // đã đọc trong lúc chờ
    if (mem.mutedUntil && mem.mutedUntil > now()) return;
    if (mem.kind === 'group' && mem.members >= largeGroup) return;
    const [blocked] = await d
      .select({ b: userBlocks.blockerId })
      .from(userBlocks)
      .where(and(eq(userBlocks.blockerId, userId), eq(userBlocks.blockedId, m.sender.id)))
      .limit(1);
    if (blocked) return;
    if (!(await eligibility(d, userId)).ok) return;
    const tokens = await activeTokensOf(d, userId);
    if (!tokens.length) return;
    const kind = m.kind;
    for (const locale of ['vi', 'en'] as PushLocale[]) {
      const list = tokens.filter((t) => t.locale === locale).map((t) => t.token);
      if (!list.length) continue;
      const payload = buildPayload({ cid: m.cid, kind, body: m.body, fromName: m.sender.displayName }, { showPreview: mem.preview, locale });
      for (let i = 0; i < list.length; i += PUSH_RULES.batchSize) await sendBatch(userId, list.slice(i, i + PUSH_RULES.batchSize), payload);
    }
  }

  /**
   * Cuộc gọi đến (Task 13): ưu tiên cao. Chỉ chờ khi socket báo nền trước nhưng chưa rõ có còn sống.
   * Không áp tắt tiếng/nhóm lớn (người gọi đã chủ động chọn mời); vẫn kiểm điều kiện chat và token. Không lộ gì ngoài tên người gọi.
   */
  async function deliverCall(userId: string, f: { callId: string; cid: string; kind: 'voice' | 'video'; fromName: string; senderId: string }, foreground: () => boolean, onSend: () => void): Promise<void> {
    if (!provider || stopped || foreground()) return;
    const d = await db.get();
    if (!(await eligibility(d, userId)).ok) return;
    // chỉ đẩy khi cuộc gọi còn mở và người này còn đang được chuông (chưa nhấc, chưa từ chối)
    const stillRinging = async (): Promise<boolean> => {
      if (!rung.get(f.callId)?.has(userId)) return false;
      const [a, b] = [userId, f.senderId].sort();
      const [r] = await d
        .select({ id: callParticipants.callId })
        .from(callParticipants)
        .innerJoin(calls, eq(calls.id, callParticipants.callId))
        .innerJoin(conversations, eq(conversations.id, calls.conversationId))
        .innerJoin(conversationMembers, and(eq(conversationMembers.conversationId, f.cid), eq(conversationMembers.userId, userId)))
        .leftJoin(friendships, and(eq(friendships.userA, a), eq(friendships.userB, b)))
        .leftJoin(userBlocks, or(
          and(eq(userBlocks.blockerId, a), eq(userBlocks.blockedId, b)),
          and(eq(userBlocks.blockerId, b), eq(userBlocks.blockedId, a))
        ))
        .where(and(
          eq(callParticipants.callId, f.callId), eq(callParticipants.userId, userId),
          isNull(callParticipants.joinedAt), isNull(callParticipants.leftAt), isNull(calls.endedAt),
          eq(calls.conversationId, f.cid), eq(calls.initiatorId, f.senderId), isNull(conversationMembers.leftAt),
          isNull(userBlocks.blockerId), or(eq(conversations.kind, 'group'), sql`${friendships.id} is not null`),
          sql`${calls.startedAt} > ${new Date(now().getTime() - CALL_LIMITS.ringMs).toISOString()}::timestamptz`
        ));
      return Boolean(r && rung.get(f.callId)?.has(userId));
    };
    if (!(await stillRinging())) return;
    const tokens = await activeTokensOf(d, userId);
    // APK cũ không tự vẽ được thông báo từ tin chỉ-dữ-liệu ⇒ máy chưa báo `callActions` nhận tin có khối notification
    for (const legacy of [false, true]) {
      for (const locale of ['vi', 'en'] as PushLocale[]) {
        const list = tokens.filter((t) => t.locale === locale && t.callActions === !legacy).map((t) => t.token);
        if (!list.length) continue;
        const payload = buildCallPayload({ callId: f.callId, cid: f.cid, kind: f.kind, fromName: f.fromName }, { locale, legacy });
        for (let i = 0; i < list.length; i += PUSH_RULES.batchSize) await sendBatch(userId, list.slice(i, i + PUSH_RULES.batchSize), payload, { foreground, stillRinging, onSend });
      }
    }
  }

  /**
   * Cuộc gọi kết thúc (gác máy, từ chối, nhỡ): báo máy của người đã được đẩy chuông thu thông báo. KHÔNG bỏ qua người đang
   * ở nền trước (thông báo có thể có từ trước khi mở app), không kiểm điều kiện chat (chỉ là lệnh thu).
   */
  async function deliverCallEnd(userId: string, callId: string): Promise<void> {
    if (!provider || stopped) return;
    // APK cũ không hiểu tin `call_end` (thông báo của hệ thống tự hết sau khi người dùng gạt/chạm): chỉ máy mới cần
    const tokens = (await activeTokensOf(await db.get(), userId)).filter((t) => t.callActions).map((t) => t.token);
    const payload = buildCallEndPayload(callId);
    for (let i = 0; i < tokens.length; i += PUSH_RULES.batchSize) await sendBatch(userId, tokens.slice(i, i + PUSH_RULES.batchSize), payload);
  }

  function endRinging(callId: string, answered?: Set<string>): void {
    const users = rung.get(callId);
    if (!users) return;
    for (const [userId, invite] of users) {
      if (answered && !answered.has(userId)) continue;
      users.delete(userId);
      // đợi lời mời gửi xong (ngoài trần song song, tránh tự khóa) để tin hủy không đến trước lời mời
      track(
        invite
          .then((sent) => (sent ? limited(() => deliverCallEnd(userId, callId)) : undefined))
          .catch((err: unknown) => log.warn({ reason: sanitize(err) }, 'push call end failed'))
      );
    }
    if (!users.size) rung.delete(callId);
  }

  // trần song song: việc dư xếp hàng (bộ nhớ chỉ là closure nhỏ; số mục chờ đã bị chặn bởi maxPending)
  let running = 0;
  const waiting: Array<() => void> = [];
  const limited = async (fn: () => Promise<void>): Promise<void> => {
    if (running >= PUSH_RULES.maxConcurrent) {
      if (waiting.length >= PUSH_RULES.maxPending) return; // hàng đợi đầy: bỏ (push là best-effort, client bù bằng REST)
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
    running++;
    try {
      await fn();
    } finally {
      running--;
      waiting.shift()?.();
    }
  };

  const fire = (key: string): void => {
    const p = pending.get(key);
    if (!p) return;
    pending.delete(key);
    clearTimeout(p.timer);
    track(
      limited(() => deliver(p.userId, p.ref)).catch((err: unknown) => {
        log.warn({ reason: sanitize(err) }, 'push deliver failed');
      })
    );
  };

  const unsubscribe = provider
    ? bus.subscribe((userIds, frame) => {
        if (stopped) return;
        if (frame.t === 'call.invite') {
          if (rung.has(frame.callId) || rung.size >= PUSH_RULES.maxPending) return;
          const f = { callId: frame.callId, cid: frame.cid, kind: frame.kind, fromName: frame.from.displayName, senderId: frame.from.id };
          const users = new Map<string, Promise<boolean>>();
          for (const userId of userIds) {
            if (userId === frame.from.id || users.has(userId)) continue;
            // App đã tắt đột ngột có thể để sót cờ foreground tới 60 s, lâu hơn cửa sổ chuông 45 s.
            // Không chiếm slot DB trong lúc chờ và không thay đổi đường thông báo tin nhắn.
            const visible = bus.isForeground(userId);
            if (visible && (!bus.probeCallForeground || sleepers.size >= PUSH_RULES.maxPending)) continue;
            const probe = visible ? bus.probeCallForeground?.(userId) : undefined;
            const foreground = probe ?? (() => bus.isForeground(userId));
            let sent = false;
            const done = (probe ? sleep(callProbeMs) : Promise.resolve(true))
              .then((ok) => ok && !stopped && rung.get(f.callId) === users && users.has(userId) && !foreground()
                ? limited(() => deliverCall(userId, f, foreground, () => void (sent = true)))
                : undefined)
              .catch((err: unknown) => log.warn({ reason: sanitize(err) }, 'push call deliver failed'))
              .then(() => sent);
            users.set(userId, done);
            track(done.then(() => undefined));
          }
          // trần bộ nhớ: mọi cuộc gọi đều kết thúc (sweep 45 giây) nên mục tự được xóa
          if (users.size) rung.set(frame.callId, users);
          return;
        }
        if (frame.t === 'call.state') {
          // Một thành viên nhấc máy hoặc từ chối: chỉ thu chuông trên các máy của họ, không ngắt người khác trong nhóm.
          endRinging(frame.callId, new Set(frame.participants.filter((p) => p.state !== 'invited').map((p) => p.userId)));
          return;
        }
        if (frame.t === 'call.end') {
          endRinging(frame.callId);
          return;
        }
        if (frame.t !== 'msg') return;
        const m = frame.message;
        if (m.mine || m.deleted || m.blocked || m.kind === 'system' || !m.sender) return;
        for (const userId of userIds) {
          if (userId === m.sender.id || bus.isForeground(userId)) continue;
          const key = `${userId}:${m.cid}`;
          const cur = pending.get(key);
          if (cur) {
            if (m.seq > cur.ref.seq) cur.ref = { cid: m.cid, seq: m.seq, senderId: m.sender.id }; // gộp: giữ tin mới nhất, KHÔNG kéo dài thời gian chờ
            continue;
          }
          if (pending.size >= PUSH_RULES.maxPending) continue;
          pending.set(key, { userId, ref: { cid: m.cid, seq: m.seq, senderId: m.sender.id }, timer: setTimeout(() => fire(key), delayMs).unref() });
        }
      })
    : () => undefined;

  // dọn token mồ côi định kỳ (không phụ thuộc có tin hay không)
  const purge = (): void => {
    if (stopped) return;
    track(
      db
        .get()
        .then((d) => purgeStalePushTokens(d, now()))
        .then(() => undefined)
        .catch((err: unknown) => log.warn({ reason: sanitize(err) }, 'push token purge failed'))
    );
  };
  const purgeTimer = provider ? setInterval(purge, PUSH_RULES.purgeEveryMs).unref() : undefined;

  const settle = async (): Promise<void> => {
    while (inflight.size) await Promise.allSettled([...inflight]);
  };

  return {
    async flush() {
      for (const key of [...pending.keys()]) fire(key);
      await settle();
    },
    async stop() {
      stopped = true;
      unsubscribe();
      clearInterval(purgeTimer);
      for (const p of pending.values()) clearTimeout(p.timer);
      pending.clear();
      rung.clear();
      for (const s of sleepers) {
        clearTimeout(s.timer);
        s.resolve(false);
      }
      sleepers.clear();
      await settle();
    }
  };
}
