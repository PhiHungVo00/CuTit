/**
 * Đồng bộ local-first (R7): mọi thay đổi vẫn ghi vào learnerStore trên máy NGAY, rồi được chuyển thành
 * sự kiện trong HÀNG ĐỢI GỬI (outbox, lưu bền) và đẩy lên POST /v1/sync khi có mạng.
 * Subpath riêng `@vietlearning/state/sync` — KHÔNG re-export từ index.ts để bundle đầu không kéo theo.
 *
 * Cách bắt thay đổi mà không phải sửa các action trong index.ts: so sánh store hiện tại với “bóng”
 * (shadow = dữ liệu đã đưa vào hàng đợi lần trước, lưu bền). Nhờ vậy:
 * - thay đổi xảy ra trước khi engine chạy (engine nạp lười) vẫn được bắt ở lần quét đầu;
 * - người dùng cũ chưa từng đồng bộ: bóng = mặc định => toàn bộ dữ liệu cũ được tải lên;
 * - máy mới: store = mặc định = bóng => KHÔNG sinh sự kiện mặc định đè dữ liệu server (LWW).
 *
 * Gộp: hồ sơ, tùy chỉnh, từng thẻ (itemRef), từng ngày học chỉ giữ sự kiện mới nhất trong hàng đợi.
 * Lượt làm bài dùng con trỏ thời gian (mảng bị cắt 1000 nên không so theo chỉ số).
 *
 * Tiến độ lộ trình (store riêng `becutit.progress`, GĐ1) dùng cùng cơ chế với một bóng thứ hai:
 * XP = phần tăng theo ngày (`xp.add`, chỉ thêm), bài/vượt unit = `lesson.progress`, đóng băng + đạt mục tiêu
 * = `day.mark`, số bài/đóng băng đang giữ/mục tiêu = `progress.set`. Không đồng bộ: giờ nhắc (theo máy),
 * lỗi gần đây, điểm thanh, số lần làm từng bài.
 */
import type { ProgressSnapshot, SyncEvent } from '@vietlearning/contracts/api';
import { CAMERA_CONSENT_VERSION, learnerStore, LIVE_CONSENT_VERSION, LIVE_VIDEO_CONSENT_VERSION, VOICE_CONSENT_VERSION, type Attempt, type SrsCard } from './index.js';
import { initialProgress, progressStore, type LessonRecord, type ProgressData } from './progress.js';
import type { NewSyncEvent, Persisted, SignOutResult, SyncEngine, SyncOptions, SyncStatus, SyncStorage } from './sync/types.js';
import { scalarsOf, scoreOf, initialProgressShadow, progressShadowOf, cardJson, shadowOf, coalesceKey, sameJson } from './sync/shadow.js';
import { uuid, defaultStorage } from './sync/storage.js';

export const SYNC_STORAGE_KEY = 'becutit.sync';
const BATCH = 200;
const OUTBOX_MAX = 5000;
/**
 * Phiên bản NỘI DUNG hộp đồng ý theo khóa (đổi chữ trong hộp => tăng số). Bảng tra nội dung từng phiên bản:
 * docs/phap-ly/DANH-GIA-TAC-DONG.md mục “Sổ đồng ý”. voice 4 = Google Gemini trước, Groq dự phòng.
 */
export const CONSENT_VERSIONS: Record<string, string> = {
  voice: String(VOICE_CONSENT_VERSION),
  camera: String(CAMERA_CONSENT_VERSION),
  live: String(LIVE_CONSENT_VERSION),
  liveVideo: String(LIVE_VIDEO_CONSENT_VERSION),
};
/** = TESTOUT_PREFIX của contracts (không import giá trị từ contracts để chunk đồng bộ không kéo Zod) */
const TESTOUT = 'testout:';
const XP_EVENT_MAX = 1000;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export type { NewSyncEvent, SignOutResult, SyncEngine, SyncOptions, SyncStatus, SyncStorage, SyncTransport } from './sync/types.js';

// ---------- engine ----------

let current: (SyncEngine & { enqueue(e: NewSyncEvent): void; wake(): void }) | null = null;

/**
 * Dự án 8: app bị bắt buộc cập nhật (Gateway trả 426) => tạm dừng ĐẨY và KÉO (kể cả kéo định kỳ) thay vì thử lại
 * liên tục. Sự kiện vẫn vào hàng đợi lưu bền. Cờ ở mức module nên sống qua việc khởi động lại engine.
 */
let pausedReason: 'update-required' | null = null;

