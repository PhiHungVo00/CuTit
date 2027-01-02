import { lazy, Suspense, useRef, useState, type CSSProperties } from 'react';
import { useT } from '../i18n';
import type { AttachmentMeta } from '../client/types';
import { PaperclipIcon, SendIcon } from './icons';

/** Giới hạn thân tin (CHAT_LIMITS.bodyMax của contracts; chép số để chunk không kéo zod). Gateway vẫn kiểm lại. */
const BODY_MAX = 4000;

/** Phần ghi âm nạp lười: chỉ tải khi mở cuộc trò chuyện có Composer (giữ chunk chat nhỏ) */
const HoldToTalk = lazy(() => import('../media/HoldToTalk').then((m) => ({ default: m.HoldToTalk })));

export type OnSendMedia = (kind: 'image' | 'voice', blob: Blob, meta: AttachmentMeta) => void;

const composerStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'stretch',
  gap: 8,
  background: 'var(--ct-surface)',
  borderTop: '1px solid var(--ct-line)',
  padding: '9px 12px calc(10px + env(safe-area-inset-bottom))'
};
const composeRowStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: 8
};
const attachBtnStyle: CSSProperties = {
  width: 44,
  height: 44,
  flex: '0 0 44px',
  borderRadius: '50%',
  border: 0,
  background: 'var(--ct-surface-2)',
  color: 'var(--ct-accent)',
  display: 'inline-grid',
  placeItems: 'center',
  padding: 0
};
const inputStyle: CSSProperties = {
  flex: '1 1 0',
  minWidth: 0,
  minHeight: 44,
  height: 44,
  maxHeight: 120,
  border: '1px solid var(--ct-line)',
  borderRadius: 999,
  background: 'var(--ct-canvas)',
  padding: '10px 14px',
  resize: 'none',
  fontSize: 15,
  lineHeight: '22px'
};
const sendBtnStyle = (enabled: boolean): CSSProperties => ({
  width: 44,
  height: 44,
  flex: '0 0 44px',
  borderRadius: '50%',
  border: 0,
  boxShadow: 'none',
  padding: 0,
  display: 'inline-grid',
  placeItems: 'center',
  background: enabled ? 'var(--ct-accent)' : 'var(--ct-line)',
  color: enabled ? 'var(--ct-accent-ink)' : 'var(--ct-ink-muted)',
  cursor: enabled ? 'pointer' : 'default'
});

/** Ô soạn tin: nút kẹp giấy chọn ảnh, ô nhập, mic, gửi. Enter gửi, Shift+Enter xuống dòng. Không gửi tin trống/quá dài. */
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
  const imgInput = useRef<HTMLInputElement>(null);
  const body = text.trim();
  const tooLong = text.length > BODY_MAX;
  const canSend = !!body && !tooLong;

  const submit = () => {
    if (!canSend) return;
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
      style={composerStyle}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {(tooLong || imgErr) && (
        <p role="alert" className="note" style={{ margin: 0 }}>
          {tooLong ? t('chat.bodyTooLong', { n: BODY_MAX }) : imgErr}
        </p>
      )}
      <div style={composeRowStyle}>
        {onSendMedia && (
          <>
            <button
              type="button"
              className="quiet icon-btn"
              aria-label={t('media.pickImage')}
              style={attachBtnStyle}
              onClick={() => imgInput.current?.click()}
            >
              <PaperclipIcon />
            </button>
            <input
              ref={imgInput}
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
          </>
        )}
        <textarea
          aria-label={t('chat.compose')}
          placeholder={t('chat.compose')}
          rows={1}
          value={text}
          className="field chat-input"
          style={inputStyle}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
        />
        {onSendMedia && (
          <Suspense fallback={null}>
            <HoldToTalk onSend={(blob, durationMs, waveform) => onSendMedia('voice', blob, { durationMs, waveform })} />
          </Suspense>
        )}
        <button type="submit" disabled={!canSend} className="cta icon-btn" style={sendBtnStyle(canSend)}>
          <SendIcon />
          <span className="sr-only">{t('chat.send')}</span>
        </button>
      </div>
    </form>
  );
}
