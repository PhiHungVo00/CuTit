import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CU_CAST, CuProp } from '@vietlearning/ui/cu';
import { LinkRow, Rows } from '../settings/parts';
import { defaultDeps, type AuthDeps } from '../account/deps';
import { useT } from '../settings/i18n';

const ChibiAvatarBuilder = lazy(() => import('./ChibiAvatarBuilder'));

/** Khách vẫn được phối nhân vật trên máy, chỉ tài khoản mới đổi ảnh trên máy chủ. */
export function AvatarEditor({ deps = defaultDeps, finish, saved = false, nameSaved = false, onPhoto }: { onPhoto?: () => void; deps?: AuthDeps; finish?: (saved: boolean) => void; saved?: boolean; nameSaved?: boolean }) {
  const t = useT();
  const studio = !!finish;
  const [identity, setIdentity] = useState<{ name?: string | null; handle?: string | null }>();
  const [checkingOwner, setCheckingOwner] = useState(false);
  const [guest, setGuest] = useState(false);
  const [revision, reload] = useState(0);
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
    const request = new AbortController();
    let readIdentity: (() => void) | undefined;
    const sync = () => setOnline(navigator.onLine);
    const reconnect = () => {
      sync();
      if (live) readIdentity?.();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('offline', sync);
    setCheckingOwner(false);
    setUid(null);
    setSrc(null);
    expire(false);
    let off: (() => void) | undefined;
    const clear = () => {
      if (!live) return;
      live = false;
      request.abort();
      owner.current = undefined;
      setIdentity(undefined);
      setGuest(false);
      if (!studio) reload(n => n + 1);
      setUid(null);
      setSrc(null);
      expire(true);
      setShowSaved(false);
      setFailed(false);
    };
    let authKey: string | undefined;
    let storageRevision = 0;
    const storage = (e: StorageEvent) => {
      if (!live || (e.key !== authKey && e.key !== null)) return;
      // Không xóa bản phối khi tab khác chỉ làm mới token của cùng người dùng.
      if (!studio) setCheckingOwner(true);
      const current = ++storageRevision;
      void deps.session().then(s => s.info()).then(i => {
        if (!live || current !== storageRevision) return;
        if ((i?.kind === 'account' ? i.userId : undefined) !== owner.current) clear();
        else setCheckingOwner(false);
      }).catch(() => { if (current === storageRevision) clear(); });
    };
    void Promise.all([deps.session(), import('@vietlearning/api-client/session')]).then(async ([s, auth]) => {
      if (!live) return;
      authKey = auth.AUTH_STORAGE_KEY;
      window.addEventListener('storage', storage);
      off = s.onUserChange(clear);
      const i = await s.info();
      if (!live) return;
      setGuest(i?.kind !== 'account');
      if (i?.kind !== 'account') return;
      owner.current = i.userId;
      setUid(i.userId);
      if (!studio) {
        readIdentity = () => {
          void import('./profileIdentity').then(m => m.readIdentity(
            rejected => s.getUserToken(i, rejected), request.signal
          )).then(async profile => {
            const active = await s.info();
            if (live && active?.userId === i.userId && active.kind === i.kind) setIdentity(profile);
          }).catch(() => undefined);
        };
        if (navigator.onLine) readIdentity();
      }
      const photo = await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(i.userId));
      if (live) setSrc(photo);
    }).catch(() => undefined);
    return () => {
      live = false;
      request.abort();
      owner.current = undefined;
      off?.();
      window.removeEventListener('storage', storage);
      window.removeEventListener('online', reconnect);
      window.removeEventListener('offline', sync);
    };
  }, [deps, studio, revision]);

  const run = async (update: (uid: string) => Promise<void>, kind: 'photo' | 'chibi' | 'remove') => {
    if (!uid || !navigator.onLine || running.current) return false;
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
      if (owner.current === uid && kind !== 'chibi') {
        setShowSaved(true);
        onPhoto?.();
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
  const photo = checkingOwner ? null : src;
  return (
    <section className="card profile-identity" aria-labelledby="profile-name">
      <div className="profile-meta">
        <img src={photo ?? CU_CAST.wave} alt="" width={88} height={88} data-profile-photo={!!photo} />
        <div>
          <h2 id="profile-name">{(online && !checkingOwner && identity?.name) || t('passportName')}</h2>
          <p>{guest ? t('profileGuest') : online && !checkingOwner && identity?.handle ? '@' + identity.handle : null}</p>
        </div>
        <CuProp id="village" className="profile-meadow" />
      </div>
      {guest && (
        <div className="profile-auth">
          <Link className="cta" to="/dang-nhap?tab=dang-ky">{t('profileRegister')}</Link>
          <Link className="quiet" to="/dang-nhap">{t('profileSignIn')}</Link>
        </div>
      )}
      <details key={revision}>
        <summary className={guest ? 'quiet profile-guest-edit' : 'quiet'}>{t('profileEdit')}</summary>
        <Rows label={t('profileEdit')}>
          <LinkRow icon="user" to="/ho-so/nhan-vat" label={t('avatarCreate')} />
          <LinkRow icon="book" to="/ho-so/ten-hien-thi" label={t('rowDisplayName')} />
        </Rows>
        {uid && !checkingOwner && (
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
            <button type="button" className="quiet profile-photo-action" disabled={busy || !online} onClick={() => file.current?.click()}>
              {busy ? t('avatarBusy') : t('avatarPick')}
            </button>
            {src && (
              <button type="button" className="quiet profile-photo-action" disabled={busy || !online} onClick={() => void run((id) => import('@vietlearning/api-client/avatar').then((m) => m.removeAvatar(id)), 'remove')}>
                {t('avatarRemove')}
              </button>
            )}
          </>
        )}
      </details>
      {nameSaved && revision === 0 && <p role="status">{t('displayNameSaved')}</p>}
      {showSaved && <p role="status" className="m-0 text-sm font-bold text-ink">{t('avatarSaved')}</p>}
      {failed && <p role="alert" className="m-0 text-sm font-bold text-ink">{t('avatarFail')}</p>}
    </section>
  );
}
