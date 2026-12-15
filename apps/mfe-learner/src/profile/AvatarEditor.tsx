import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST } from '@vietlearning/ui/cu';
import { card, primaryBtn, secondaryBtn } from '../common/ui';
import { defaultDeps, type AuthDeps } from '../account/deps';
import { useT } from '../settings/i18n';
import { compressAvatar } from './compressAvatar';

const ChibiAvatarBuilder = lazy(() => import('./ChibiAvatarBuilder'));

/** Khách vẫn được phối nhân vật trên máy, chỉ tài khoản mới đổi ảnh trên máy chủ. */
export function AvatarEditor({ deps = defaultDeps, finish, saved = false }: { deps?: AuthDeps; finish?: (saved: boolean) => void; saved?: boolean }) {
  const t = useT();
  const [uid, setUid] = useState<string | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [showSaved, setShowSaved] = useState(saved);
  const [online, setOnline] = useState(() => navigator.onLine);
  const file = useRef<HTMLInputElement>(null);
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
    setShowSaved(false);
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
  if (finish) {
    return (
      <Suspense fallback={<p role="status">{t('avatarLoading')}</p>}>
        <ChibiAvatarBuilder
          canSave={!!uid}
          online={online}
          busy={busy}
          onCancel={() => finish(false)}
          onSave={async (photo) => {
            if (!navigator.onLine) return false;
            const ok = await run((id) => put(photo, id), 'chibi');
            if (ok) finish(true);
            return ok;
          }}
        />
      </Suspense>
    );
  }
  return (
    <section className={card} aria-labelledby="avatar-title">
      <h2 id="avatar-title" className="m-0 text-base font-extrabold text-heading">{t('avatarTitle')}</h2>
      <div className="flex items-center gap-3">
        <Link
          to="/ho-so/nhan-vat"
          aria-label={t('avatarEditPhoto')}
          className="quiet flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-surface-2"
        >
          <img src={src ?? CU_CAST.wave} alt="" className="size-full object-cover" width={48} height={48} data-profile-photo={!!src} />
        </Link>
        <Link to="/ho-so/nhan-vat" className="quiet min-h-12">{t('avatarCreate')}</Link>
      </div>
      {uid && (
        <>
          <p className="m-0 text-sm text-ink-soft">{t('avatarHint')}</p>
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
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => file.current?.click()}>
            {busy ? t('avatarBusy') : t('avatarPick')}
          </button>
          {src && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void run(() => import('@vietlearning/api-client/avatar').then((m) => m.removeAvatar()), 'remove')}>
              {t('avatarRemove')}
            </button>
          )}
        </>
      )}
      {showSaved && <p role="status" className="m-0 text-sm font-bold text-ink">{t('avatarSaved')}</p>}
      {failed && <p role="alert" className="m-0 text-sm font-bold text-ink">{t('avatarFail')}</p>}
    </section>
  );
}
