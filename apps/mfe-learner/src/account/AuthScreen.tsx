import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AuthErrorCode, PASSWORD_MIN, UsernameSchema, passwordProblem } from '@vietlearning/contracts/api';
import { CuFrame } from '@vietlearning/ui/cu';
import '@vietlearning/ui/cu-know.css';
import '@vietlearning/ui/cu-start.css';
import { PassportFrame } from '../common/PassportFrame';
import { BusyLabel, primaryBtn, secondaryBtn } from '../common/ui';
import { BackupCodeScreen } from './BackupCodeScreen';
import { defaultDeps, type AuthDeps } from './deps';
import { ForgotPassword } from './ForgotPassword';
import { continueWithGoogle, loginWithPassword, registerAccount, resolveMerge, type LocalChoice, type SignInOutcome } from './flows';
import { useT } from './i18n';
import { MergeDialog, RestoreDialog } from './MergeDialog';
import { Alert, PasswordField, TextField, authError } from './parts';
import { suggestPassword } from './passwordSuggestion';

type Tab = 'login' | 'register';

type View =
  | { name: 'form' }
  | { name: 'backup'; code: string }
  | { name: 'forgot' }
  /** Đăng nhập mật khẩu trên máy có tiến độ: hỏi gộp hay thay TRƯỚC khi đổi tài khoản */
  | { name: 'local'; username: string; password: string }
  /** Google trả needs_merge: server cấp vé gộp */
  | { name: 'ticket'; ticket: string }
  | { name: 'restore'; deleteAt: string; finish: (restore: boolean) => Promise<void> };

