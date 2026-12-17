import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST } from '@vietlearning/ui/cu';
import { card, primaryBtn, secondaryBtn } from '../common/ui';
import { defaultDeps, type AuthDeps } from '../account/deps';
import { useT } from '../settings/i18n';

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
  const owner = useRef<string>();
  const [expired, expire] = useState(false);

  useEffect(() => {
    let live = true;
    const sync = () => setOnline(navigator.onLine);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    setUid(null);
    setSrc(null);
    expire(false);
    let off: (() => void) | undefined;
    const clear = () => {
      if (!live) return;
      live = false;
      owner.current = undefined;
      setUid(null);
      setSrc(null);
      expire(true);
      setShowSaved(false);
      setFailed(false);
    };
    let authKey: string | undefined;
    const storage = (e: StorageEvent) => {
      if (!live || (e.key !== authKey && e.key !== null)) return;
      // Không xóa bản phối khi tab khác chỉ làm mới token của cùng người dùng.
      void deps.session().then(s => s.info()).then(i => {
        if (i?.kind !== 'account' || i.userId !== owner.current) clear();
      }).catch(clear);
    };
    void Promise.all([deps.session(), import('@vietlearning/api-client/session')]).then(async ([s, auth]) => {
      if (!live) return;
      authKey = auth.AUTH_STORAGE_KEY;
      window.addEventListener('storage', storage);
      off = s.onUserChange(clear);
      const i = await s.info();
      if (!live || i?.kind !== 'account') return;
      owner.current = i.userId;
      setUid(i.userId);
      const photo = await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(i.userId));
      if (live) setSrc(photo);
    }).catch(() => undefined);
    return () => {
      live = false;
      owner.current = undefined;
      off?.();
      window.removeEventListener('storage', storage);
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
      if (owner.current !== uid) return false;
      if (kind === 'remove') setSrc(null);
      else {
        // Ghi thành công nhưng ảnh có thể chưa tải lại được ngay. Không xóa ảnh đang hiển thị khi GET lỗi.
        await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(uid)).then(photo => {
          if (owner.current === uid) setSrc(photo);
        }).catch(() => undefined);
      }
      return owner.current === uid;
    } catch {
      if (owner.current === uid && kind !== 'chibi') setFailed(true);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const put = async (photo: () => Promise<Blob>, id: string, chibi?: string) => {
    const blob = await photo();
    const m = await import('@vietlearning/api-client/avatar');
    const active = await deps.session().then((s) => s.info());
    if (active?.userId !== id || active.kind !== 'account') throw new Error('avatar_session_changed');
    await m.uploadAvatar(blob, { userId: id, chibi });
  };
  if (finish) {
    return (
      <Suspense fallback={<p role="status">{t('avatarLoading')}</p>}>
        <ChibiAvatarBuilder
          key={expired ? 'revoked' : 'active'}
          canSave={!!uid}
          online={online}
          busy={busy}
          onCancel={() => finish(false)}
          onSave={async (photo, chibi) => {
            if (!navigator.onLine) return false;
            const ok = await run((id) => put(photo, id, chibi), 'chibi');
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
              if (f) void run(id => put(() => import('./compressAvatar').then(m => m.compressAvatar(f)), id), 'photo');
            }}
          />
          <button type="button" className={primaryBtn} disabled={busy} onClick={() => file.current?.click()}>
            {busy ? t('avatarBusy') : t('avatarPick')}
          </button>
          {src && (
            <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void run((id) => import('@vietlearning/api-client/avatar').then((m) => m.removeAvatar(id)), 'remove')}>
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
