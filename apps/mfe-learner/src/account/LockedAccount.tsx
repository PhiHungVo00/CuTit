import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ACCOUNT_DELETE_GRACE_DAYS } from '@vietlearning/contracts/api';
import { card, primaryBtn, secondaryBtn } from '../common/ui';
import { DownloadData } from './DownloadData';
import { useT } from './dataI18n';
import { defaultDeps, type AuthDeps } from './deps';
import { deleteAccount } from './flows';
import { Alert, TextField } from './parts';

const dangerBtn = 'min-h-12 w-full rounded-xl bg-danger px-4 font-extrabold text-white disabled:opacity-50';
type Msg = { kind: 'ok' | 'error' | 'info'; text: string } | null;

/**
 * Tài khoản bị chủ app khóa (403 account_locked). Máy chủ chỉ còn cho tải dữ liệu và xóa tài khoản.
 * Đăng xuất ở đây đi `signOutKeepLocal`: đường thường chờ gửi hết dữ liệu (bị khóa thì chờ mãi) rồi XÓA tiến độ
 * trên máy, mà người bị khóa không đăng nhập lại để lấy về được.
 * Không nhúng AccountPanel: danh sách cách đăng nhập cũng bị 403 nên từ xác nhận xóa sẽ sai.
 */
export function LockedAccount({ deps = defaultDeps }: { deps?: AuthDeps }) {
  const t = useT();
  const navigate = useNavigate();
  const [account, setAccount] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [confirm, setConfirm] = useState(false);
  const [typed, setTyped] = useState('');
  const [opened, setOpened] = useState(false);

  useEffect(() => {
    let live = true;
    void deps
      .session()
      .then((s) => s.info())
      .then((i) => live && setAccount(i?.kind === 'account'))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [deps]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (err) {
      setMsg({ kind: 'error', text: t((err as { kind?: string } | null)?.kind === 'offline' ? 'errOffline' : 'errLogout') });
    } finally {
      setBusy(false);
    }
  };

  const logout = () =>
    run(async () => {
      const session = await deps.session();
      const engine = await deps.engine();
      if (engine) await engine.signOutKeepLocal(() => session.logout());
      else await session.logout();
      // Tin chờ gửi của tài khoản cũ không được đi theo phiên khác
      void import('@vietlearning/api-client/social').then((m) => m.purgeOutboxStorage()).catch(() => undefined);
      navigate('/', { replace: true });
    });

  const remove = (mode: 'grace' | 'now') =>
    run(async () => {
      await deleteAccount(deps, mode);
      navigate('/', { replace: true });
    });

  const check = () =>
    run(async () => {
      const engine = await deps.engine();
      const ok = engine ? await engine.flush({ pull: true }) : false;
      setOpened(ok);
      setMsg(ok ? { kind: 'ok', text: t('lockedOpened') } : { kind: 'info', text: t('lockedStill') });
    });

  const word = t('lockedDeleteWord');

  return (
    <>
      <section className={card}>
        <p className="m-0 text-[15px] text-ink">{t('lockedBody')}</p>
        <p className="m-0 text-sm text-ink-muted">{t('lockedContact')}</p>
        <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void check()}>
          {t('lockedCheck')}
        </button>
        {msg && <Alert kind={msg.kind}>{msg.text}</Alert>}
        {opened && (
          <Link className={`${primaryBtn} grid place-items-center no-underline`} to="/">
            {t('lockedHome')}
          </Link>
        )}
        <Link className="quiet grid place-items-center text-center" to="/dieu-khoan">
          {t('terms')}
        </Link>
      </section>
      <DownloadData deps={deps} />
      <section className={card}>
        <p className="m-0 text-sm text-ink-muted">{t('lockedLogoutAsk')}</p>
        <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void logout()}>
          {t('lockedLogout')}
        </button>
      </section>
      <section className={card}>
        {!confirm ? (
          <button type="button" className={secondaryBtn} disabled={busy} onClick={() => setConfirm(true)}>
            {t('lockedDelete')}
          </button>
        ) : (
          <div className="flex flex-col gap-2 rounded-xl bg-danger-soft p-3 text-danger-ink">
            <p role="alert" className="m-0 text-[15px] font-bold">
              {t('lockedDeleteWarn')}
            </p>
            {account && (
              <button type="button" className={secondaryBtn} disabled={busy} onClick={() => void remove('grace')}>
                {t('lockedDeleteGrace', { days: ACCOUNT_DELETE_GRACE_DAYS })}
              </button>
            )}
            <TextField label={t('lockedDeleteType', { word })} value={typed} onChange={setTyped} autoComplete="off" maxLength={16} />
            <button type="button" className={dangerBtn} disabled={busy || typed.trim().toLocaleUpperCase('vi') !== word} onClick={() => void remove('now')}>
              {t('lockedDeleteNow')}
            </button>
            <button type="button" className={secondaryBtn} disabled={busy} onClick={() => { setConfirm(false); setTyped(''); }}>
              {t('lockedCancel')}
            </button>
          </div>
        )}
      </section>
    </>
  );
}
