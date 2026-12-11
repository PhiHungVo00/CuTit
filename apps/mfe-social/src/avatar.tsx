import { useEffect, useState, type ReactNode } from 'react';

type AvatarLoader = (userId: string) => Promise<string | null>;
let loader: AvatarLoader | null = null;
/** Host cắm bộ tải ảnh (gọi Gateway có Bearer): mfe-social không biết api-client (Nguyên tắc ranh giới). Chưa cắm ⇒ luôn chữ cái đầu. */
export function setAvatarLoader(fn: AvatarLoader): void {
  loader = fn;
}

/** Ảnh đại diện của một người. Chưa có ảnh/đang tải/lỗi ⇒ null (chỗ gọi vẽ chữ cái đầu). */
export function useAvatarUrl(userId: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    setUrl(null);
    if (!userId || !loader) return;
    let alive = true;
    loader(userId).then(
      (u) => alive && setUrl(u),
      () => undefined
    );
    return () => {
      alive = false;
    };
  }, [userId]);
  return url;
}

/** Vòng tròn avatar: ảnh thật nếu có, không thì chữ cái đầu. Lớp `cls` quyết định kích thước/kiểu (có sẵn trong cu-social/cu-call). */
export function Avatar({ userId, name, cls, fallback }: { userId?: string; name: string; cls: string; fallback?: ReactNode }) {
  const src = useAvatarUrl(userId);
  return (
    <span aria-hidden="true" className={cls}>
      {src ? <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} /> : fallback ?? (name.trim().slice(0, 1).toUpperCase() || '?')}
    </span>
  );
}
