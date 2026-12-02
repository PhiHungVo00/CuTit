import { useCallback, useEffect, useRef, useState } from 'react';
import type { MessageAttachment } from '../client/types';
import { useT } from '../i18n';
import { VoiceBubble } from './VoiceBubble';

/** Làm mới URL ký sớm hơn hạn chừng này (URL sống 5 phút) */
const REFRESH_BEFORE_MS = 20_000;
const MAX_IMAGE_W = 260;

type Signed = { url: string; expiresAt: string };

/**
 * Ảnh / tin thoại trong tin nhắn. Chỉ xin URL ký khi khung tin cuộn tới gần màn hình; tự làm mới trước khi hết hạn;
 * ảnh lỗi tải (URL đã hết hạn) thì xin URL mới đúng một lần.
 */
export function AttachmentView({ attachment, getAttachmentUrl }: { attachment: MessageAttachment; getAttachmentUrl: (id: string) => Promise<Signed> }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [signed, setSigned] = useState<Signed | null>(null);
  const [failed, setFailed] = useState(false);
  const imgRetried = useRef(false);
  const alive = useRef(true);
  const getRef = useRef(getAttachmentUrl);
  getRef.current = getAttachmentUrl;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    const el = box.current;
    if (typeof IntersectionObserver === 'undefined' || !el) return setVisible(true);
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && setVisible(true), { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const load = useCallback(async () => {
    try {
      const s = await getRef.current(attachment.id);
      if (!alive.current) return;
      setSigned(s);
      setFailed(false);
    } catch {
      if (alive.current) setFailed(true);
    }
  }, [attachment.id]);

  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  // hẹn làm mới trước khi hết hạn
  useEffect(() => {
    if (!signed) return;
    const id = setTimeout(() => void load(), Math.max(0, new Date(signed.expiresAt).getTime() - Date.now() - REFRESH_BEFORE_MS));
    return () => clearTimeout(id);
  }, [signed, load]);

  const isImage = attachment.media === 'image';
  const w = attachment.width ?? MAX_IMAGE_W;
  const h = attachment.height ?? MAX_IMAGE_W;
  return (
    <div ref={box}>
      {failed && !signed ? (
        <div role="alert" className="flex flex-col items-start gap-1 text-sm text-ink">
          <span>{t('media.loadFail')}</span>
          <button type="button" className="min-h-11 rounded-xl border border-line-strong bg-surface px-3 font-bold text-ink" onClick={() => void load()}>
            {t('retry')}
          </button>
        </div>
      ) : !signed ? (
        <div aria-busy="true" style={isImage ? { width: Math.min(w, MAX_IMAGE_W), aspectRatio: `${w} / ${h}` } : { width: 200, height: 44 }} className="rounded-xl bg-surface-2" />
      ) : isImage ? (
        <img
          src={signed.url}
          alt={t('media.imageAlt')}
          width={w}
          height={h}
          loading="lazy"
          style={{ maxWidth: MAX_IMAGE_W, width: '100%', height: 'auto' }}
          className="rounded-xl"
          onLoad={() => (imgRetried.current = false)}
          onError={() => {
            if (imgRetried.current) return setFailed(true), setSigned(null);
            imgRetried.current = true;
            void load();
          }}
        />
      ) : (
        <VoiceBubble url={signed.url} durationMs={attachment.durationMs} waveform={attachment.waveform} />
      )}
    </div>
  );
}
