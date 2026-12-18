import { useState, type ReactNode } from 'react';

/** Hình chỉ trang trí cạnh tên đã đọc được; ảnh không giải mã được thì quay về chữ cái. */
export function AvatarCircle({ src, name, cls, fallback }: { src?: string | null; name: string; cls: string; fallback?: ReactNode }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span aria-hidden="true" className={cls}>
      {src && src !== broken ? (
        <img src={src} alt="" onError={() => setBroken(src)}
          style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: '50%' }} />
      ) : fallback ?? (Array.from(name.trim())[0]?.toUpperCase() || '?')}
    </span>
  );
}
