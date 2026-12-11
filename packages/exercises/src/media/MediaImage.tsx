import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { mediaUrl, openMediaCache, subscribeMediaPacks } from './mediaPacks';

interface MediaImageProps {
  id: string;
  alt: string;
  onUnavailable?: () => void;
  className?: string;
}

export function useMediaUrl(id: string | undefined): string | undefined {
  return useSyncExternalStore(subscribeMediaPacks, () => id ? mediaUrl(id) : undefined);
}

/** Dùng bản đã lưu nếu có, còn thiếu thì cho màn bài tập tự chọn cách hiện thay thế. */
export function MediaImage({ id, alt, onUnavailable, className }: MediaImageProps) {
  const url = useMediaUrl(id);
  const [source, setSource] = useState<{ url: string; src: string | null }>();
  const unavailable = useRef(onUnavailable);
  useEffect(() => {
    unavailable.current = onUnavailable;
  }, [onUnavailable]);

  useEffect(() => {
    if (!url) {
      unavailable.current?.();
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    void (async () => {
      try {
        const cached = await (await openMediaCache())?.match(url);
        if (cached && !cancelled) {
          const blob = await cached.blob();
          if (!cancelled) objectUrl = URL.createObjectURL(blob);
        }
      } catch {
        // Khi cache không khả dụng, thẻ ảnh vẫn có thể lấy tệp qua mạng.
      }
      if (!cancelled) setSource({ url, src: objectUrl ?? url });
    })();

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  if (!source?.src || source.url !== url) return null;
  return (
    <img
      src={source.src}
      alt={alt}
      aria-hidden={alt === '' || undefined}
      className={className}
      onError={() => {
        setSource({ url, src: null });
        unavailable.current?.();
      }}
    />
  );
}
