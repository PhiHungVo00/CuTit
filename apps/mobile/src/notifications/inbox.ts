import { request } from '@vietlearning/api-client';
import { listMyFeedback } from '@vietlearning/api-client/feedback';
import { FriendRequestListSchema } from '@vietlearning/contracts/api/friends';
import { ANNOUNCEMENTS_PATH, AnnouncementListResponseSchema } from '@vietlearning/contracts/api/broadcasts';
import { PROFILE_NOTICES_PATH, ProfileNoticesResponseSchema } from '../../../../packages/contracts/src/api/profileNotice';

export type InboxItem = {
  id: string;
  at: string;
  to: string;
  unread: boolean;
} & (
  | { kind: 'friend'; name: string }
  | { kind: 'avatar' | 'name' }
  | { kind: 'feedback'; body: string }
  | { kind: 'announcement'; vi: [string, string]; en: [string, string] }
);

/**
 * Tải danh sách thông báo từ 4 nguồn (giống `apps/host-shell/src/screens/thong-bao/inbox.ts`).
 * Chỉ bỏ các nguồn trả lỗi; lỗi cả bốn thì ném để màn báo lỗi.
 */
export async function loadInbox(signal: AbortSignal): Promise<InboxItem[]> {
  const sources = await Promise.allSettled([
    request('/v1/friends/requests', { schema: FriendRequestListSchema, signal }).then(({ requests }) =>
      requests.map((r): InboxItem => ({
        kind: 'friend',
        id: `friend:${r.id}`,
        at: r.createdAt,
        to: '/ban-be',
        unread: true,
        name: r.from.displayName,
      })),
    ),
    request(PROFILE_NOTICES_PATH, { schema: ProfileNoticesResponseSchema, signal }).then(({ items }) =>
      items.map((n): InboxItem => ({
        kind: n.target,
        id: `profile:${n.id}`,
        at: n.createdAt,
        to: '/ho-so',
        unread: true,
      })),
    ),
    listMyFeedback(signal).then(({ items }) =>
      items.flatMap((f): InboxItem[] => {
        const reply = [...f.events].reverse().find(event => event.message);
        const latest = f.events[f.events.length - 1];
        if (!reply || !latest) return [];
        return [{
          kind: 'feedback',
          id: `feedback:${f.id}`,
          at: latest.at,
          to: `/gop-y/cua-toi?muc=${f.id}`,
          unread: f.unread,
          body: reply.message ?? '',
        }];
      }),
    ),
    request(ANNOUNCEMENTS_PATH, { schema: AnnouncementListResponseSchema, signal }).then(({ items }) =>
      items.map((a): InboxItem => ({
        kind: 'announcement',
        id: `announcement:${a.id}`,
        at: a.sentAt,
        to: a.targetPath,
        unread: true,
        vi: [a.titleVi, a.bodyVi],
        en: [a.titleEn, a.bodyEn],
      })),
    ),
  ]);
  if (sources.every(source => source.status === 'rejected')) {
    const reasons = sources.map(s => (s as PromiseRejectedResult).reason);
    const allOffline = reasons.every(reason => {
      const kind = (reason as { kind?: string } | null)?.kind;
      return kind === 'offline' || kind === 'timeout';
    });
    if (allOffline) {
      const offlineErr = reasons.find(
        r => (r as { kind?: string } | null)?.kind === 'offline',
      );
      if (offlineErr) throw offlineErr;
      const timeoutErr = reasons.find(
        r => (r as { kind?: string } | null)?.kind === 'timeout',
      );
      if (timeoutErr) throw timeoutErr;
      const err = new Error('inbox_offline');
      (err as Error & { kind?: string }).kind = 'offline';
      throw err;
    }
    throw new Error('inbox_unavailable');
  }
  return sources
    .flatMap(source => (source.status === 'fulfilled' ? source.value : []))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
}