/** Logo Google theo hướng dẫn thương hiệu: nền trắng, viền xám, chữ tối, chữ "G" nhiều màu */
function GoogleG() {
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox="0 0 48 48">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
      <path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/**
 * Màn đăng nhập/đăng ký (route /dang-nhap): Google, tab Đăng nhập/Tạo tài khoản, mã dự phòng, quên mật khẩu, hộp gộp tiến độ.
 * Nguyên tắc: đăng nhập thất bại luôn một câu chung (không lộ tên có tồn tại); đăng ký được báo "tên đã có người dùng".
 */
export function AuthScreen({ deps = defaultDeps, onDone }: { deps?: AuthDeps; onDone?: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  // /dang-nhap?tab=dang-ky (nút "Tạo tài khoản" ở màn chào lần đầu) mở thẳng tab đăng ký
  const [params] = useSearchParams();
  const [tab, setTab] = useState<Tab>(params.get('tab') === 'dang-ky' ? 'register' : 'login');
  const [view, setView] = useState<View>({ name: 'form' });
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [suggested, setSuggested] = useState(false);
  const [busy, setBusy] = useState<null | 'form' | 'google' | 'merge' | 'discard' | 'yes' | 'no'>(null);
  const [error, setError] = useState<string | null>(null);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [fieldErr, setFieldErr] = useState<{ username?: string; password?: 'local' | 'credentials' | 'weak' }>({});
  const [notice, setNotice] = useState<'noticeMergedElsewhere' | 'noticeSignedOut' | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [registrationClosed, setRegistrationClosed] = useState(false);
  const [registrationClosedFromSubmit, setRegistrationClosedFromSubmit] = useState(false);
  const busyRef = useRef(false);
  const mounted = useRef(true);
  const endGoogleRef = useRef<(() => void) | null>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const isRegister = tab === 'register';
  const parsedUsername = UsernameSchema.safeParse(username);
  const normalizedUsername = parsedUsername.success ? parsedUsername.data : username;
  const problem = isRegister ? passwordProblem(password, normalizedUsername) : null;
  const passwordHintTone = !password || problem === 'short' ? 'neutral' : problem ? 'error' : 'success';
  const missing = PASSWORD_MIN - password.length;
  const passwordStatus = problem === 'short'
    ? t(missing === 1 ? 'passwordMissingOne' : 'passwordMissing', { n: missing })
    : t(problem === 'username' ? 'passwordMatchesUsername'
      : problem === 'repeated' ? 'passwordRepeats'
      : problem === 'common' ? 'passwordCommon' : 'passwordUsable');
  const passwordError = fieldErr.password === 'local' && problem
    ? (password ? passwordStatus : t('errPasswordShort'))
    : fieldErr.password === 'weak' ? t('errWeakRegisterPassword')
      : fieldErr.password === 'credentials' ? t('errCredentials') : undefined;

  // Phiên bị chặn (đã gộp ở máy khác / hết hạn): nói rõ vì sao đang ở màn này
  useEffect(() => {
    mounted.current = true;
    void (async () => {
      try {
        const s = await deps.session();
        const info = await s.info();
        if (info && !s.blockedReason()) await s.getToken().catch(() => undefined); // thăm dò: phiên khách còn sống không
        const r = s.blockedReason();
        if (!mounted.current) return;
        setIsGuest(!info || info.kind !== 'account');
        setNotice(r === 'merged_elsewhere' ? 'noticeMergedElsewhere' : r === 'signed_out' ? 'noticeSignedOut' : null);
      } catch {
        /* thiếu mạng: vẫn cho đăng nhập */
      }
    })();
    return () => {
      mounted.current = false;
    };
  }, [deps]);

  // Rời màn khi cửa sổ Google còn mở: đóng cửa sổ đó
  useEffect(
    () => () => {
      const end = endGoogleRef.current;
      endGoogleRef.current = null;
      end?.();
    },
    []
  );

  // Kiểm tra công tắc tạm đóng đăng ký tài khoản mật khẩu mới (Gateway cũ/lỗi => giữ mở, POST vẫn tự chặn)
  useEffect(() => {
    setRegistrationClosed(false);
    setRegistrationClosedFromSubmit(false);
    const check = deps.passwordRegistrationOpen;
    if (!check) return;
    const controller = new AbortController();
    void check(controller.signal)
      .then((open) => {
        if (!controller.signal.aborted && open === false) setRegistrationClosed(true);
      })
      .catch(() => { /* Gateway cũ/mạng lỗi: giữ trạng thái mở */ });
    return () => controller.abort();
  }, [deps]);

  const finish = () => (onDone ? onDone() : navigate('/ho-so', { replace: true }));

  const run = async (kind: NonNullable<typeof busy>, fn: () => Promise<void>, ctx: 'auth' | 'backup' | 'google' = 'auth') => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(kind);
    const setProblem = ctx === 'google' ? setGoogleError : setError;
    setProblem(null);
    try {
      await fn();
    } catch (err) {
      if (mounted.current) setProblem(authError(err, t, ctx));
    } finally {
      busyRef.current = false;
      if (mounted.current) setBusy(null);
    }
  };

  const handle = (o: SignInOutcome) => {
    if (o.type === 'done') return finish();
    if (o.type === 'needs_merge') return setView({ name: 'ticket', ticket: o.ticket });
    setView({ name: 'restore', deleteAt: o.deleteAt, finish: o.finish });
  };

  const signInPassword = (choice?: LocalChoice, creds = { username, password }, kind: 'form' | 'merge' | 'discard' = 'form') =>
    run(kind, async () => {
      handle(await loginWithPassword(deps, creds.username, creds.password, choice));
    });

  const submit = async () => {
    if (isRegister && registrationClosed) return;
    const errs: typeof fieldErr = {};
    if (!parsedUsername.success) errs.username = t('errUsernameBad');
    if (problem) errs.password = 'local';
    if (!isRegister && !password) errs.password = 'credentials';
    setFieldErr(errs);
    setError(null);
    if (!parsedUsername.success || errs.password) {
      if (isRegister) (errs.username ? usernameRef : passwordRef).current?.focus();
      return;
    }
    const name = parsedUsername.data;
    if (isRegister) {
      const submittedPasswordInput = passwordRef.current;
      await run('form', async () => {
        try {
          const r = await registerAccount(deps, name, password);
          setPassword('');
          setView({ name: 'backup', code: r.backupCode });
        } catch (err) {
          const code = (err as { code?: string } | null)?.code;
          if (code === AuthErrorCode.registrationClosed) {
            if (mounted.current) {
              setRegistrationClosed(true);
              setRegistrationClosedFromSubmit(true);
            }
            return;
          }
          if (code !== 'weak_password' && code !== 'username_taken') throw err;
          // Bỏ lỗi cũ nếu người dùng đã rời tab hoặc sửa dữ liệu liên quan trong lúc chờ.
          if (!submittedPasswordInput || passwordRef.current !== submittedPasswordInput || usernameRef.current?.value !== username) return;
          if (code === 'username_taken') {
            setFieldErr({ username: t('errUsernameTaken') });
            usernameRef.current.focus();
          } else if (submittedPasswordInput.value === password) {
            setFieldErr({ password: 'weak' });
            submittedPasswordInput.focus();
          }
        }
      });
      return;
    }
    const s = await deps.session().catch(() => null);
    const info = s ? await s.info().catch(() => null) : null;
    if (s && info?.kind === 'guest' && !s.blockedReason() && deps.hasLocalProgress()) {
      setView({ name: 'local', username: name, password });
      return;
    }
    await signInPassword(undefined, { username: name, password });
  };

  const startGoogle = async () => {
    if (busyRef.current) return;
    const end = deps.beginGoogleSignIn();
    endGoogleRef.current = end;
    try {
      await run('google', async () => handle(await continueWithGoogle(deps)), 'google');
    } finally {
      if (endGoogleRef.current === end) {
        endGoogleRef.current = null;
        end();
      }
    }
  };

  const frame = (children: React.ReactNode) => (
    <CuFrame zone="passport" eyebrow={t('authEyebrow')} title={t(view.name === 'backup' ? 'accountCreated' : view.name === 'forgot' ? 'forgotTitle' : 'authTitle')}>
      {children}
    </CuFrame>
  );

  if (view.name === 'backup') return frame(<BackupCodeScreen code={view.code} onContinue={finish} />);
  if (view.name === 'forgot') {
    return frame(
      <ForgotPassword
        deps={deps}
        onBack={() => {
          setView({ name: 'form' });
          setTab('login');
        }}
      />
    );
  }
  if (view.name === 'local') {
    return frame(
      <MergeDialog
        busy={busy === 'merge' || busy === 'discard' ? busy : null}
        error={error}
        onCancel={() => {
          setView({ name: 'form' });
          setError(null);
        }}
        onChoose={(c) => {
          const creds = { username: view.username, password: view.password };
          // Sau khi chạy xong mà còn ở hộp này (lỗi) thì người dùng có thể thử lại hoặc hủy
          void signInPassword(c === 'merge' ? 'merge' : 'replace', creds, c);
        }}
      />
    );
  }
  if (view.name === 'ticket') {
    return frame(
      <MergeDialog
        busy={busy === 'merge' || busy === 'discard' ? busy : null}
        error={error}
        onCancel={() => {
          setView({ name: 'form' });
          setError(null);
        }}
        onChoose={(c) => void run(c, async () => handle(await resolveMerge(deps, view.ticket, c === 'merge' ? 'merge' : 'discard_device')))}
      />
    );
  }
  if (view.name === 'restore') {
    return frame(
      <RestoreDialog
        deleteAt={view.deleteAt}
        busy={busy === 'yes' || busy === 'no' ? busy : null}
        error={error}
        onRestore={() =>
          void run('yes', async () => {
            await view.finish(true);
            finish();
          })
        }
        onDecline={() =>
          void run('no', async () => {
            await view.finish(false);
            setView({ name: 'form' });
          })
        }
      />
    );
  }

  return (
    <PassportFrame
      eyebrow={t('authEyebrow')}
      title={isRegister ? t('tabRegister') : t('authTitle')}
      letterIntro={isGuest && !notice ? t('authGuestHint') : t('authIntro')}
    >
      <section className="card auth-hero">
        <div className="auth-body" aria-label={t('tabsLabel')}>
          {notice && <Alert kind="info">{t(notice)}</Alert>}
          {deps.googleAvailable() && (
            <>
              <button type="button" onClick={() => void startGoogle()} disabled={busy !== null} className="google-btn">
                <GoogleG />
                {busy === 'google' ? t('googleBusy') : t('google')}
              </button>
              {googleError && <Alert>{googleError}</Alert>}
              <p aria-hidden="true" className="or-line">
                {t('or')}
              </p>
            </>
          )}

          <div role="group" aria-label={t('tabsLabel')} className="auth-tabs">
            {(['login', 'register'] as const).map((k) => (
              <button
                key={k}
                type="button"
                aria-pressed={tab === k}
                onClick={() => {
                  setTab(k);
                  setError(null);
                  setRegistrationClosedFromSubmit(false);
                  setFieldErr({});
                  setSuggested(false);
                }}
                className="quiet"
              >
                {k === 'login' ? t('tabLogin') : t('tabRegister')}
              </button>
            ))}
          </div>

          <form
            noValidate
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {isRegister && registrationClosed && (
              <Alert kind={registrationClosedFromSubmit ? 'error' : 'info'}>{t('errRegistrationClosed')}</Alert>
            )}
            <TextField
              inputRef={usernameRef}
              label={t('username')}
              value={username}
              onChange={(value) => {
                setUsername(value);
                if (isRegister) setFieldErr((errs) => ({ ...errs, username: undefined }));
              }}
              autoComplete="username"
              maxLength={64}
              hint={isRegister ? t('usernameHint') : undefined}
              error={fieldErr.username}
            />
            <PasswordField
              key={tab}
              inputRef={passwordRef}
              label={t('password')}
              value={password}
              onChange={(value) => {
                setPassword(value);
                if (isRegister) {
                  setFieldErr((errs) => ({ ...errs, password: undefined }));
                  setSuggested(false);
                }
              }}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              hint={isRegister && !passwordError ? (password ? passwordStatus : t('passwordHint')) : undefined}
              hintRole={isRegister ? 'status' : undefined}
              hintTone={passwordHintTone}
              error={passwordError}
              suggested={isRegister && suggested}
              onSuggest={isRegister ? () => {
                setPassword(suggestPassword(normalizedUsername));
                setFieldErr((errs) => ({ ...errs, password: undefined }));
                setSuggested(true);
              } : undefined}
            />
            {error && <Alert>{error}</Alert>}
            <button type="submit" className={primaryBtn} disabled={busy !== null || (isRegister && registrationClosed)}>
              <BusyLabel busy={busy === 'form'} label={isRegister ? t('submitRegister') : t('submitLogin')} busyLabel={t('working')} />
            </button>
          </form>

          {isRegister && (
            <p className="m-0 text-center text-sm text-ink-muted">
              <Link to="/dieu-khoan">{t('termsLink')}</Link> · <Link to="/quyen-rieng-tu">{t('privacyLink')}</Link>
            </p>
          )}

          {!isRegister && (
            <button type="button" className={secondaryBtn} disabled={busy !== null} onClick={() => setView({ name: 'forgot' })}>
              {t('forgotLink')}
            </button>
          )}
        </div>
      </section>
    </PassportFrame>
  );
}
