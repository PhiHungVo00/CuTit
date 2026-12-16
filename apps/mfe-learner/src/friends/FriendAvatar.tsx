import { useEffect, useState } from 'react';
import type { FriendAvatarTarget } from '@vietlearning/api-client/avatar';
import { AvatarCircle } from '@vietlearning/ui';

type Kind = FriendAvatarTarget['kind'];
type Side = 'self' | 'peer';
const REFRESH_MS = 15_000;

/** Blob URL chỉ sống khi màn hình còn hợp lệ. Đổi phiên, mất mạng, tab ẩn và unmount phải thu hồi ngay. */
export function FriendAvatar({ name, kind, id, side, size }: { name: string; kind: Kind; id?: string; side?: Side; size?: 'profile' | 'rank' }) {
  const key = [kind, id, side].join(':');
  const [value, setValue] = useState<{ key: string; src: string } | null>(null);
  useEffect(() => {
    const target: FriendAvatarTarget | null = kind === 'own' ? { kind }
      : id && kind === 'friend' ? { kind, id }
        : id && side && kind === 'diligence' ? { kind, id, side } : null;
    if (!target) return;
    let stillMounted = true, changed = false;
    let controller: AbortController | undefined;
    let current: string | null = null;
    const put = (src: string | null) => {
      if (current) URL.revokeObjectURL(current);
      current = src;
      if (stillMounted) setValue(src ? { key, src } : null);
    };
    const stop = () => { controller?.abort(); put(null); };
    const allowed = () => stillMounted && !changed && navigator.onLine && !document.hidden;
    const read = async () => {
      if (!allowed()) return stop();
      controller?.abort();
      const signal = (controller = new AbortController()).signal;
      try {
        const { friendAvatarUrl } = await import('@vietlearning/api-client/avatar');
        if (signal.aborted) return;
        const src = await friendAvatarUrl(target, signal);
        if (!allowed() || signal.aborted) {
          if (src) URL.revokeObjectURL(src);
          return;
        }
        put(src);
      } catch {
        if (!signal.aborted) put(null);
      }
    };
    let unsubscribe: (() => void) | undefined;
    void import('@vietlearning/api-client/session').then(m => {
      if (!stillMounted) return;
      unsubscribe = m.getAuthSession().onUserChange(() => { changed = true; stop(); });
      void read();
    }, () => undefined);
    const visibility = () => { if (document.hidden) stop(); else void read(); };
    // Bảng Chăm chỉ tự đọc lại quyền và tạo lại các dòng sau mỗi lần cập nhật (15s).
    const interval = kind !== 'diligence' ? window.setInterval(() => void read(), REFRESH_MS) : undefined;
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('offline', stop);
    window.addEventListener('online', visibility);
    return () => {
      stillMounted = false;
      stop();
      unsubscribe?.();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('offline', stop);
      window.removeEventListener('online', visibility);
      window.clearInterval(interval);
    };
  }, [id, kind, side, key]);
  return <AvatarCircle cls={size ? 'avatar avatar-' + size : 'avatar'} name={name} src={value?.key === key ? value.src : null} />;
}

export default FriendAvatar;
