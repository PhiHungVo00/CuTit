import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { card, primaryBtn, secondaryBtn } from '../common/ui';
import { defaultDeps, type AuthDeps } from '../account/deps';
import { useT } from '../settings/i18n';
import { compressAvatar } from './compressAvatar';

const ChibiAvatarBuilder = lazy(() => import('./ChibiAvatarBuilder'));

/** Khách vẫn được phối nhân vật trên máy, chỉ tài khoản mới đổi ảnh trên máy chủ. */
export function AvatarEditor({ deps = defaultDeps }: { deps?: AuthDeps }) {
  const t = useT();
  const [uid, setUid] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [builder, setBuilder] = useState(false);
  const [saved, setSaved] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const file = useRef<HTMLInputElement>(null);
  const creator = useRef<HTMLButtonElement>(null);
  const running = useRef(false);

  useEffect(() => {
    let live = true;
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    setUid(null);
    setSrc(null);
    void deps.session().then((s) => s.info()).then(async (i) => {
      if (!live || i?.kind !== 'account') return;
      setUid(i.userId);
      const photo = await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(i.userId));
      if (live) setSrc(photo);
    }).catch(() => undefined);
    return () => {
      live = false;
      window.removeEventListener('online', sync);
      window.removeEventListener('offline', sync);
    };
  }, [deps]);

  const run = async (update: (uid: string) => Promise<void>, kind: 'photo' | 'chibi' | 'remove') => {
    if (!uid || running.current) return false;
    running.current = true;
    setBusy(true);
    setFailed(false);
    setSaved(false);
    try {
      await update(uid);
      if (kind === 'remove') setSrc(null);
      else {
        // Ghi thành công nhưng ảnh có thể chưa tải lại được ngay. Không xóa ảnh đang hiển thị khi GET lỗi.
        await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(uid)).then(setSrc).catch(() => undefined);
      }
      return true;
    } catch {
      if (kind !== 'chibi') setFailed(true);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const put = async (photo: () => Promise<Blob>, id: string) => {
    const blob = await photo();
    const m = await import('@vietlearning/api-client/avatar');
    const active = await deps.session().then((s) => s.info());
    if (active?.userId !== id || active.kind !== 'account') throw new Error('avatar_session_changed');
    await m.uploadAvatar(blob);
  };
  const close = () => {
    setBuilder(false);
    creator.current?.focus();
  };
  return (
    <section className={card} aria-labelledby="avatar-title">
      <h2 id="avatar-title" className="m-0 text-base font-extrabold text-heading">{t('avatarTitle')}</h2>
      {uid && (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-surface-2 text-2xl font-black text-heading">
              {src ? <img src={src} alt="" className="size-full object-cover" /> : '?'}
            </span>
            <p className="m-0 text-sm text-ink-soft">{t('avatarHint')}</p>
          </div>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="hidden"
            aria-label={t('avatarPick')}
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) void run((id) => put(() => compressAvatar(f), id), 'photo');
            }}
          />
          <button type="button" className={primaryBtn} disabled={busy || builder} onClick={() => file.current?.click()}>
            {busy && !builder ? t('avatarBusy') : t('avatarPick')}
          </button>
          {src && (
            <button type="button" className={secondaryBtn} disabled={busy || builder} onClick={() => void run(() => import('@vietlearning/api-client/avatar').then((m) => m.removeAvatar()), 'remove')}>
              {t('avatarRemove')}
            </button>
          )}
        </>
      )}
      <button
        ref={creator}
        type="button"
        className={secondaryBtn}
        aria-disabled={busy}
        aria-expanded={builder}
        aria-controls="avatar-builder"
        onClick={() => { if (!busy) { setBuilder((open) => !open); setSaved(false); } }}
      >
        {t('avatarCreate')}
      </button>
      <div id="avatar-builder" hidden={!builder}>
        {builder && (
          <Suspense fallback={<p role="status">{t('avatarLoading')}</p>}>
            <ChibiAvatarBuilder
              canSave={!!uid}
              online={online}
              busy={busy}
              onCancel={close}
              onSave={async (photo) => {
                if (!navigator.onLine) return false;
                const ok = await run((id) => put(photo, id), 'chibi');
                if (ok) {
                  close();
                  setSaved(true);
                }
                return ok;
              }}
            />
          </Suspense>
        )}
      </div>
      {saved && <p role="status" className="m-0 text-sm font-bold text-ink">{t('avatarSaved')}</p>}
      {failed && <p role="alert" className="m-0 text-sm font-bold text-ink">{t('avatarFail')}</p>}
    </section>
  );
}
