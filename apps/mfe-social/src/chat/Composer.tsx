import { lazy, Suspense, useRef, useState } from 'react';
import { useT } from '../i18n';
import type { AttachmentMeta } from '../client/types';

/** Giới hạn thân tin (CHAT_LIMITS.bodyMax của contracts; chép số để chunk không kéo zod). Gateway vẫn kiểm lại. */
const BODY_MAX = 4000;

/** Phần ghi âm nạp lười: chỉ tải khi mở cuộc trò chuyện có Composer (giữ chunk chat nhỏ) */
const HoldToTalk = lazy(() => import('../media/HoldToTalk').then((m) => ({ default: m.HoldToTalk })));

export type OnSendMedia = (kind: 'image' | 'voice', blob: Blob, meta: AttachmentMeta) => void;

/** Ô soạn tin: Enter gửi, Shift+Enter xuống dòng. Không gửi tin trống/quá dài. Có thêm gửi ảnh và giữ để nói (khi có `onSendMedia`). */
export function Composer({ onSend, onSendMedia, initialText, onDraft }: {
  onSend: (body: string) => void;
  onSendMedia?: OnSendMedia;
  initialText?: string;
  onDraft?: (text: string) => void;
}) {
  const t = useT();
  const [text, setText] = useState(initialText ?? '');
  function edit(value: string) {
    setText(value);
    onDraft?.(value);
  }
  const [imgErr, setImgErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const body = text.trim();
  const tooLong = text.length > BODY_MAX;
  const submit = () => {
    if (!body || tooLong) return;
    onSend(body);
    edit('');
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
      className="chat-composer"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {(tooLong || imgErr) && (
        <p role="alert" className="note">
          {tooLong ? t('chat.bodyTooLong', { n: BODY_MAX }) : imgErr}
        </p>
      )}
      <textarea
        aria-label={t('chat.compose')}
        placeholder={t('chat.compose')}
        rows={1}
        value={text}
        className="field chat-input"
        onChange={(e) => edit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      {onSendMedia && (
        <>
          <button type="button" className="quiet icon-btn" onClick={() => file.current?.click()}>
            <span aria-hidden="true">🖼️</span>
            <span className="sr-only">{t('media.pickImage')}</span>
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
        </>
      )}
      <button type="submit" disabled={!body || tooLong} className="cta icon-btn">
        <span aria-hidden="true">➤</span>
        <span className="sr-only">{t('chat.send')}</span>
      </button>
    </form>
  );
}
