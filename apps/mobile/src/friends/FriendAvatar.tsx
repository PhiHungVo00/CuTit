/**
 * Ảnh Bạn bè như Web: Gateway kiểm quyền của cặp ở mỗi lượt đọc, chỉ giữ data URI
 * trong vòng đời thẻ đang hiện. Không lưu vào ảnh máy/AsyncStorage hay cache dùng chung.
 */
import { useEffect, useState } from 'react';
import { AppState, Image, StyleSheet, Text, View } from 'react-native';
import { send } from '@vietlearning/api-client';
import {
  AVATAR_MAX_BYTES, AVATAR_NO_CONTENT, AvatarContentTypeSchema, AvatarParamsSchema,
  DILIGENCE_AVATAR_PATH, DiligenceAvatarParamsSchema, FRIEND_AVATAR_PATH, ME_AVATAR_PATH, REQUEST_AVATAR_PATH, SUGGESTION_AVATAR_PATH, USER_AVATAR_PATH,
} from '@vietlearning/contracts/api/avatar';
import { FriendSuggestionIdSchema } from '@vietlearning/contracts/api/friend-suggestions';
import { onAccountLocked, session } from '../auth/session';
import { theme } from '../theme';

export type FriendAvatarTarget =
  | { kind: 'own' }
  | { kind: 'friend'; id: string }
  /** người đang mời mình, theo mã lời mời */
  | { kind: 'request'; id: string }
  /** người được gợi ý, theo mã gợi ý */
  | { kind: 'suggestion'; id: string }
  | { kind: 'diligence'; id: string; side: 'self' | 'peer' }
  /** ảnh người dùng theo userId (hộp thư, chat, nhóm, màn gọi) */
  | { kind: 'user'; id: string };

const REFRESH_MS = 15_000;
const AVATAR_WINDOW_MS = 60_000;
const AVATAR_BUDGET = 90; // Gateway has a separate 120/min limit per avatar GET route.
const AVATAR_CONCURRENCY = 3;
type AvatarRoute = FriendAvatarTarget['kind'];
type AvatarRequest = {
  signal: AbortSignal;
  run(): Promise<string | null>;
  resolve(src: string | null): void;
  reject(error: unknown): void;
  abort(): void;
};

/**
 * One in-memory scheduler for mounted portraits. Only starts/deadlines and
 * cancellable request closures are retained, never portrait bytes or a separate account cache.
 * Each route has its own rolling budget/backoff, with overall concurrency 3.
 */
export function createFriendAvatarScheduler() {
  const routes: readonly AvatarRoute[] = ['own', 'friend', 'request', 'suggestion', 'diligence', 'user'];
  const makeBucket = () => ({ starts: [] as number[], queued: [] as AvatarRequest[], retryAt: 0 });
  const buckets: Record<AvatarRoute, ReturnType<typeof makeBucket>> = {
    own: makeBucket(), friend: makeBucket(), request: makeBucket(), suggestion: makeBucket(), diligence: makeBucket(), user: makeBucket(),
  };
  let inFlight = 0;
  let cursor = 0;
  let wake: ReturnType<typeof setTimeout> | undefined;

  const pump = () => {
    if (wake !== undefined) { clearTimeout(wake); wake = undefined; }
    while (inFlight < AVATAR_CONCURRENCY) {
      const now = Date.now();
      let earliest = Infinity;
      let chosen: { bucket: ReturnType<typeof makeBucket>; job: AvatarRequest } | undefined;
      // Round robin across routes; FIFO within each route (a queued portrait is
      // not re-enqueued every 15s, so long rosters cannot starve later entries).
      for (let step = 0; step < routes.length; step++) {
        const index = (cursor + step) % routes.length;
        const bucket = buckets[routes[index]!];
        bucket.starts = bucket.starts.filter(at => at > now - AVATAR_WINDOW_MS);
        if (!bucket.queued.length) continue;
        const eligibleAt = Math.max(bucket.retryAt,
          bucket.starts.length >= AVATAR_BUDGET ? bucket.starts[0]! + AVATAR_WINDOW_MS : 0);
        if (eligibleAt > now) {
          earliest = Math.min(earliest, eligibleAt);
          continue;
        }
        const job = bucket.queued.shift()!;
        if (job.signal.aborted) {
          job.signal.removeEventListener('abort', job.abort);
          job.resolve(null);
          // Aborts are normally removed immediately; keep scanning this route.
          step--;
          continue;
        }
        chosen = { bucket, job };
        cursor = (index + 1) % routes.length;
        break;
      }
      if (!chosen) {
        if (Number.isFinite(earliest)) wake = setTimeout(pump, Math.max(1, earliest - now));
        return;
      }

      const { bucket, job } = chosen;
      bucket.starts.push(now);
      inFlight++;
      const finished = () => {
        job.signal.removeEventListener('abort', job.abort);
        inFlight--;
        pump();
      };
      void Promise.resolve().then(() => job.signal.aborted ? null : job.run()).then(src => {
        job.resolve(job.signal.aborted ? null : src);
        finished();
      }, error => {
        if ((error as { status?: number } | null)?.status === 429) {
          bucket.retryAt = Math.max(bucket.retryAt, Date.now() + AVATAR_WINDOW_MS);
        }
        if (job.signal.aborted) job.resolve(null);
        else job.reject(error);
        finished();
      });
    }
  };

  return (route: AvatarRoute, signal: AbortSignal, run: AvatarRequest['run']): Promise<string | null> =>
    new Promise((resolve, reject) => {
      if (signal.aborted) { resolve(null); return; }
      const bucket = buckets[route];
      const job: AvatarRequest = {
        signal, run, resolve, reject,
        abort() {
          const index = bucket.queued.indexOf(job);
          if (index < 0) return; // in-flight fetch owns the same abort signal
          bucket.queued.splice(index, 1);
          signal.removeEventListener('abort', job.abort);
          resolve(null);
          pump();
        },
      };
      bucket.queued.push(job);
      signal.addEventListener('abort', job.abort, { once: true });
      if (signal.aborted) job.abort();
      else pump();
    });
}

