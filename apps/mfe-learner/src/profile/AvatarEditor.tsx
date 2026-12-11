import { useEffect, useRef, useState } from 'react';
import { card, primaryBtn, secondaryBtn } from '../common/ui';
import { defaultDeps, type AuthDeps } from '../account/deps';
import { useT } from '../settings/i18n';
import { compressAvatar } from './compressAvatar';

/** Ảnh đại diện của chính mình (chỉ tài khoản thật; khách không có bạn bè nên không hiện). Ảnh nén ngay trên máy rồi mới gửi. */
export function AvatarEditor({ deps = defaultDeps }: { deps?: AuthDeps }) {
  const t = useT();
  const [uid, setUid] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const refresh = async (id: string) => setSrc(await import('@vietlearning/api-client/avatar').then((m) => m.avatarUrl(id)).catch(() => null));
  useEffect(() => {
    let live = true;
    void deps
      .session()
      .then((s) => s.info())
      .then((i) => {
        if (!live || !i || i.kind !== 'account') return;
        setUid(i.userId);
        setName('?');
        return refresh(i.userId);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [deps]);

  if (!uid) return null;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await fn();
      await refresh(uid);
    } catch {
      setFailed(true);
    }
    setBusy(false);
  };
  return (
    <section className={card} aria-labelledby="avatar-title">
      <h2 id="avatar-title" className="m-0 text-base font-extrabold text-heading">
        {t('avatarTitle')}
      </h2>
      <div className="flex items-center gap-3">
        <span aria-hidden="true" className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-line-strong bg-surface-2 text-2xl font-black text-heading">
          {src ? <img src={src} alt="" className="size-full object-cover" /> : name.toUpperCase()}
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
          if (f)
            void run(async () => {
              const blob = await compressAvatar(f);
              await import('@vietlearning/api-client/avatar').then((m) => m.uploadAvatar(blob));
            });
        }}
      />
      <button type="button" className={primaryBtn} disabled={busy} onClick={() => file.current?.click()}>
        {busy ? t('avatarBusy') : t('avatarPick')}
      </button>
      {src && (
        <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void run(() => import('@vietlearning/api-client/avatar').then((m) => m.removeAvatar()))}>
          {t('avatarRemove')}
        </button>
      )}
      {failed && (
        <p role="alert" className="m-0 text-sm font-bold text-ink">
          {t('avatarFail')}
        </p>
      )}
    </section>
  );
}
