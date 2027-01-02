import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MessageAttachment } from '../client/types';
import { useT } from '../i18n';
import { VoiceBubble } from './VoiceBubble';

/** Làm mới URL ký sớm hơn hạn chừng này (URL sống 5 phút) */
const REFRESH_BEFORE_MS = 20_000;
const MAX_IMAGE_W = 260;

type Signed = { url: string; expiresAt: string };

function ImageViewer({ url, alt, closeLabel, onClose }: { url: string; alt: string; closeLabel: string; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prev = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      prev?.focus();
    };
  }, []);

  const node = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding:
          'calc(64px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) calc(24px + env(safe-area-inset-bottom)) calc(16px + env(safe-area-inset-left))',
        backgroundColor: 'rgba(0, 0, 0, 0.92)'
      }}
    >
      <button
        ref={closeRef}
        type="button"
        aria-label={closeLabel}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        style={{
          position: 'fixed',
          top: 'calc(12px + env(safe-area-inset-top))',
          right: 'calc(12px + env(safe-area-inset-right))',
          minWidth: 44,
          minHeight: 44,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: '1px solid rgba(255, 255, 255, 0.35)',
          borderRadius: 999,
          background: 'rgba(0, 0, 0, 0.6)',
          color: '#fff',
          fontSize: 22,
          lineHeight: 1,
          cursor: 'pointer'
        }}
      >
        <span aria-hidden="true">×</span>
      </button>
      <img
        src={url}
        alt={alt}
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }}
      />
    </div>
  );

  return typeof document === 'undefined' ? node : createPortal(node, document.body);
}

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
  const [viewerOpen, setViewerOpen] = useState(false);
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
    setViewerOpen(false);
  }, [attachment.id, attachment.media]);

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
        <>
          <button
            type="button"
            onClick={() => setViewerOpen(true)}
            style={{
              display: 'block',
              padding: 0,
              border: 0,
              background: 'transparent',
              cursor: 'pointer',
              maxWidth: MAX_IMAGE_W,
              width: '100%'
            }}
          >
            <img
              src={signed.url}
              alt={t('media.imageAlt')}
              width={w}
              height={h}
              loading="lazy"
              style={{ display: 'block', maxWidth: MAX_IMAGE_W, width: '100%', height: 'auto' }}
              className="rounded-xl"
              onLoad={() => (imgRetried.current = false)}
              onError={() => {
                if (imgRetried.current) return setFailed(true), setSigned(null), setViewerOpen(false);
                imgRetried.current = true;
                void load();
              }}
            />
          </button>
          {viewerOpen && (
            <ImageViewer
              url={signed.url}
              alt={t('media.imageAlt')}
              closeLabel={t('media.close')}
              onClose={() => setViewerOpen(false)}
            />
          )}
        </>
      ) : (
        <VoiceBubble url={signed.url} durationMs={attachment.durationMs} waveform={attachment.waveform} />
      )}
    </div>
  );
}