const scheduleAvatar = createFriendAvatarScheduler();

export function friendAvatarPath(target: FriendAvatarTarget): string | null {
  if (target.kind === 'own') return '/v1' + ME_AVATAR_PATH;
  if (target.kind === 'friend') {
    const parsed = AvatarParamsSchema.safeParse({ id: target.id });
    return parsed.success ? '/v1' + FRIEND_AVATAR_PATH.replace(':id', parsed.data.id) : null;
  }
  if (target.kind === 'request') {
    const parsed = AvatarParamsSchema.safeParse({ id: target.id });
    return parsed.success ? '/v1' + REQUEST_AVATAR_PATH.replace(':id', parsed.data.id) : null;
  }
  if (target.kind === 'suggestion') {
    const parsed = FriendSuggestionIdSchema.safeParse(target.id);
    return parsed.success ? '/v1' + SUGGESTION_AVATAR_PATH.replace(':id', parsed.data) : null;
  }
  if (target.kind === 'user') {
    const parsed = AvatarParamsSchema.safeParse({ id: target.id });
    return parsed.success ? '/v1' + USER_AVATAR_PATH.replace(':id', parsed.data.id) : null;
  }
  const parsed = DiligenceAvatarParamsSchema.safeParse({ id: target.id, side: target.side });
  return parsed.success ? '/v1' + DILIGENCE_AVATAR_PATH.replace(':id', parsed.data.id).replace(':side', parsed.data.side) : null;
}

function dataUri(blob: Blob, mime: 'image/jpeg' | 'image/webp', signal: AbortSignal): Promise<string | null> {
  return new Promise(resolve => {
    if (signal.aborted || !blob.size || blob.size > AVATAR_MAX_BYTES) { resolve(null); return; }
    const reader = new FileReader();
    let finished = false;
    const finish = (src: string | null) => {
      if (finished) return;
      finished = true;
      signal.removeEventListener('abort', cancel);
      reader.onload = null;
      reader.onerror = null;
      reader.onabort = null;
      resolve(src);
    };
    const cancel = () => {
      finish(null);
      try { reader.abort(); } catch { /* already complete */ }
    };
    reader.onload = () => {
      const prefix = `data:${mime};base64,`;
      const result = reader.result;
      const valid = typeof result === 'string' && result.startsWith(prefix) &&
        result.length <= prefix.length + Math.ceil(AVATAR_MAX_BYTES * 4 / 3) + 4 &&
        /^[A-Za-z0-9+/]+={0,2}$/.test(result.slice(prefix.length));
      finish(!signal.aborted && valid ? result : null);
    };
    reader.onerror = () => finish(null);
    reader.onabort = () => finish(null);
    signal.addEventListener('abort', cancel, { once: true });
    if (signal.aborted) { cancel(); return; }
    try { reader.readAsDataURL(blob); } catch { finish(null); }
  });
}

type PortraitOwner = { userId: string; kind: 'guest' | 'account' };
const sameViewer = (a: PortraitOwner, b: PortraitOwner) => a.userId === b.userId && a.kind === b.kind;

/** Cả yêu cầu đầu và lần thử lại sau 401 phải cùng người xem đã bắt đầu thao tác. */
export async function loadFriendAvatar(target: FriendAvatarTarget, signal: AbortSignal,
  expected?: PortraitOwner): Promise<string | null> {
  const path = friendAvatarPath(target);
  if (!path || signal.aborted) return null;
  const viewer = await session.info();
  if (!viewer || signal.aborted || session.blockedReason() || (expected && !sameViewer(viewer, expected))) return null;
  try {
    const response = await send(path, 'GET', undefined, signal, 'image/webp, image/jpeg', false, {
      getToken: rejected => session.getUserToken(viewer, rejected), cache: 'no-store',
    });
    if (signal.aborted || response.status === AVATAR_NO_CONTENT || response.status !== 200) return null;
    const mime = AvatarContentTypeSchema.safeParse(response.headers.get('content-type'));
    if (!mime.success) return null;
    const blob = await response.blob();
    let src: string | null;
    try {
      src = await dataUri(blob, mime.data, signal);
    } finally {
      // React Native Blob retains native bytes until released; dispose even on abort/error.
      try { (blob as Blob & { close?: () => void }).close?.(); } catch { /* already released */ }
    }
    if (!src || signal.aborted) return null;
    const after = await session.info();
    return src && !signal.aborted && !session.blockedReason() &&
      after?.userId === viewer.userId && after.kind === viewer.kind ? src : null;
  } catch (e) {
    if (signal.aborted || (e as { status?: number } | null)?.status === 404) return null;
    throw e;
  }
}

