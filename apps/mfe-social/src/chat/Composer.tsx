import { lazy, Suspense, useRef, useState } from 'react';
import { useT } from '../i18n';
import type { AttachmentMeta } from '../client/types';

/** Giới hạn thân tin (CHAT_LIMITS.bodyMax của contracts; chép số để chunk không kéo zod). Gateway vẫn kiểm lại. */
const BODY_MAX = 4000;

/** Phần ghi âm nạp lười: chỉ tải khi mở cuộc trò chuyện có Composer (giữ chunk chat nhỏ) */
const HoldToTalk = lazy(() => import('../media/HoldToTalk').then((m) => ({ default: m.HoldToTalk })));

export type OnSendMedia = (kind: 'image' | 'voice', blob: Blob, meta: AttachmentMeta) => void;

/** Ô soạn tin: Enter gửi, Shift+Enter xuống dòng. Không gửi tin trống/quá dài. Có thêm gửi ảnh và giữ để nói (khi có `onSendMedia`). */
export function Composer({ onSend, onSendMedia }: { onSend: (body: string) => void; onSendMedia?: OnSendMedia }) {
  const t = useT();
  const [text, setText] = useState('');
  const [imgErr, setImgErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const body = text.trim();
  const tooLong = text.length > BODY_MAX;
  const submit = () => {
    if (!body || tooLong) return;
    onSend(body);
    setText('');
  };

  const onPick = async (f: File | undefined) => {
    setImgErr(null);
    if (!f || !onSendMedia) return;
    if (!f.type.startsWith('image/')) return setImgErr(t('media.notImage'));
    try {
      // nạp lười: mã xử lý ảnh chỉ tải khi thật sự chọn ảnh
      const { prepareImageDetailed } = await import('../media/prepareImage');
      const r = await prepareImageDetailed(f);
      onSendMedia('image', r.blob, { width: r.width, height: r.height });
    } catch {
      setImgErr(t('media.imageFail'));
    }
  };

  return (
    <form
      className="flex flex-col gap-1 border-t border-line bg-surface px-3 pt-2" style={{ paddingBottom: "calc(12px + env(safe-area-inset-bottom))" }}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {tooLong && (
        <p role="alert" className="m-0 text-sm font-bold text-ink">
          {t('chat.bodyTooLong', { n: BODY_MAX })}
        </p>
      )}
      {imgErr && (
        <p role="alert" className="m-0 text-sm font-bold text-ink">
          {imgErr}
        </p>
      )}
      {onSendMedia && (
        <div className="flex items-start gap-2">
          <button type="button" className="min-h-11 rounded-xl border border-line-strong bg-surface-2 px-3 text-sm font-extrabold text-ink" onClick={() => file.current?.click()}>
            <span aria-hidden="true">🖼️ </span>
            {t('media.pickImage')}
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label={t('media.imageInput')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void onPick(f);
            }}
          />
          <Suspense fallback={null}>
            <HoldToTalk onSend={(blob, durationMs, waveform) => onSendMedia('voice', blob, { durationMs, waveform })} />
          </Suspense>
        </div>
      )}
      <div className="flex items-end gap-2">
        <textarea
          aria-label={t('chat.compose')}
          placeholder={t('chat.compose')}
          rows={2}
          value={text}
          className="min-h-11 flex-1 resize-none rounded-xl border border-line-strong bg-surface px-3 text-[15px] text-ink"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <button type="submit" disabled={!body || tooLong} className="min-h-11 min-w-11 rounded-xl bg-accent px-3 font-extrabold text-accent-ink disabled:opacity-50">
          {t('chat.send')}
        </button>
      </div>
    </form>
  );
}
