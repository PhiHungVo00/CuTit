import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  PASSWORD_MIN,
  UsernameSchema,
  passwordProblem,
} from '@vietlearning/contracts/api';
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
  login,
  logout,
  register,
  session,
  type AuthUser,
} from '../auth/session';
import { theme } from '../theme';

type Tab = 'login' | 'register';
type Action = Tab | 'check' | 'logout' | 'restore';

const labels = { login: 'Đăng nhập', register: 'Tạo tài khoản' };
const badUsername =
  'Tên đăng nhập chưa hợp lệ. Dùng 3–24 ký tự: chữ không dấu, số, dấu chấm, gạch dưới.';
const badCredentials = 'Tên đăng nhập hoặc mật khẩu không đúng.';
const passwordHint = 'Từ 8 ký tự trở lên.';
const rateLimited = 'Bạn thử hơi nhiều lần. Đợi một lát rồi thử lại nhé.';
const signInErrors = new Map([
  ['invalid_credentials', badCredentials],
  ['rate_limited', rateLimited],
  ['account_locked', 'Tài khoản này đang bị khóa.'],
  [
    'account_pending_deletion',
    'Tài khoản này đang chờ xóa. Hãy đăng nhập bằng tên đăng nhập hoặc khôi phục ở máy kia.',
  ],
]);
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

function signInError(error: unknown) {
  const fallback = 'Chưa làm được. Bạn thử lại sau nhé.';
  if (!(error instanceof AuthError)) return fallback;
  if (error.kind === 'offline' || error.kind === 'timeout') {
    return 'Không có kết nối mạng. Hãy thử lại khi có mạng.';
  }
  if (error.kind === 'quota') return rateLimited;
  return (error.code && signInErrors.get(error.code)) || fallback;
}