type Props = {
  name: string;
  size?: 'profile' | 'rank';
  /** cạnh, khi khác hai cỡ trên */
  px?: number;
} & FriendAvatarTarget;

export function FriendAvatar(props: Props) {
  const { name, kind, size = 'profile', px } = props;
  // Ảnh cạnh lời mời và gợi ý đọc một lần: mời hay chấp nhận xong thì máy chủ không cho đọc nữa, đọc lại sẽ mất ảnh đang hiện.
  const once = kind === 'request' || kind === 'suggestion';
  const id = kind === 'own' ? undefined : props.id;
  const side = kind === 'diligence' ? props.side : undefined;
  const key = [kind, id, side].join(':');
  const [value, setValue] = useState<{ key: string; src: string; expiresAt: number } | null>(null);

  useEffect(() => {
    setValue(null);
    const target: FriendAvatarTarget | null = kind === 'own' ? { kind }
      : (kind === 'friend' || kind === 'request' || kind === 'suggestion' || kind === 'user') && id ? { kind, id }
      : kind === 'diligence' && id && side ? { kind, id, side } : null;
    if (!target || !friendAvatarPath(target)) return;

    let alive = true;
    let changed = false;
    let active = AppState.currentState === 'active';
    let controller: AbortController | undefined;
    let owner: PortraitOwner | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cancelTimer = () => {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
    };
    const stop = () => {
      cancelTimer();
      controller?.abort();
      controller = undefined;
      if (alive) setValue(null);
    };
    const allowed = () => alive && !changed && active && !session.blockedReason();
    const refresh = async () => {
      if (!allowed()) { stop(); return; }
      if (controller) return; // already queued or reading; no duplicate job
      cancelTimer();
      // Mỗi ảnh chỉ sống 15 giây sau lần được cấp quyền. Chờ ngân sách
      // hoặc mạng chậm vẫn hiện chữ cái, không kéo dài ảnh cũ.
      setValue(null);
      const current = new AbortController();
      controller = current;
      try {
        // Chốt người xem trước khi xếp hàng, rồi kiểm lại ngay trước GET.
        const viewer = await session.info();
        if (!allowed() || controller !== current || current.signal.aborted || !viewer) return;
        if (owner && !sameViewer(owner, viewer)) { changed = true; stop(); return; }
        const expected: PortraitOwner = owner ??= { userId: viewer.userId, kind: viewer.kind };
        const src = await scheduleAvatar(kind, current.signal,
          () => loadFriendAvatar(target, current.signal, expected));
        if (allowed() && controller === current && !current.signal.aborted) {
          setValue(src ? { key, src, expiresAt: once ? Infinity : Date.now() + REFRESH_MS } : null);
        }
      } catch {
        if (allowed() && controller === current && !current.signal.aborted) setValue(null);
      } finally {
        if (controller === current) {
          controller = undefined;
          if (allowed() && !once) timer = setTimeout(() => { void refresh(); }, REFRESH_MS);
        }
      }
    };

    const invalidate = () => { changed = true; stop(); };
    const unsubscribe = session.onUserChange(invalidate);
    const unlock = onAccountLocked?.(invalidate);
    const app = AppState.addEventListener('change', state => {
      active = state === 'active';
      if (once && !controller) return;
      if (active) void refresh();
      else stop();
    });
    void refresh();
    return () => {
      alive = false;
      stop();
      app.remove();
      unsubscribe();
      unlock?.();
    };
  }, [id, kind, side, key, once]);

  const initial = Array.from(name.trim())[0]?.toUpperCase() || '?';
  const src = value?.key === key && value.expiresAt > Date.now() ? value.src : null;
  const avatarStyle = [styles.avatar, size === 'rank' && styles.rank, px ? { width: px, height: px, borderRadius: px / 2 } : null];
  return (
    <View style={avatarStyle} accessible={false}>
      {src ? <Image testID="friend-avatar-image" accessible={false} source={{ uri: src, cache: 'reload' }}
        resizeMode="cover" style={styles.image}
        onError={() => setValue(current => current?.key === key && current.src === src ? null : current)} />
        : <Text testID="friend-avatar-initial" style={[styles.initial, px ? { fontSize: px / 3, lineHeight: px / 2.4 } : null]}>{initial}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  avatar: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: theme.colors.surface2,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  },
  rank: { width: 36, height: 36, borderRadius: 18 },
  image: { width: '100%', height: '100%' },
  initial: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 16, lineHeight: 20,
    color: theme.colors.ink, includeFontPadding: false },
});
