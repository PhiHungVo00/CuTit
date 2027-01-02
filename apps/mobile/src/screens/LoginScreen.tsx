import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import {
  AuthErrorCode,
  PASSWORD_MIN,
  UsernameSchema,
  passwordProblem,
} from '@vietlearning/contracts/api';
import { fetchPasswordRegistrationOpen } from '@vietlearning/api-client/session';
import { AuthHero } from '../auth-ui/AuthHero';
import {
  AuthButton,
  AuthCard,
  AuthField,
  AuthMessage,
  AuthPasswordField,
  authStyles,
  fonts,
} from '../auth-ui/AuthParts';
import { BackupCode, ForgotPasswordForm } from '../auth-ui/ForgotPasswordForm';
import {
  AuthError,
  authErrorMessage,
  checkAuth,
  currentUser,
  isGoogleSignInAvailable,
  login,
  logout,
  mergeAccount,
  register,
  session,
  signInWithGoogle,
  type AuthUser,
} from '../auth/session';
import { accountMessages } from '../i18n/account';
import { learnerFullMessages } from '../i18n/learner';
import { spotlightMessages } from '../i18n/shell';
import { useUiLanguage } from '../i18n';
import {
  finishRestoredSignIn, flush, getSyncStatus, needsLocalChoice, pullAndReplace, requestSignOut, signInKeepingLocal,
  type LocalChoice,
} from '../sync/syncEngine';
import { theme } from '../theme';
import { AppKeyboardAvoidingScrollView } from '../ui/AppKeyboardAvoidingView';

type Tab = 'login' | 'register';
type Action = Tab | 'google' | 'merge' | 'discard' | 'check' | 'logout' | 'restore';

function GoogleLogo() {
  return (
    <Svg width={20} height={20} viewBox="0 0 48 48" accessible={false}>
      <Path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" />
      <Path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z" />
      <Path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </Svg>
  );
}

const randomSource = (
  globalThis as typeof globalThis & {
    crypto?: { getRandomValues?: (bytes: Uint8Array) => Uint8Array };
  }
).crypto;
const canSuggestPassword = typeof randomSource?.getRandomValues === 'function';

function suggestPassword() {
  const alphabet =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  const bytes = randomSource?.getRandomValues?.(new Uint8Array(18));
  if (!bytes) return undefined;
  return Array.from(bytes, byte => alphabet[byte % alphabet.length]).join('');
}

const readBlockedReason = (): 'merged_elsewhere' | 'signed_out' | null => {
  const r = session.blockedReason?.();
  return r === 'merged_elsewhere' || r === 'signed_out' ? r : null;
};

