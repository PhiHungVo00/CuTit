import { useEffect, useState } from 'react';
import { CU_CAST } from '@vietlearning/ui/cu';

const alias = <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
  <path d="M5 16C2 5 11 4 20 4c0 9-2 16-12 15M4 20l11-11" />
</svg>;

// Không tra cứu ảnh theo người dùng. Chỉ dựng bằng đúng bộ phận và nền đã lưu từ xưởng.
function Crafted({ code, size }: { code: string; size: number }) {
  const [src, set] = useState<string>();
  useEffect(() => {
    let live = true;
    let url: string | undefined;
    void import('../profile/chibiArt').then(async art => {
      if (!live) return;
      const blob = await art.exportChibi(art.decodeChibi(code));
      if (!live) return;
      url = URL.createObjectURL(blob);
      set(url);
    }).catch(() => { /* Giữ biểu tượng trung tính khi thiết bị không dựng được ảnh. */ });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [code]);
  return src ? <img src={src} width={size} height={size} alt="" /> : alias;
}

export function EventChibi({ avatar, size = 36 }: { avatar: string | null | undefined; size?: number }) {
  return <span aria-hidden="true" style={{ flexShrink: 0, width: size, height: size, borderRadius: '50%', display: 'grid',
    placeItems: 'center', overflow: 'hidden', background: 'var(--moss)' }}>
    {avatar === undefined ? alias : avatar === null ? <img src={CU_CAST.wave} width={size} height={size} alt="" /> :
      <Crafted key={avatar} code={avatar} size={size} />}
  </span>;
}