export function pauseSync(reason: 'update-required'): void {
  pausedReason = reason;
}

export function resumeSync(): void {
  if (!pausedReason) return;
  pausedReason = null;
  current?.wake();
}

export function getSyncEngine(): SyncEngine | null {
  return current;
}

/**
 * GĐ1 (XP, bài học, huy hiệu) đưa sự kiện vào hàng đợi. Engine chưa chạy (nạp lười) => ghi thẳng vào
 * hàng đợi lưu bền, engine sẽ gửi khi khởi động.
 */
export function enqueueSyncEvent(e: NewSyncEvent, storage: SyncStorage = defaultStorage()): void {
  if (current) return current.enqueue(e);
  const raw = storage.getItem(SYNC_STORAGE_KEY);
  const rec: Persisted = raw ? JSON.parse(raw) : { owner: null, outbox: [], shadow: shadowOf(learnerStore.getInitialState()), lastSyncAt: null };
  rec.outbox.push({ ...e, clientEventId: uuid(), at: e.at ?? new Date().toISOString() } as SyncEvent);
  storage.setItem(SYNC_STORAGE_KEY, JSON.stringify(rec));
}

export function startSync(opts: SyncOptions): SyncEngine {
  current?.stop();
  const storage = opts.storage ?? defaultStorage();
  const now = opts.now ?? (() => new Date());
  const debounceMs = opts.debounceMs ?? 2000;

  const load = (): Persisted => {
    try {
      const raw = storage.getItem(SYNC_STORAGE_KEY);
      if (raw) {
        const r = JSON.parse(raw) as Persisted;
        if (r && Array.isArray(r.outbox) && r.shadow) return { ...r, progressShadow: r.progressShadow ?? initialProgressShadow() };
      }
    } catch {
      /* hỏng => làm lại từ mặc định */
    }
    return fresh();
  };
  const fresh = (): Persisted => ({
    owner: null, outbox: [], shadow: shadowOf(learnerStore.getInitialState()),
    progressShadow: initialProgressShadow(), lastSyncAt: null, cameraConsentVersion: CONSENT_VERSIONS.camera,
  });
  let rec = load();
  const pshadow = () => (rec.progressShadow ??= initialProgressShadow());
  const save = () => storage.setItem(SYNC_STORAGE_KEY, JSON.stringify(rec));

  const listeners = new Set<(s: SyncStatus) => void>();
  let syncing = false;
  let error: string | null = null;
  let applying = false;
  const refreshedConsents = new Set<string>();
  /** đang đổi/xóa tài khoản: không gửi gì */
  let switching = false;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoff = 0;
  let inflight: Promise<boolean> | null = null;

  /** đăng xuất: callback gọi /v1/auth/logout (chỉ trong bộ nhớ); đang ở bước xóa dữ liệu thì không hủy được nữa */
  let signOutLogout: (() => Promise<unknown>) | undefined;
  let signingOut: Promise<SignOutResult> | null = null;
  let wiping = false;
  const cleanups = new Set<() => void>();

  const status = (): SyncStatus => ({ pending: rec.outbox.length, lastSyncAt: rec.lastSyncAt, syncing, error, signOutPending: Boolean(rec.signOutPending) });
  const notify = () => listeners.forEach((cb) => cb(status()));

  function push(e: SyncEvent) {
    const key = coalesceKey(e);
    if (key) rec.outbox = rec.outbox.filter((x) => coalesceKey(x) !== key);
    rec.outbox.push(e);
    // Chặn phình bộ nhớ khi offline rất lâu: bỏ sự kiện cũ nhất (dữ liệu vẫn còn trên máy và trong bóng)
    if (rec.outbox.length > OUTBOX_MAX) rec.outbox.splice(0, rec.outbox.length - OUTBOX_MAX);
  }

  /** So store với bóng => sự kiện. Gọi sau mỗi thay đổi store. */
  function scan() {
    if (applying || stopped || rec.replacePending) return;
    const s = learnerStore.getState();
    const sh = rec.shadow;
    const at = now().toISOString();
    const ev = (body: NewSyncEvent) => ({ ...body, clientEventId: uuid(), at: body.at ?? at }) as SyncEvent;
    let changed = false;

    if (!sameJson(s.profile, sh.profile)) {
      const { onboarded, level, goal, nativeLang, dialect } = s.profile;
      push(ev({ type: 'profile.set', profile: { onboarded, level, goal, nativeLang, dialect } }));
      sh.profile = { ...s.profile };
      changed = true;
    }
    if (!sameJson(s.preferences, sh.preferences)) {
      push(ev({ type: 'preferences.set', preferences: { ...s.preferences } }));
      sh.preferences = { ...s.preferences };
      changed = true;
    }
    for (const c of Object.values(s.srs)) {
      const j = cardJson(c);
      if (sh.srs[c.itemRef] === j) continue;
      const { itemRef, front, back, source, ease, intervalDays, repetitions, dueAt } = c;
      push(ev({ type: 'srs.upsert', card: { itemRef, front, back, source, ease, intervalDays, repetitions, dueAt } }));
      sh.srs[c.itemRef] = j;
      changed = true;
    }
    for (const [day, seconds] of Object.entries(s.activity)) {
      if (sh.activity[day] === seconds || !(seconds > 0)) continue;
      push(ev({ type: 'activity.set', day, seconds: Math.min(86400, Math.round(seconds)) }));
      sh.activity[day] = seconds;
      changed = true;
    }
    for (const key of Object.keys(s.consents)) {
      if (!s.consents[key] || sh.consents.includes(key)) continue;
      push(ev({ type: 'consent.grant', key, version: CONSENT_VERSIONS[key] ?? '1' }));
      sh.consents.push(key);
      changed = true;
    }
    for (const key of [...sh.consents]) {
      if (s.consents[key]) continue;
      push(ev({ type: 'consent.revoke', key }));
      sh.consents = sh.consents.filter((k) => k !== key);
      changed = true;
    }
    const fresh = s.attempts.filter((a: Attempt) => !sh.attemptCursor || a.at > sh.attemptCursor);
    for (const a of fresh) {
      push(ev({ type: 'attempt.add', attempt: { skill: a.skill, correct: a.correct, ...(a.score == null ? {} : { score: a.score }), at: a.at } }));
      changed = true;
    }
    if (fresh.length) sh.attemptCursor = fresh[fresh.length - 1].at;
    if (scanProgress(s.activity, ev)) changed = true;

    if (changed) {
      save();
      notify();
      if (rec.outbox.length) schedule(debounceMs);
    }
  }

  /** So tiến độ lộ trình với bóng thứ hai => sự kiện. Trả true nếu có thay đổi. */
  function scanProgress(activity: Record<string, number>, ev: (body: NewSyncEvent) => SyncEvent): boolean {
    const p = progressStore.getState();
    const sh = pshadow();
    let changed = false;
    for (const [day, raw] of Object.entries(p.xpByDay)) {
      const value = Math.round(raw);
      let delta = value - Math.round(sh.xpByDay[day] ?? 0);
      if (delta === 0) continue;
      sh.xpByDay[day] = value;
      changed = true;
      // khóa ngày hỏng không gửi (một sự kiện sai làm cả lô bị 400 mãi); số âm (không xảy ra) bỏ qua
      if (!DAY_RE.test(day)) continue;
      while (delta > 0) {
        const amount = Math.min(XP_EVENT_MAX, delta);
        push(ev({ type: 'xp.add', source: 'path', amount, day }));
        delta -= amount;
      }
    }
    for (const [lessonId, l] of Object.entries(p.lessons)) {
      const score = scoreOf(l.best);
      if ((sh.lessons[lessonId] ?? -1) >= score) continue;
      sh.lessons[lessonId] = score;
      changed = true;
      if (lessonId.length >= 1 && lessonId.length <= 80) push(ev({ type: 'lesson.progress', lessonId, status: 'completed', score }));
    }
    for (const unit of Object.keys(p.testedOut)) {
      if (sh.testedOut.includes(unit)) continue;
      sh.testedOut.push(unit);
      changed = true;
      const lessonId = TESTOUT + unit;
      if (lessonId.length <= 80) push(ev({ type: 'lesson.progress', lessonId, status: 'completed', score: 100 }));
    }
    for (const day of p.frozenDays) {
      if (sh.frozenDays.includes(day)) continue;
      sh.frozenDays.push(day);
      changed = true;
      if (DAY_RE.test(day)) push(ev({ type: 'day.mark', day, freezeUsed: true }));
    }
    const need = p.dailyGoal * 60;
    for (const [day, seconds] of Object.entries(activity)) {
      if (!(seconds >= need) || sh.goalDays.includes(day)) continue;
      sh.goalDays.push(day);
      changed = true;
      if (DAY_RE.test(day)) push(ev({ type: 'day.mark', day, goalMet: true }));
    }
    const sentBadges = (sh.badges ??= []);
    for (const [key, b] of Object.entries(p.badges)) {
      if (sentBadges.includes(key)) continue;
      sentBadges.push(key);
      changed = true;
      if (/^[\w.:-]{1,60}$/.test(key)) push(ev({ type: 'achievement.earn', key, at: b.at }));
    }
    const scalars = scalarsOf(p);
    if (scalars !== sh.scalars) {
      sh.scalars = scalars;
      changed = true;
      push(ev({ type: 'progress.set', lessonsDone: Math.max(0, Math.floor(p.lessonsDone)), freezes: Math.max(0, Math.min(2, p.freezes)), dailyGoal: p.dailyGoal }));
    }
    return changed;
  }

  /** Áp phần tiến độ lộ trình của ảnh chụp (server là nguồn chuẩn cho tổng XP và các cờ ngày) */
  function applyProgress(snap: ProgressSnapshot, replace: boolean) {
    const p = progressStore.getState();
    const nowIso = now().toISOString();
    const lessons: Record<string, LessonRecord> = replace ? {} : { ...p.lessons };
    const testedOut: Record<string, string> = replace ? {} : { ...p.testedOut };
    for (const l of snap.lessons ?? []) {
      if (l.status !== 'completed') continue;
      if (l.lessonId.startsWith(TESTOUT)) {
        const unit = l.lessonId.slice(TESTOUT.length);
        testedOut[unit] ??= l.completedAt ?? nowIso;
        continue;
      }
      const best = Math.max(0, Math.min(1, (l.bestScore ?? 0) / 100));
      const cur = lessons[l.lessonId];
      lessons[l.lessonId] = cur ? { ...cur, best: Math.max(cur.best, best) } : { best, times: 1, at: l.completedAt ?? nowIso };
    }
    const flags = snap.dayFlags ?? { goalMet: [], frozen: [] };
    const frozenDays = [...new Set([...(replace ? [] : p.frozenDays), ...flags.frozen])].sort();
    const ps = snap.progressState ?? null;
    // huy hiệu: hợp (không bao giờ mất); về từ server => coi như đã báo (không thông báo lại trên máy này)
    const badges: ProgressData['badges'] = replace ? {} : { ...p.badges };
    for (const a of snap.achievements ?? []) badges[a.key] ??= { at: a.earnedAt, seen: true };
    const next: Partial<ProgressData> & { questEpoch?: number } = {
      // hàng đợi đã rỗng khi áp => mọi XP của máy này đã có trên server; XP máy khác về theo
      xpByDay: snap.xp ? { ...snap.xp.byDay } : p.xpByDay,
      lessons,
      testedOut,
      frozenDays,
      badges,
      ...(ps
        ? { lessonsDone: ps.lessonsDone, freezes: ps.freezes, dailyGoal: ps.dailyGoal }
        : replace
          ? { lessonsDone: Object.keys(lessons).length, freezes: 0, dailyGoal: initialProgress().dailyGoal }
          : {}),
      ...(replace ? { mistakes: [], toneStats: {}, lessonsByDay: {}, knownAt: {}, toneWeek: null,
        dailyQuest: undefined, questEpoch: p.questEpoch + 1 } : {})
    };
    progressStore.setState(next);
    const goalDays = [...new Set([...(replace ? [] : pshadow().goalDays), ...flags.goalMet])];
    // bóng huy hiệu = đã gửi trước đó ∪ server có; KHÔNG lấy từ store (subscriber có thể vừa trao huy hiệu mới
    // ngay trong lúc áp — huy hiệu đó phải còn được gửi ở lần quét sau)
    const sentBadges = [...new Set([...(replace ? [] : (pshadow().badges ?? [])), ...(snap.achievements ?? []).map((a) => a.key)])];
    rec.progressShadow = { ...progressShadowOf(progressStore.getState(), goalDays), badges: sentBadges };
  }

  function schedule(ms: number) {
    if (stopped || pausedReason) return;
    clearTimeout(timer);
    timer = setTimeout(() => void flush(), ms);
  }

  /** Áp ảnh chụp server vào store + bóng cùng lúc (không sinh sự kiện vọng lại). replace = thay hẳn thẻ */
  function applySnapshot(snap: ProgressSnapshot, replace: boolean) {
    applying = true;
    try {
      const s = learnerStore.getState();
      const srs: Record<string, SrsCard> = replace ? {} : { ...s.srs };
      for (const c of snap.srs) srs[c.itemRef] = { ...c };
      const activity: Record<string, number> = replace ? {} : { ...s.activity };
      for (const [d, sec] of Object.entries(snap.activity)) activity[d] = Math.max(activity[d] ?? 0, sec);
      // Đồng ý: server là nguồn đúng (ảnh chụp chỉ được áp khi hàng đợi đã trống, nên mọi đồng ý/rút lại
      // của máy này đã lên server) => rút lại ở máy khác cũng có hiệu lực ở máy này.
      const consents: Record<string, boolean> = {};
      const stale = snap.consents.filter(({ key, version }) => Number(version) < Number(CONSENT_VERSIONS[key]));
      for (const key of Object.keys(CONSENT_VERSIONS)) {
        if (!stale.some((c) => c.key === key)) refreshedConsents.delete(`${snap.userId}/${key}`);
      }
      for (const c of snap.consents) if (!stale.includes(c)) consents[c.key] = true;
      for (const { key } of stale) {
        // Hộp AI v3 đã có thông báo về ảnh. Bản camera cũ chỉ hợp lệ khi cả hai quyền có trên server.
        const cameraCovered = key === 'camera' && consents['aiProviders.v3'] && (replace || s.consents.camera !== false);
        if (cameraCovered || (!replace && s.consents[key] === true)) consents[key] = true;
      }
      if (!replace) {
        for (const key of ['live', 'liveVideo']) {
          if (!consents[key] && s.consents[key] !== undefined) consents[key] = false;
        }
        if (!consents.camera && s.consents.camera === false) consents.camera = false;
      }
      const attempts = replace || snap.attempts.length >= s.attempts.length ? snap.attempts.map((a) => ({ ...a })) : s.attempts;
      const initialProfile = learnerStore.getInitialState().profile;
      const localProfile = replace ? initialProfile : s.profile;
      learnerStore.setState({
        // skipIntro lưu theo máy: snapshot cùng tài khoản giữ lựa chọn, đổi tài khoản lấy giá trị mặc định.
        profile: snap.profile ? { ...snap.profile, skipIntro: localProfile.skipIntro } : localProfile,
        preferences: snap.preferences ? { ...snap.preferences } : s.preferences,
        // Ngôn ngữ lấy từ tài khoản cũng là lựa chọn của người học.
        languageChosen: s.languageChosen || (snap.preferences?.uiLanguage ?? s.preferences.uiLanguage) !== s.preferences.uiLanguage,
        srs,
        activity,
        consents,
        cameraConsentNeedsRefresh: false,
        attempts
      });
      applyProgress(snap, replace);
      rec.shadow = shadowOf(learnerStore.getState());
      rec.owner = snap.userId;
      // Server giữ bản ghi cũ khi cấp lại khóa đã có => phải rút bản cũ trước rồi mới cấp bản mới (một lần mỗi phiên, tránh lặp)
      for (const { key } of stale) {
        const refreshKey = `${snap.userId}/${key}`;
        if (refreshedConsents.has(refreshKey)) continue;
        refreshedConsents.add(refreshKey);
        const at = now().toISOString();
        push({ type: 'consent.revoke', key, clientEventId: uuid(), at });
        if (consents[key]) push({ type: 'consent.grant', key, version: CONSENT_VERSIONS[key], clientEventId: uuid(), at });
      }
      save();
    } finally {
      applying = false;
    }
  }

  async function replaceFromServer() {
    const res = await opts.transport.push([]);
    applySnapshot(res.snapshot, true);
    rec.replacePending = false;
    rec.lastSyncAt = now().toISOString();
    save();
  }

  /**
   * Dữ liệu máy sang chủ mới: tải lại toàn bộ dưới tài khoản này. `progress.set` ghi đè ở server (lần ghi mới thắng), nên
   * lấy số lớn hơn như `merge.ts` của Gateway: máy 2 bài gộp vào tài khoản 30 bài không làm tài khoản tụt còn 2.
   */
  function takeOver(snap: ProgressSnapshot) {
    rec.owner = snap.userId;
    rec.shadow = shadowOf(learnerStore.getInitialState());
    rec.progressShadow = initialProgressShadow();
    const ps = snap.progressState;
    if (ps) {
      const p = progressStore.getState();
      applying = true;
      try {
        progressStore.setState({ lessonsDone: Math.max(p.lessonsDone, ps.lessonsDone), freezes: Math.max(p.freezes, ps.freezes), dailyGoal: ps.dailyGoal });
      } finally {
        applying = false;
      }
    }
    save();
    scan();
  }

  async function doFlush(pull: boolean): Promise<boolean> {
    if (switching || pausedReason) return false;
    if (!rec.outbox.length && !pull && !rec.replacePending && !rec.verifyOwner) return true;
    syncing = true;
    notify();
    try {
      if (rec.replacePending) {
        await replaceFromServer();
        rec.verifyOwner = false;
        error = null;
        backoff = 0;
        return true;
      }
      if (rec.verifyOwner) {
        const { snapshot } = await opts.transport.push([]);
        if (rec.owner && rec.owner !== snapshot.userId && rec.mergeFrom !== rec.owner) {
          rec.outbox = [];
          takeOver(snapshot);
        }
        rec.verifyOwner = false;
        save();
      }
      do {
        const batch = rec.outbox.slice(0, BATCH);
        const res = await opts.transport.push(batch);
        const done = new Set([...res.accepted, ...res.duplicates]);
        rec.outbox = rec.outbox.filter((e) => !done.has(e.clientEventId));
        rec.lastSyncAt = now().toISOString();
        if (rec.outbox.length) continue;

        // Vẫn gửi thành công vào chính khách => server chắc chắn CHƯA gộp (khách đã gộp bị xóa, mọi request của nó bị từ chối):
        // bỏ dấu gộp dở, nếu không lần đổi chủ sau (khách bị xóa ở máy khác => khách mới) sẽ bị coi nhầm là gộp và không tải lại dữ liệu
        if (rec.mergeFrom && rec.owner === res.snapshot.userId) rec.mergeFrom = null;
        if (rec.owner && rec.owner !== res.snapshot.userId && rec.mergeFrom === rec.owner) {
          // Phản hồi gộp bị mất nhưng server đã gộp; phiên giờ là tài khoản đích: nhận chủ mới, GIỮ bóng (dữ liệu máy đã ở
          // trên khách => đã được gộp vào đích; hàng đợi vừa gửi giữ nguyên clientEventId nên không cộng hai lần)
          rec.owner = res.snapshot.userId;
          rec.mergeFrom = null;
        } else if (rec.owner && rec.owner !== res.snapshot.userId) {
          // Phiên đã chuyển sang tài khoản khách MỚI (tài khoản cũ bị xóa ở máy khác): tải lại toàn bộ dữ liệu máy
          takeOver(res.snapshot);
          if (rec.outbox.length) continue;
        }
        applySnapshot(res.snapshot, false);
      } while (rec.outbox.length && !stopped);
      error = null;
      backoff = 0;
      return true;
    } catch (err) {
      error = (err as { kind?: string }).kind ?? 'error';
      if (error === 'update-required') {
        pausedReason = 'update-required'; // 426: thử lại vô ích tới khi cập nhật (Host gọi resumeSync nếu cần)
        return false;
      }
      backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
      schedule(backoff);
      return false;
    } finally {
      syncing = false;
      save();
      notify();
    }
  }

  function flush(o: { pull?: boolean; newOwner?: boolean } = {}): Promise<boolean> {
    clearTimeout(timer);
    if (o.newOwner) {
      rec.verifyOwner = true;
      save();
      if (inflight) return inflight.catch(() => false).then(() => flush({ pull: o.pull }));
    }
    inflight ??= doFlush(Boolean(o.pull)).finally(() => {
      inflight = null;
    });
    const p = inflight;
    // Đăng xuất đang chờ mạng: lần gửi thành công đầu tiên (online, thử lại theo backoff…) hoàn tất đăng xuất
    void p.then((ok) => {
      // Chỉ khi đã có callback logout (nằm trong RAM): mở lại app, Host chưa kịp gọi lại signOut(logout) thì KHÔNG xóa dữ liệu
      // máy mà bỏ qua thu hồi token (phiên vẫn sống trên server)
      if (ok && rec.signOutPending && signOutLogout && !signingOut && !stopped) void runSignOut();
    });
    return p;
  }

  /** Xóa dữ liệu học trên máy sau `fn` (DELETE /v1/me, logout). `requireEmpty`: còn sự kiện chưa gửi thì KHÔNG xóa. */
  async function wipeLocal(fn: (() => Promise<unknown>) | undefined, requireEmpty: boolean): Promise<boolean> {
    switching = true;
    clearTimeout(timer);
    try {
      await inflight?.catch(() => undefined);
      if (requireEmpty && rec.outbox.length) return false; // có sự kiện mới chen vào giữa lúc đẩy và lúc xóa
      wiping = true;
      await fn?.();
      applying = true;
      try {
        learnerStore.getState().reset();
        // tiến độ lộ trình (XP, bài đã xong, đóng băng, cài đặt nhắc) lưu ở khóa riêng: xóa cùng lúc
        progressStore.getState().resetProgress();
      } finally {
        applying = false;
      }
      rec = { ...fresh(), shadow: shadowOf(learnerStore.getState()) };
      error = null;
      try {
        opts.onLocalReset?.();
      } catch {
        /* hủy nhắc lỗi không chặn việc xóa */
      }
      return true;
    } finally {
      wiping = false;
      switching = false;
      save();
      notify();
    }
  }

  async function signOutOnce(): Promise<SignOutResult> {
    for (let i = 0; i < 3; i++) {
      const ok = await flush();
      if (!rec.signOutPending) return 'cancelled';
      if (!ok) return 'waiting-network';
      if (rec.outbox.length) continue; // thay đổi mới trong lúc gửi: gửi tiếp
      try {
        if (await wipeLocal(signOutLogout, true)) {
          signOutLogout = undefined;
          return 'done';
        }
      } catch (err) {
        // logout lỗi (mạng rớt đúng lúc): chưa xóa gì, thử lại khi có mạng
        error = (err as { kind?: string }).kind ?? 'error';
        backoff = Math.min(60_000, backoff ? backoff * 3 : 5_000);
        schedule(backoff);
        notify();
        return rec.signOutPending ? 'waiting-network' : 'cancelled';
      }
    }
    if (rec.signOutPending) schedule(debounceMs);
    return rec.signOutPending ? 'waiting-network' : 'cancelled';
  }

  function runSignOut(): Promise<SignOutResult> {
    signingOut ??= signOutOnce().finally(() => {
      signingOut = null;
    });
    return signingOut;
  }

  /** Phản hồi có thể đã mất sau khi server làm xong (mạng rớt / quá giờ / 5xx) — khác lỗi chắc chắn bị từ chối (409, 401…) */
  const maybeLost = (err: unknown) => {
    const kind = (err as { kind?: string } | null)?.kind;
    return kind === undefined || kind === 'offline' || kind === 'timeout' || kind === 'server';
  };

  const unsubscribe = learnerStore.subscribe(() => scan());
  const unsubscribeProgress = progressStore.subscribe(() => scan());
  const onOnline = () => void flush();
  const onHidden = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') void flush();
  };
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onHidden);
  }

  const engine = {
    flush,
    async pullAndReplace(switchAccount?: () => Promise<unknown>) {
      // Đang bắt buộc cập nhật: /v1/sync sẽ bị 426 NGAY SAU khi đã đổi tài khoản => không bắt đầu
      if (pausedReason) throw Object.assign(new Error('sync paused'), { kind: pausedReason });
      switching = true;
      clearTimeout(timer);
      try {
        await inflight?.catch(() => undefined);
        await switchAccount?.();
        rec.outbox = [];
        rec.replacePending = true;
        save();
        try {
          await replaceFromServer();
        } catch (err) {
          // Tài khoản đã đổi nhưng chưa kéo được dữ liệu: sẽ tự kéo + thay khi có mạng (không tải dữ liệu cũ lên)
          error = (err as { kind?: string }).kind ?? 'error';
          backoff = 5_000;
          schedule(backoff);
          throw err;
        }
        error = null;
      } finally {
        switching = false;
        save();
        notify();
        if (rec.outbox.length) schedule(debounceMs);
      }
    },
    async resetLocal(deleteAccount?: () => Promise<unknown>) {
      await wipeLocal(deleteAccount, false);
    },
    async mergeInto(switchAccount: () => Promise<{ userId: string }>, o: { guestGone?: boolean } = {}) {
      if (!o.guestGone) {
        // 1. Đẩy hết hàng đợi lên khách. Không được => dừng TRƯỚC khi gộp (hàng đợi còn nguyên, thử lại được)
        for (let i = 0; i < 3 && (rec.outbox.length || i === 0); i++) {
          if (!(await flush())) throw Object.assign(new Error('sync failed before merge'), { kind: error ?? 'offline' });
        }
        if (rec.outbox.length) throw Object.assign(new Error('sync queue not drained before merge'), { kind: 'pending' });
      }
      switching = true;
      clearTimeout(timer);
      try {
        await inflight?.catch(() => undefined);
        rec.mergeFrom = rec.owner;
        save();
        let target: { userId: string };
        try {
          target = await switchAccount();
        } catch (err) {
          // Bị từ chối chắc chắn (vé hỏng, đích chờ xóa…) => không còn gộp dở. Mạng rớt => có thể server đã gộp: giữ dấu
          if (!maybeLost(err)) rec.mergeFrom = null;
          throw err;
        }
        // 3. Đổi chủ ngay khi có token đích (tắt app lúc này: lần mở sau chỉ gửi nốt + kéo, không tải lại dữ liệu máy)
        rec.owner = target.userId;
        rec.mergeFrom = null;
      } finally {
        switching = false;
        save();
        notify();
      }
      // 4. Kéo dữ liệu đã gộp (gửi nốt sự kiện phát sinh trong lúc gộp). Lỗi mạng => engine tự thử lại theo backoff
      await flush({ pull: true });
    },
    startPeriodicPull(intervalMs = 300_000) {
      const tick = async () => {
        if (stopped || switching || pausedReason || rec.signOutPending) return;
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        // chưa có tài khoản trên máy => không kéo (kéo sẽ tạo khách lười)
        const has = opts.hasAccount ? await opts.hasAccount().catch(() => false) : true;
        if (has && !stopped && !switching) void flush({ pull: true });
      };
      const id = setInterval(() => void tick(), intervalMs);
      const onVisible = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') void tick();
      };
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
      const cleanup = () => {
        clearInterval(id);
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
        cleanups.delete(cleanup);
      };
      cleanups.add(cleanup);
      return cleanup;
    },
    async signOut(logout?: () => Promise<unknown>) {
      if (logout) signOutLogout = logout;
      if (!rec.signOutPending) {
        rec.signOutPending = true;
        save();
        notify();
      }
      return runSignOut();
    },
    cancelSignOut() {
      if (!rec.signOutPending || wiping) return false;
      rec.signOutPending = false;
      signOutLogout = undefined;
      save();
      notify();
      return true;
    },
    /**
     * Đăng xuất mà GIỮ tiến độ trên máy (tài khoản bị khóa: không gửi được hàng đợi, mà xóa thì không lấy lại được).
     * `signOut` thường không dùng được: chờ gửi hết rồi mới xóa. Sau khi thu hồi phiên, dựng lại hàng đợi từ toàn bộ
     * dữ liệu máy để phiên khách kế tiếp nhận đúng MỘT lần. `logout` lỗi thì không đổi gì.
     */
    async signOutKeepLocal(logout: () => Promise<unknown>) {
      switching = true;
      clearTimeout(timer);
      try {
        await inflight?.catch(() => undefined);
        // Đăng xuất chờ mạng cũ mà còn sống thì sẽ XÓA dữ liệu ở lần gửi thành công kế tiếp
        rec.signOutPending = false;
        signOutLogout = undefined;
        save();
        await logout();
        rec = { ...fresh(), shadow: shadowOf(learnerStore.getInitialState()) };
        error = null;
        backoff = 0;
      } finally {
        switching = false;
        save();
        notify();
      }
      scan();
    },
    status,
    onStatus(cb: (s: SyncStatus) => void) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      [...cleanups].forEach((c) => c());
      unsubscribe();
      unsubscribeProgress();
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', onOnline);
        document.removeEventListener('visibilitychange', onHidden);
      }
      if (current === engine) current = null;
    },
    wake() {
      if (rec.outbox.length || rec.replacePending) schedule(0);
    },
    enqueue(e: NewSyncEvent) {
      push({ ...e, clientEventId: uuid(), at: e.at ?? now().toISOString() } as SyncEvent);
      save();
      notify();
      schedule(debounceMs);
    }
  };
  current = engine;

  if (rec.cameraConsentVersion !== CONSENT_VERSIONS.camera) {
    // Bỏ cấp quyền camera cũ còn kẹt offline. Nếu từng cấp lên server, đợi ảnh chụp để kiểm tra AI v3.
    rec.outbox = rec.outbox.filter((e) => e.type !== 'consent.grant' || e.key !== 'camera' || e.version === CONSENT_VERSIONS.camera);
    const { consents, cameraConsentNeedsRefresh } = learnerStore.getState();
    if (consents.camera === true || cameraConsentNeedsRefresh) {
      rec.shadow.consents = rec.shadow.consents.filter((key) => key !== 'camera');
    }
    rec.cameraConsentVersion = CONSENT_VERSIONS.camera;
    save();
  }
  // Lần quét đầu: bắt mọi thay đổi chưa vào hàng đợi; có tài khoản thì kéo dữ liệu máy khác về
  scan();
  void (async () => {
    const has = opts.hasAccount ? await opts.hasAccount().catch(() => false) : true;
    if (stopped) return;
    if (has || rec.outbox.length || rec.replacePending) void flush({ pull: has });
  })();

  return engine;
}