export function LoginScreen({ initialTab = 'login', open, onBack }: {
  initialTab?: Tab;
  open?(path: string): void;
  onBack?(): void;
} = {}) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [busyAction, setBusyAction] = useState<Action | null>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [forgot, setForgot] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [suggested, setSuggested] = useState(false);
  const [backupCode, setBackupCode] = useState<string>();
  const [restoreAt, setRestoreAt] = useState<string>();
  const [usernameError, setUsernameError] = useState<string>();
  const [passwordError, setPasswordError] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const usernameInput = useRef<ComponentRef<typeof TextInput>>(null);
  const passwordInput = useRef<ComponentRef<typeof TextInput>>(null);
  const running = useRef(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  useEffect(() => {
    let active = true;
    currentUser()
      .then(info => {
        if (active) setUser(info);
      })
      .catch(err => {
        if (active) setError(authErrorMessage(err));
      })
      .finally(() => {
        if (active) setInitializing(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const isRegister = tab === 'register';
  const signedIn = user?.kind === 'account';
  const isBusy = busyAction !== null;
  const name = UsernameSchema.safeParse(username);
  const problem = isRegister
    ? passwordProblem(password, name.success ? name.data : username)
    : null;
  const passwordStatus = {
    short: `Còn thiếu ${PASSWORD_MIN - password.length} ký tự`,
    username: 'Mật khẩu trùng tên đăng nhập.',
    repeated: 'Mật khẩu chỉ lặp một ký tự.',
    common: 'Mật khẩu này rất phổ biến.',
  };

  const selectTab = (next: Tab) => {
    if (running.current || tab === next) return;
    setTab(next);
    setUsernameError(undefined);
    setPasswordError(undefined);
    setError(undefined);
    setSuggested(false);
  };

  const run = async (action: Action, work: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusyAction(action);
    setError(undefined);
    setNotice(undefined);
    try {
      await work();
    } catch (err) {
      const code = err instanceof AuthError ? err.code : undefined;
      if (action === 'register' && code === 'username_taken') {
        setUsernameError(
          'Tên đăng nhập này đã có người dùng. Hãy chọn tên khác.',
        );
        usernameInput.current?.focus();
      } else if (action === 'register' && code === 'weak_password') {
        setPasswordError(
          canSuggestPassword
            ? 'Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Chọn mật khẩu khác hoặc bấm Gợi ý mật khẩu nhé.'
            : 'Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Bạn hãy chọn mật khẩu khác.',
        );
        passwordInput.current?.focus();
      } else {
        setError(
          action === 'login' || action === 'register'
            ? signInError(err)
            : authErrorMessage(err),
        );
      }
    } finally {
      running.current = false;
      setBusyAction(null);
    }
  };

  const submit = () => {
    if (running.current) return;
    setError(undefined);
    setUsernameError(name.success ? undefined : badUsername);
    const invalidPassword = problem
      ? password
        ? passwordStatus[problem]
        : 'Mật khẩu cần từ 8 ký tự trở lên.'
      : !password
      ? badCredentials
      : undefined;
    setPasswordError(invalidPassword);
    if (!name.success || invalidPassword) {
      if (isRegister)
        (name.success ? passwordInput : usernameInput).current?.focus();
      return;
    }
    Keyboard.dismiss();
    return run(tab, async () => {
      if (isRegister) {
        const result = await register(name.data, password);
        setBackupCode(result.backupCode);
      } else {
        const result = await login(name.data, password);
        if (result.restorable) {
          setPassword('');
          setRestoreAt(result.restorable.deleteAt);
          return;
        }
      }
      setUser(await currentUser());
      setPassword('');
      setSuggested(false);
      setNotice(
        isRegister ? 'Đã tạo tài khoản và đăng nhập.' : 'Đăng nhập thành công.',
      );
      scroll.current?.scrollTo({ y: 0, animated: false });
    });
  };

  const endSession = () =>
    run('logout', async () => {
      await logout();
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
      setError('Chưa mở được trang. Bạn thử lại sau nhé.'),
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
        <Text style={authStyles.caption}>Đang kiểm tra phiên…</Text>
      </View>
    );
  }

  return (
    <ScrollView
      ref={scroll}
      style={styles.screen}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      {restoreAt ? (
        <>
          <AuthHero title="Khôi phục tài khoản?" />
          <AuthCard>
            <Text style={authStyles.caption}>Tài khoản đang chờ xóa vào {new Date(restoreAt).toLocaleDateString('vi-VN')}.</Text>
            {error && <AuthMessage error>{error}</AuthMessage>}
            <AuthButton primary label="Khôi phục tài khoản" disabled={isBusy} onPress={() => run('restore', async () => {
              await session.restore();
              setUser(await currentUser());
              setRestoreAt(undefined);
              setNotice('Đã khôi phục tài khoản.');
            })} />
            <AuthButton label="Không, đăng xuất" disabled={isBusy} onPress={() => run('restore', async () => {
              await logout();
              setUser(null);
              setRestoreAt(undefined);
            })} />
          </AuthCard>
        </>
      ) : signedIn ? (
        <>
          <AuthCard>
            <Text testID="login-status" style={styles.status}>
              Đã đăng nhập · Tài khoản
            </Text>
            {notice ? <AuthMessage>{notice}</AuthMessage> : null}
            {error ? <AuthMessage error>{error}</AuthMessage> : null}
            <Text style={authStyles.caption}>Mã người dùng</Text>
            <Text selectable style={styles.status}>
              {user.userId.length > 16
                ? `${user.userId.slice(0, 8)}…${user.userId.slice(-4)}`
                : user.userId}
            </Text>
            <Text style={authStyles.caption}>Loại tài khoản</Text>
            <Text style={styles.status}>Tài khoản</Text>
            {user.recoveryCode ? (
              <Text selectable style={styles.status}>
                Mã khôi phục{'\n'}
                {user.recoveryCode}
              </Text>
            ) : null}
            <AuthButton
              primary
              testID="login-check"
              label={
                busyAction === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra phiên'
              }
              disabled={isBusy}
              onPress={() =>
                run('check', async () => {
                  try {
                    if (await checkAuth()) setNotice('Phiên đăng nhập hợp lệ.');
                  } catch (err) {
                    if (open && err instanceof AuthError && err.code === 'account_locked') open('/tai-khoan-bi-khoa');
                    else throw err;
                  }
                })
              }
            />
            <AuthButton
              testID="login-logout"
              label={busyAction === 'logout' ? 'Đang đăng xuất…' : 'Đăng xuất'}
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
          <AuthHero title="Quên mật khẩu" />
          <ForgotPasswordForm onBack={() => showForgot(false)} />
        </>
      ) : (
        <>
          <AuthHero
            title={labels[tab]}
            intro="Bạn đang học thử bằng tài khoản khách. Tạo tài khoản để không mất tiến độ."
          />
          <AuthCard>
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
            <AuthField
              inputRef={usernameInput}
              testID="login-username"
              label="Tên đăng nhập"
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
                  ? '3–24 ký tự: chữ không dấu, số, dấu chấm, gạch dưới.'
                  : undefined
              }
              error={usernameError}
            />
            <AuthPasswordField
              key={tab}
              inputRef={passwordInput}
              testID="login-password"
              label="Mật khẩu"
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
                    ? passwordHint
                    : problem
                    ? passwordStatus[problem]
                    : 'Dùng được'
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
              <Text style={authStyles.caption}>Ghi lại mật khẩu này nhé.</Text>
            ) : null}
            {error ? <AuthMessage error>{error}</AuthMessage> : null}
            <AuthButton
              primary
              testID={isRegister ? 'login-register' : 'login-submit'}
              label={isBusy ? 'Đang xử lý…' : labels[tab]}
              disabled={isBusy}
              onPress={submit}
            />
            {isRegister ? (
              <Text style={[authStyles.caption, styles.policy]}>
                <Text
                  accessibilityRole="link"
                  onPress={() => openPolicy('dieu-khoan')}
                  style={styles.link}
                >
                  Điều khoản sử dụng
                </Text>
                {' · '}
                <Text
                  accessibilityRole="link"
                  onPress={() => openPolicy('quyen-rieng-tu')}
                  style={styles.link}
                >
                  Quyền riêng tư
                </Text>
              </Text>
            ) : (
              <AuthButton
                label="Quên mật khẩu?"
                disabled={isBusy}
                onPress={() => showForgot(true)}
              />
            )}
            {!isRegister && open && <AuthButton label="Mã khôi phục" disabled={isBusy}
              onPress={() => open('/cai-dat/tai-khoan')} />}
          </AuthCard>
        </>
      )}
      {onBack && !restoreAt && <AuthButton label="Quay lại" disabled={isBusy} onPress={onBack} />}
    </ScrollView>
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
});