export function LoginScreen({ initialTab = 'login', open, onBack, onDone }: {
  initialTab?: Tab;
  /** Đăng nhập xong thì rời màn như web; bỏ trống (mục Debug QA) thì ở lại xem phiên. */
  onDone?(): void;
  open?(path: string): void;
  onBack?(): void;
} = {}) {
  const t = accountMessages.useT();
  const tl = learnerFullMessages.useT();
  const ts = spotlightMessages.useT();
  const lang = useUiLanguage();
  const labels = { login: t('tabLogin'), register: t('tabRegister') };
  const signInError = (err: unknown) => {
    if (!(err instanceof AuthError)) return t('errGeneric');
    if (err.kind === 'offline' || err.kind === 'timeout') return t('errNetwork');
    if (err.kind === 'quota') return t('errRateLimited');
    switch (err.code) {
      case 'invalid_credentials': return t('errCredentials');
      case 'rate_limited': return t('errRateLimited');
      case 'account_locked': return t('errLocked');
      case 'account_pending_deletion': return t('errPendingDeletion');
      case AuthErrorCode.registrationClosed: return t('errRegistrationClosed');
      default: return t('errGeneric');
    }
  };
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [busyAction, setBusyAction] = useState<Action | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [forgot, setForgot] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [suggested, setSuggested] = useState(false);
  const [backupCode, setBackupCode] = useState<string>();
  const [mergeTicket, setMergeTicket] = useState<string>();
  /** Máy đã có tiến độ của khách: hỏi gộp hay bỏ TRƯỚC khi đăng nhập bằng mật khẩu, như web. */
  const [localLogin, setLocalLogin] = useState<{ username: string; password: string }>();
  const mergeGuest = useRef<string | undefined>(undefined);
  const [restoreAt, setRestoreAt] = useState<string>();
  const [usernameError, setUsernameError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [error, setError] = useState<string>();
  const [googleError, setGoogleError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [registrationClosed, setRegistrationClosed] = useState(false);
  const [registrationClosedFromSubmit, setRegistrationClosedFromSubmit] = useState(false);
  const [blockedReason, setBlockedReason] = useState<'merged_elsewhere' | 'signed_out' | null>(
    readBlockedReason,
  );
  const googleEnabled = isGoogleSignInAvailable();
  const usernameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const running = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let active = true;
    const probeToken = async () => {
      if (!session.getToken) return;
      try {
        await session.getToken();
      } catch {
        // Thiếu mạng hoặc phiên vừa hết hạn: đọc lại blockedReason ngay bên dưới.
      }
      if (active) setBlockedReason(readBlockedReason());
    };
    currentUser()
      .then(info => {
        if (!active) return;
        setUser(info);
        const r = readBlockedReason();
        setBlockedReason(r);
        if (info && !r) void probeToken();
      })
      .catch(err => {
        if (active) setError(authErrorMessage(err));
      })
      .finally(() => {
        if (active) setInitializing(false);
      });
    const off = session.onUserChange?.(() => {
      if (!active) return;
      const r = readBlockedReason();
      setBlockedReason(r);
      if (r) setNotice(undefined);
    });
    return () => {
      active = false;
      off?.();
    };
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    // Gateway cũ/lỗi mạng trả true; POST /v1/auth/register vẫn tự chặn nếu chủ app đã đóng đăng ký.
    void fetchPasswordRegistrationOpen(abort.signal)
      .then(open => {
        if (!abort.signal.aborted && open === false) setRegistrationClosed(true);
      })
      .catch(() => undefined);
    return () => abort.abort();
  }, []);

  const isRegister = tab === 'register';
  const signedIn = user?.kind === 'account' && blockedReason === null;
  const isBusy = busyAction !== null;
  const name = UsernameSchema.safeParse(username);
  const problem = isRegister
    ? passwordProblem(password, name.success ? name.data : username)
    : null;
  const passwordStatus = {
    short: t(PASSWORD_MIN - password.length === 1 ? 'passwordMissingOne' : 'passwordMissing', { n: PASSWORD_MIN - password.length }),
    username: t('passwordMatchesUsername'),
    repeated: t('passwordRepeats'),
    common: t('passwordCommon'),
  };

  const selectTab = (next: Tab) => {
    if (running.current || tab === next) return;
    setTab(next);
    setUsernameError(undefined);
    setPasswordError(undefined);
    setError(undefined);
    setRegistrationClosedFromSubmit(false);
    setSuggested(false);
  };

  const googleErrorText = (err: unknown): string | undefined => {
    if (!(err instanceof AuthError)) return t('errGoogleFailed');
    if (err.code === 'google_cancelled') return undefined;
    if (err.kind === 'offline' || err.kind === 'timeout') return t('errNetwork');
    if (err.kind === 'quota' || err.code === 'rate_limited') return t('errRateLimited');
    if (err.status === 503 || err.code === 'provider_unavailable') return t('errGoogleUnavailable');
    switch (err.code) {
      case 'google_no_account': return t('errGoogleNoAccount');
      case 'invalid_credentials': return t('errGoogleCredentials');
      case 'identity_in_use': return t('errInUse');
      case 'account_locked': return t('errLocked');
      case 'account_pending_deletion': return t('errPendingDeletion');
      case 'merge_ticket_invalid': return t('errTicket');
      default: return t('errGoogleFailed');
    }
  };

  const run = async (action: Action, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusyAction(action);
    setError(undefined);
    setGoogleError(undefined);
    setNotice(undefined);
    try {
      await work();
    } catch (err) {
      const code = err instanceof AuthError ? err.code : undefined;
      if (action === 'google') {
        setGoogleError(googleErrorText(err));
      } else if (action === 'register' && code === 'username_taken') {
        setUsernameError(t('errUsernameTaken'));
        usernameInput.current?.focus();
      } else if (action === 'register' && code === 'weak_password') {
        setPasswordError(
          canSuggestPassword
            ? t('errWeakRegisterPassword')
            : t('errWeakPassword'),
        );
        passwordInput.current?.focus();
      } else if (action === 'register' && code === AuthErrorCode.registrationClosed) {
        setRegistrationClosed(true);
        setRegistrationClosedFromSubmit(true);
      } else {
        setError(
          action === 'login' || action === 'register' || localLogin
            ? signInError(err)
            : authErrorMessage(err),
        );
      }
    } finally {
      running.current = false;
      setBusyAction(null);
    }
  };

  const showSession = async (message: string) => {
    setUser(await currentUser());
    setBlockedReason(readBlockedReason());
    setNotice(message);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const finish = (message: string) => onDone ? onDone() : showSession(message);

  const handleGoogleSignIn = () =>
    run('google', async () => {
      const source = await currentUser();
      const result = await signInKeepingLocal(() => signInWithGoogle());
      if (result.status === 'needs_merge') {
        const active = await currentUser();
        if (source?.kind !== 'guest' || active?.kind !== 'guest' || active.userId !== source.userId) {
          throw new AuthError(t('errTicket'), { code: 'merge_ticket_invalid' });
        }
        mergeGuest.current = source.userId;
        setMergeTicket(result.mergeTicket);
        scroll.current?.scrollTo({ y: 0, animated: false });
        return;
      }
      if (result.restorable) {
        setRestoreAt(result.restorable.deleteAt);
        return;
      }
      await finish(lang === 'en' ? 'Signed in.' : 'Đăng nhập thành công.');
    });

  const handleMergeChoice = (strategy: 'merge' | 'discard_device') => {
    if (!mergeTicket || !mergeGuest.current) return;
    const ticket = mergeTicket;
    const guestId = mergeGuest.current;
    return run(strategy === 'merge' ? 'merge' : 'discard', async () => {
      let signedInRestorable: string | undefined;
      const source = await currentUser();
      if (source?.kind !== 'guest' || source.userId !== guestId) {
        setError(t('errTicket'));
        return;
      }
      if (strategy === 'merge') {
        // Chỉ gộp sau khi mọi sự kiện của đúng khách đã thật sự được xác nhận;
        // cả hàng lỗi bị cách ly cũng là dữ liệu chưa gửi.
        const ok = await flush({ pull: true }).catch(() => false);
        const status = getSyncStatus();
        if (!ok || !status.ready || status.pending || status.failed || status.signOutPending || status.error) {
          setError(status.pending + status.failed > 0
            ? t('syncPending', { n: status.pending + status.failed })
            : t('errGeneric'));
          return;
        }
        const active = await currentUser();
        if (active?.kind !== 'guest' || active.userId !== guestId) {
          setError(t('errTicket'));
          return;
        }
      }
      // Kiểm lần nữa trong khóa đổi chủ của syncEngine, không có khoảng trống
      // giữa kiểm tra, merge và dọn queue do timer/đổi phiên.
      await pullAndReplace(async () => {
        const res = await mergeAccount(ticket, strategy);
        signedInRestorable = res.restorable?.deleteAt;
      }, { expectedGuestId: guestId, requireFlushed: strategy === 'merge' });
      mergeGuest.current = undefined;
      setMergeTicket(undefined);
      if (signedInRestorable) {
        setRestoreAt(signedInRestorable);
        return;
      }
      await finish(lang === 'en' ? 'Signed in.' : 'Đăng nhập thành công.');
    });
  };

  const passwordLogin = async (creds: { username: string; password: string }, choice?: LocalChoice) => {
    const result = await signInKeepingLocal(() => login(creds.username, creds.password), choice);
    setLocalLogin(undefined);
    setPassword('');
    if (result.restorable) {
      setRestoreAt(result.restorable.deleteAt);
      return;
    }
    await finish(lang === 'en' ? 'Signed in.' : 'Đăng nhập thành công.');
  };

  const handleLocalChoice = (choice: LocalChoice) => {
    if (!localLogin) return;
    const creds = localLogin;
    return run(choice === 'merge' ? 'merge' : 'discard', () => passwordLogin(creds, choice));
  };

  const submit = () => {
    if (running.current || (isRegister && registrationClosed)) return;
    setError(undefined);
    setUsernameError(name.success ? undefined : t('errUsernameBad'));
    const invalidPassword = problem
      ? password
        ? passwordStatus[problem]
        : t('errPasswordShort')
      : !password
      ? t('errCredentials')
      : undefined;
    setPasswordError(invalidPassword);
    if (!name.success || invalidPassword) {
      if (isRegister)
        (name.success ? passwordInput : usernameInput).current?.focus();
      return;
    }
    Keyboard.dismiss();
    return run(tab, async () => {
      if (!isRegister) {
        const creds = { username: name.data, password };
        if (await needsLocalChoice()) {
          setLocalLogin(creds);
          scroll.current?.scrollTo({ y: 0, animated: false });
          return;
        }
        await passwordLogin(creds);
        return;
      }
      // Khách được nâng cấp giữ nguyên mã; phiên khách đã mất thì tiến độ máy theo vào tài khoản mới.
      const result = await signInKeepingLocal(() => register(name.data, password), 'merge');
      setBackupCode(result.backupCode);
      setPassword('');
      setSuggested(false);
      await showSession(lang === 'en' ? 'Account created and signed in.' : 'Đã tạo tài khoản và đăng nhập.');
    });
  };

  const endSession = () =>
    run('logout', async () => {
      if (!(await requestSignOut(false))) {
        setNotice(t('logoutWaitingNone'));
        return;
      }
      setUser(null);
      setTab('login');
      setBackupCode(undefined);
      setPassword('');
      scroll.current?.scrollTo({ y: 0, animated: false });
    });

  const openPolicy = (path: 'dieu-khoan' | 'quyen-rieng-tu') => {
    if (open) {
      open('/' + path);
      return;
    }
    Linking.openURL(`https://app.becutit.me/${path}`).catch(() =>
      setError(lang === 'en' ? 'Could not open this page. Please try again later.' : 'Chưa mở được trang. Bạn thử lại sau nhé.'),
    );
  };

  const showForgot = (visible: boolean) => {
    Keyboard.dismiss();
    setForgot(visible);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  if (initializing) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={authStyles.caption}>{lang === 'en' ? 'Checking session…' : 'Đang kiểm tra phiên…'}</Text>
      </View>
    );
  }

  return (
    <AppKeyboardAvoidingScrollView
      iosPadding={false}
      testID="login-scroll"
      ref={scroll}
      style={styles.screen}
      contentContainerStyle={styles.content}
      // iOS ScrollView không được nhận tap chuyển ô rồi blur TextInput đang focus.
      // Vẫn đóng bàn phím bằng kéo hoặc khi bấm nút gửi thật; giữ AutoFill mật khẩu.
      keyboardShouldPersistTaps={Platform.OS === 'ios' ? 'always' : 'handled'}
      // Trên iOS, bàn phím có thể che nút gửi; vẫn cuộn và kéo để đóng bàn phím như màn web.
      automaticallyAdjustKeyboardInsets={Platform.OS === 'ios'}
      keyboardDismissMode={Platform.OS === 'ios' ? 'on-drag' : 'none'}
      showsVerticalScrollIndicator={false}
    >
      {localLogin || mergeTicket ? (
        <>
          <AuthHero title={t('mergeTitle')} />
          <AuthCard>
            <Text style={authStyles.caption}>{t('mergeBody')}</Text>
            {error && <AuthMessage error>{error}</AuthMessage>}
            <AuthButton
              primary
              testID={localLogin ? 'local-merge-keep' : 'google-merge-keep'}
              label={busyAction === 'merge' ? t('working') : t('mergeKeep')}
              disabled={isBusy}
              onPress={() => void (localLogin ? handleLocalChoice('merge') : handleMergeChoice('merge'))}
            />
            <Text style={authStyles.caption}>{t('mergeKeepHint')}</Text>
            <AuthButton
              testID={localLogin ? 'local-merge-discard' : 'google-merge-discard'}
              label={busyAction === 'discard' ? t('working') : t('mergeDiscard')}
              disabled={isBusy}
              onPress={() => void (localLogin ? handleLocalChoice('replace') : handleMergeChoice('discard_device'))}
            />
            <Text style={authStyles.caption}>{t('mergeDiscardHint')}</Text>
            <AuthButton
              label={t('mergeCancel')}
              disabled={isBusy}
              onPress={() => {
                mergeGuest.current = undefined;
                setMergeTicket(undefined);
                setLocalLogin(undefined);
                setError(undefined);
              }}
            />
          </AuthCard>
        </>
      ) : restoreAt ? (
        <>
          <AuthHero title={t('restoreTitle')} />
          <AuthCard>
            <Text style={authStyles.caption}>{t('restoreBody', { date: new Date(restoreAt).toLocaleDateString(lang === 'en' ? 'en-GB' : 'vi-VN') })}</Text>
            {error && <AuthMessage error>{error}</AuthMessage>}
            <AuthButton primary label={t('restoreYes')} disabled={isBusy} onPress={() => run('restore', async () => {
              await session.restore();
              await finishRestoredSignIn();
              setRestoreAt(undefined);
              await finish(lang === 'en' ? 'Account restored.' : 'Đã khôi phục tài khoản.');
            })} />
            <AuthButton label={t('restoreNo')} disabled={isBusy} onPress={() => run('restore', async () => {
              await logout();
              setUser(null);
              setRestoreAt(undefined);
            })} />
          </AuthCard>
        </>
      ) : onDone && backupCode ? (
        <>
          <AuthHero title={t('accountCreated')} />
          <AuthCard><BackupCode code={backupCode} onContinue={onDone} /></AuthCard>
        </>
      ) : signedIn ? (
        <>
          <AuthCard>
            <Text testID="login-status" style={styles.status}>
              {lang === 'en' ? 'Signed in · Account' : 'Đã đăng nhập · Tài khoản'}
            </Text>
            {notice ? <AuthMessage>{notice}</AuthMessage> : null}
            {error ? <AuthMessage error>{error}</AuthMessage> : null}
            <Text style={authStyles.caption}>{lang === 'en' ? 'User ID' : 'Mã người dùng'}</Text>
            <Text selectable style={styles.status}>
              {user.userId.length > 16
                ? `${user.userId.slice(0, 8)}…${user.userId.slice(-4)}`
                : user.userId}
            </Text>
            <Text style={authStyles.caption}>{lang === 'en' ? 'Account type' : 'Loại tài khoản'}</Text>
            <Text style={styles.status}>{lang === 'en' ? 'Account' : 'Tài khoản'}</Text>
            {user.recoveryCode ? (
              <Text selectable style={styles.status}>
                {tl('recoveryLabel')}{'\n'}
                {user.recoveryCode}
              </Text>
            ) : null}
            <AuthButton
              primary
              testID="login-check"
              label={
                busyAction === 'check'
                  ? lang === 'en' ? 'Checking…' : 'Đang kiểm tra…'
                  : lang === 'en' ? 'Check session' : 'Kiểm tra phiên'
              }
              disabled={isBusy}
              onPress={() =>
                run('check', async () => {
                  try {
                    if (await checkAuth()) setNotice(lang === 'en' ? 'Session is valid.' : 'Phiên đăng nhập hợp lệ.');
                  } catch (err) {
                    if (open && err instanceof AuthError && err.code === 'account_locked') open('/tai-khoan-bi-khoa');
                    else throw err;
                  }
                })
              }
            />
            <AuthButton
              testID="login-logout"
              label={busyAction === 'logout' ? (lang === 'en' ? 'Signing out…' : 'Đang đăng xuất…') : t('logoutBtn')}
              disabled={isBusy}
              onPress={endSession}
            />
          </AuthCard>
          {backupCode ? (
            <AuthCard>
              <BackupCode
                code={backupCode}
                onContinue={() => setBackupCode(undefined)}
              />
            </AuthCard>
          ) : null}
        </>
      ) : forgot ? (
        <>
          <AuthHero title={t('forgotTitle')} />
          <ForgotPasswordForm onBack={() => showForgot(false)} />
        </>
      ) : (
        <>
          <AuthHero
            title={labels[tab]}
            intro={!blockedReason && user?.kind !== 'account' ? t('authGuestHint') : t('authIntro')}
          />
          <AuthCard>
            {blockedReason ? (
              <AuthMessage>
                {t(blockedReason === 'merged_elsewhere' ? 'noticeMergedElsewhere' : 'noticeSignedOut')}
              </AuthMessage>
            ) : null}
            {googleEnabled ? (
              <>
                <Pressable
                  testID="login-google"
                  accessibilityRole="button"
                  accessibilityLabel={busyAction === 'google' ? t('googleBusy') : t('google')}
                  accessibilityState={{ disabled: isBusy, busy: busyAction === 'google' }}
                  disabled={isBusy}
                  onPress={() => void handleGoogleSignIn()}
                  style={({ pressed }) => [
                    styles.googleButton,
                    isBusy && styles.googleDisabled,
                    pressed && !isBusy && styles.googlePressed,
                  ]}
                >
                  <GoogleLogo />
                  <Text style={styles.googleText}>
                    {busyAction === 'google' ? t('googleBusy') : t('google')}
                  </Text>
                </Pressable>
                {googleError ? <AuthMessage error>{googleError}</AuthMessage> : null}
                <Text accessible={false} style={[authStyles.caption, styles.orLine]}>
                  {t('or')}
                </Text>
              </>
            ) : null}
            <View accessibilityRole="tablist" style={authStyles.row}>
              <AuthButton
                label={labels.login}
                selected={!isRegister}
                disabled={isBusy}
                onPress={() => selectTab('login')}
              />
              <AuthButton
                testID="tab-register"
                label={labels.register}
                selected={isRegister}
                disabled={isBusy}
                onPress={() => selectTab('register')}
              />
            </View>
            {isRegister && registrationClosed ? (
              <AuthMessage error={registrationClosedFromSubmit}>
                {t('errRegistrationClosed')}
              </AuthMessage>
            ) : null}
            <AuthField
              inputRef={usernameInput}
              testID="login-username"
              label={t('username')}
              value={username}
              onChangeText={value => {
                setUsername(value);
                setUsernameError(undefined);
              }}
              autoComplete="username"
              maxLength={64}
              editable={!isBusy}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => passwordInput.current?.focus()}
              hint={
                isRegister
                  ? t('usernameHint')
                  : undefined
              }
              error={usernameError}
            />
            <AuthPasswordField
              key={tab}
              inputRef={passwordInput}
              testID="login-password"
              label={t('password')}
              value={password}
              onChangeText={value => {
                setPassword(value);
                setPasswordError(undefined);
                setSuggested(false);
              }}
              autoComplete={isRegister ? 'new-password' : 'current-password'}
              editable={!isBusy}
              returnKeyType="done"
              onSubmitEditing={submit}
              hint={
                isRegister
                  ? !password
                    ? t('passwordHint')
                    : problem
                    ? passwordStatus[problem]
                    : t('passwordUsable')
                  : undefined
              }
              tone={
                isRegister && password
                  ? problem === 'short'
                    ? undefined
                    : problem
                    ? 'error'
                    : 'success'
                  : undefined
              }
              error={passwordError}
              suggestion={
                isRegister && canSuggestPassword
                  ? () => {
                      const next = suggestPassword();
                      if (!next) return;
                      setPassword(next);
                      setPasswordError(undefined);
                      setSuggested(true);
                    }
                  : undefined
              }
            />
            {suggested ? (
              <Text style={authStyles.caption}>{t('saveSuggestedPassword')}</Text>
            ) : null}
            {error ? <AuthMessage error>{error}</AuthMessage> : null}
            <AuthButton
              primary
              testID={isRegister ? 'login-register' : 'login-submit'}
              label={isBusy ? t('working') : labels[tab]}
              disabled={isBusy || (isRegister && registrationClosed)}
              onPress={submit}
            />
            {isRegister ? (
              <Text style={[authStyles.caption, styles.policy]}>
                <Text
                  accessibilityRole="link"
                  onPress={() => openPolicy('dieu-khoan')}
                  style={styles.link}
                >
                  {t('termsLink')}
                </Text>
                {' · '}
                <Text
                  accessibilityRole="link"
                  onPress={() => openPolicy('quyen-rieng-tu')}
                  style={styles.link}
                >
                  {t('privacyLink')}
                </Text>
              </Text>
            ) : (
              <AuthButton
                label={t('forgotLink')}
                disabled={isBusy}
                onPress={() => showForgot(true)}
              />
            )}
            {!isRegister && open && <AuthButton label={lang === 'en' ? 'Recovery code' : 'Mã khôi phục'} disabled={isBusy}
              onPress={() => open('/cai-dat/tai-khoan')} />}
          </AuthCard>
        </>
      )}
      {onBack && !restoreAt && !mergeTicket && !localLogin && <AuthButton label={ts('back')} disabled={isBusy} onPress={onBack} />}
    </AppKeyboardAvoidingScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.colors.canvas },
  content: {
    paddingHorizontal: 13,
    paddingTop: 14,
    paddingBottom: 20,
    gap: 16,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: theme.colors.canvas,
  },
  status: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
  policy: { textAlign: 'center' },
  link: { textDecorationLine: 'underline' },
  googleButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 14,
  },
  googleDisabled: { opacity: 0.6 },
  googlePressed: { backgroundColor: theme.colors.surface2 },
  googleText: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  orLine: {
    textAlign: 'center',
  },
});
