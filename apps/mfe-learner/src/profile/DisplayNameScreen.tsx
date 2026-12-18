import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import { AUTH_STORAGE_KEY, getAuthSession } from '@vietlearning/api-client/session';
import { DisplayNameSchema, FriendProfileResponseSchema } from '@vietlearning/contracts/api';
import { defineMessages } from '@vietlearning/state';
import { CuSocialScreen } from '@vietlearning/ui/cu';
import { BusyLabel } from '../common/ui';
import { readDisplayName } from './profileIdentity';
import '@vietlearning/ui/cu-social.css';
import '@vietlearning/ui/cu-profile.css';

const { useT } = defineMessages({
  profile: 'Hồ sơ',
  title: 'Tên hiển thị',
  label: 'Tên hiển thị cho bạn bè',
  explain: 'Bạn bè thấy tên này khi học cùng hoặc nhắn tin, nhưng không thấy điểm hay chi tiết bài học. Tên đăng nhập và @tên tìm kiếm không đổi.',
  hint: "2–24 ký tự: chữ, số, khoảng trắng và . _ - '. Không cần tên thật.",
  bad: "Tên chưa hợp lệ. Dùng 2–24 ký tự: chữ, số, khoảng trắng và . _ - '.",
  loading: 'Đang tải tên hiển thị…',
  retry: 'Thử lại',
  failed: 'Chưa tải được tên hiển thị. Kiểm tra mạng rồi thử lại.',
  saveFailed: 'Chưa lưu được tên. Kiểm tra mạng rồi thử lại.',
  busy: 'Đang lưu…',
  save: 'Lưu tên',
  back: 'Quay lại'
}, {
  profile: 'Profile',
  title: 'Display name',
  label: 'Display name for friends',
  explain: 'Friends see this name when studying or chatting together, not your scores or lesson details. It does not change your username or @handle.',
  hint: "2–24 characters: letters, numbers, spaces and . _ - '. No real name needed.",
  bad: "Invalid name. Use 2–24 characters: letters, numbers, spaces and . _ - '.",
  loading: 'Loading your display name…',
  retry: 'Try again',
  failed: 'Couldn’t load your display name. Check your connection and try again.',
  saveFailed: 'Couldn’t save your name. Check your connection and try again.',
  busy: 'Saving…',
  save: 'Save name',
  back: 'Back'
});

type Binding = { attempt: AbortController; getToken: RequestTokenProvider };

/** Giữ nguyên luồng khách và tài khoản; bản nháp chỉ được lưu bằng Bearer của phiên đã tải form. */
export function DisplayNameScreen({ returnTo = '/ho-so' }: { returnTo?: '/ho-so' | '/ban-be' | '/tin-nhan' }) {
  const t = useT();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<'load' | 'ready' | 'error'>('load');
  const [retry, setRetry] = useState(0);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<'bad' | 'saveFailed'>();
  const binding = useRef<Binding>();
  const locked = useRef(false);

  useEffect(() => {
    const session = getAuthSession();
    let attempt: AbortController | undefined;
    const load = async () => {
      attempt?.abort();
      const run = attempt = new AbortController();
      const { signal } = run;
      binding.current = undefined;
      locked.current = false;
      setSaving(false);
      setName('');
      setError(undefined);
      setPhase('load');
      try {
        if (!(await session.info())) await session.getToken(); // tạo khách lười như màn Bạn bè cũ
        signal.throwIfAborted();
        const owner = await session.info();
        if (!owner) throw new Error('no_session');
        const getToken: RequestTokenProvider = (rejected) => session.getUserToken(owner, rejected);
        const result = await readDisplayName(getToken, signal);
        if (signal.aborted) return;
        binding.current = { attempt: run, getToken };
        setName(result.displayName ?? '');
        setPhase('ready');
      } catch {
        if (!signal.aborted) setPhase('error');
      }
    };
    const off = session.onUserChange(() => { void load(); });
    const storage = (e: StorageEvent) => {
      if (e.key === AUTH_STORAGE_KEY || e.key === null) void load();
    };
    window.addEventListener('storage', storage);
    void load();
    return () => {
      attempt?.abort();
      binding.current = undefined;
      off();
      window.removeEventListener('storage', storage);
    };
  }, [retry]);

  const save = async () => {
    const current = binding.current;
    if (!current || locked.current) return;
    const parsed = DisplayNameSchema.safeParse(name);
    if (!parsed.success) return setError('bad');
    locked.current = true;
    setSaving(true);
    setError(undefined);
    const { signal } = current.attempt;
    try {
      await request('/v1/friends/profile', {
        method: 'PUT',
        body: { displayName: parsed.data },
        schema: FriendProfileResponseSchema,
        signal,
        getToken: current.getToken
      });
      if (!signal.aborted) navigate(returnTo, { replace: true, state: { displayNameSaved: true } });
    } catch (err) {
      if (!signal.aborted) setError((err as { status?: number }).status === 400 ? 'bad' : 'saveFailed');
    } finally {
      if (!signal.aborted) {
        locked.current = false;
        setSaving(false);
      }
    }
  };

  return (
    <CuSocialScreen zone="passport" eyebrow={t('profile')} title={t('title')}>
      <Link className="quiet detail-back" style={{ marginBlockEnd: 8 }} to={returnTo}>{t('back')}</Link>
      {phase === 'load' && <p role="status">{t('loading')}</p>}
      {phase === 'error' && <div className="card stack">
        <p role="alert">{t('failed')}</p>
        <button type="button" className="quiet" onClick={() => setRetry((n) => n + 1)}>{t('retry')}</button>
      </div>}
      {phase === 'ready' && <form className="card stack" onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <p className="note">{t('explain')}</p>
        <label className="lbl" htmlFor="profile-display-name">{t('label')}</label>
        <input id="profile-display-name" className="field" style={{ borderColor: error === 'bad' ? 'var(--rust)' : 'var(--muted)' }} value={name} maxLength={40} autoComplete="nickname"
          aria-describedby="profile-display-name-hint" aria-invalid={error === 'bad' || undefined} disabled={saving}
          onChange={(e) => { setName(e.currentTarget.value); setError(undefined); }} />
        <p className="note" id="profile-display-name-hint">{t('hint')}</p>
        {error && <p className="msg error" role="alert">{t(error)}</p>}
        <button type="submit" className="cta" disabled={saving || name.trim().length < 2}>
          <BusyLabel busy={saving} label={t('save')} busyLabel={t('busy')} />
        </button>
      </form>}
    </CuSocialScreen>
  );
}
