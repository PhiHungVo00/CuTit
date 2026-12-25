import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  authErrorMessage,
  checkAuth,
  currentUser,
  login,
  logout,
  register,
  type AuthUser,
} from '../auth/session';
import { theme } from '../theme';

type BusyAction = 'login' | 'register' | 'check' | 'logout' | null;

function shortenUserId(userId: string): string {
  if (userId.length <= 16) {
    return userId;
  }
  return `${userId.slice(0, 8)}…${userId.slice(-4)}`;
}

function accountKindLabel(kind: AuthUser['kind']): string {
  return kind === 'guest' ? 'Khách' : 'Tài khoản';
}

export function LoginScreen() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [initializing, setInitializing] = useState(true);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    currentUser()
      .then(info => {
        if (active) {
          setUser(info);
        }
      })
      .catch(err => {
        if (active) {
          setError(authErrorMessage(err));
        }
      })
      .finally(() => {
        if (active) {
          setInitializing(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const isBusy = busyAction !== null;

  const validateCredentials = (): { name: string; pass: string } | null => {
    const name = username.trim();
    if (!name) {
      setError('Vui lòng nhập tên đăng nhập.');
      return null;
    }
    if (!password) {
      setError('Vui lòng nhập mật khẩu.');
      return null;
    }
    return { name, pass: password };
  };

  const handleLogin = async () => {
    setError(null);
    setNotice(null);
    const creds = validateCredentials();
    if (!creds) {
      return;
    }
    setBusyAction('login');
    try {
      await login(creds.name, creds.pass);
      const info = await currentUser();
      setUser(info);
      setPassword('');
      setNotice('Đăng nhập thành công.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleRegister = async () => {
    setError(null);
    setNotice(null);
    const creds = validateCredentials();
    if (!creds) {
      return;
    }
    setBusyAction('register');
    try {
      await register(creds.name, creds.pass);
      const info = await currentUser();
      setUser(info);
      setPassword('');
      setNotice('Đã tạo tài khoản và đăng nhập.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleCheck = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('check');
    try {
      const ok = await checkAuth();
      if (ok) {
        setNotice('Phiên đăng nhập hợp lệ.');
      }
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleLogout = async () => {
    setError(null);
    setNotice(null);
    setBusyAction('logout');
    try {
      await logout();
      setUser(null);
      setPassword('');
      setNotice('Đã đăng xuất.');
    } catch (err) {
      setError(authErrorMessage(err));
    } finally {
      setBusyAction(null);
    }
  };

  if (initializing) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="small" color={theme.colors.accent} />
        <Text style={styles.loadingText}>Đang kiểm tra phiên…</Text>
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.statusRow}>
        <View
          style={[
            styles.statusDot,
            user ? styles.statusDotOnline : styles.statusDotOffline,
          ]}
        />
        <Text testID="login-status" style={styles.statusText}>
          {user
            ? `Đã đăng nhập · ${accountKindLabel(user.kind)}`
            : 'Chưa đăng nhập'}
        </Text>
      </View>

      {error ? (
        <View accessibilityRole="alert" style={styles.errorBox}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      {notice ? (
        <View style={styles.noticeBox}>
          <Text style={styles.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {user ? (
        <View style={styles.section}>
          <View style={styles.card}>
            <View style={styles.infoRow}>
              <Text style={styles.infoLabel}>Mã người dùng</Text>
              <Text selectable style={styles.infoValueMono}>
                {shortenUserId(user.userId)}
              </Text>
            </View>
            <View style={[styles.infoRow, styles.infoRowBorder]}>
              <Text style={styles.infoLabel}>Loại tài khoản</Text>
              <Text style={styles.infoValue}>
                {accountKindLabel(user.kind)}
              </Text>
            </View>
            {user.recoveryCode ? (
              <View style={[styles.infoRow, styles.infoRowBorder]}>
                <Text style={styles.infoLabel}>Mã khôi phục</Text>
                <Text selectable style={styles.infoValueMono}>
                  {user.recoveryCode}
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.actions}>
            <Pressable
              testID="login-check"
              accessibilityRole="button"
              accessibilityLabel="Kiểm tra phiên"
              disabled={isBusy}
              onPress={handleCheck}
              style={({ pressed }) => [
                styles.primaryButton,
                isBusy && styles.buttonDisabled,
                pressed && !isBusy && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {busyAction === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra phiên'}
              </Text>
            </Pressable>

            <Pressable
              testID="login-logout"
              accessibilityRole="button"
              accessibilityLabel="Đăng xuất"
              disabled={isBusy}
              onPress={handleLogout}
              style={({ pressed }) => [
                styles.outlineDangerButton,
                isBusy && styles.buttonDisabled,
                pressed && !isBusy && styles.outlineDangerPressed,
              ]}
            >
              <Text style={styles.outlineDangerText}>
                {busyAction === 'logout' ? 'Đang đăng xuất…' : 'Đăng xuất'}
              </Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <View style={styles.card}>
          <View style={styles.field}>
            <Text style={styles.label}>Tên đăng nhập</Text>
            <TextInput
              testID="login-username"
              value={username}
              onChangeText={setUsername}
              placeholder="Nhập tên đăng nhập"
              placeholderTextColor={theme.colors.inkMuted}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              textContentType="username"
              returnKeyType="next"
              editable={!isBusy}
              style={styles.input}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Mật khẩu</Text>
            <TextInput
              testID="login-password"
              value={password}
              onChangeText={setPassword}
              placeholder="Nhập mật khẩu"
              placeholderTextColor={theme.colors.inkMuted}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="password"
              textContentType="password"
              returnKeyType="done"
              onSubmitEditing={handleLogin}
              editable={!isBusy}
              style={styles.input}
            />
          </View>

          <View style={styles.actions}>
            <Pressable
              testID="login-submit"
              accessibilityRole="button"
              accessibilityLabel="Đăng nhập"
              disabled={isBusy}
              onPress={handleLogin}
              style={({ pressed }) => [
                styles.primaryButton,
                isBusy && styles.buttonDisabled,
                pressed && !isBusy && styles.primaryButtonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>
                {busyAction === 'login' ? 'Đang đăng nhập…' : 'Đăng nhập'}
              </Text>
            </Pressable>

            <Pressable
              testID="login-register"
              accessibilityRole="button"
              accessibilityLabel="Tạo tài khoản"
              disabled={isBusy}
              onPress={handleRegister}
              style={({ pressed }) => [
                styles.secondaryButton,
                isBusy && styles.buttonDisabled,
                pressed && !isBusy && styles.secondaryButtonPressed,
              ]}
            >
              <Text style={styles.secondaryButtonText}>
                {busyAction === 'register' ? 'Đang tạo…' : 'Tạo tài khoản'}
              </Text>
            </Pressable>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  content: {
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: theme.colors.canvas,
    gap: theme.spacing.sm,
    padding: theme.spacing.lg,
  },
  loadingText: {
    fontSize: 15,
    color: theme.colors.inkMuted,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    paddingHorizontal: theme.spacing.xs,
  },
  statusDot: {
    width: 10,
    height: 10,
    borderRadius: theme.radius.pill,
  },
  statusDotOnline: {
    backgroundColor: theme.colors.accent,
  },
  statusDotOffline: {
    backgroundColor: theme.colors.lineStrong,
  },
  statusText: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.inkSoft,
  },
  errorBox: {
    backgroundColor: theme.colors.dangerSoft,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  errorText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: theme.colors.dangerInk,
  },
  noticeBox: {
    backgroundColor: theme.colors.surface2,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  noticeText: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    color: theme.colors.accentText,
  },
  section: {
    gap: theme.spacing.lg,
  },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    padding: theme.spacing.lg,
    gap: theme.spacing.lg,
  },
  field: {
    gap: theme.spacing.xs,
  },
  label: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.inkSoft,
  },
  input: {
    minHeight: theme.spacing.touchMin,
    backgroundColor: theme.colors.sunken,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    fontSize: 16,
    color: theme.colors.ink,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  infoRowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    paddingTop: theme.spacing.md,
  },
  infoLabel: {
    fontSize: 14,
    color: theme.colors.inkMuted,
  },
  infoValue: {
    fontSize: 15,
    fontWeight: '700',
    color: theme.colors.ink,
  },
  infoValueMono: {
    fontSize: 14,
    fontWeight: '700',
    color: theme.colors.heading,
    flexShrink: 1,
    textAlign: 'right',
  },
  actions: {
    gap: theme.spacing.md,
    paddingTop: theme.spacing.xs,
  },
  primaryButton: {
    minHeight: theme.spacing.touchMin,
    backgroundColor: theme.colors.accent,
    borderRadius: theme.radius.md,
    borderBottomWidth: 3,
    borderBottomColor: theme.colors.btnEdge,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  primaryButtonPressed: {
    borderBottomWidth: 1,
    transform: [{ translateY: 2 }],
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.accentInk,
  },
  secondaryButton: {
    minHeight: theme.spacing.touchMin,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  secondaryButtonPressed: {
    backgroundColor: theme.colors.surface2,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.accentText,
  },
  outlineDangerButton: {
    minHeight: theme.spacing.touchMin,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  outlineDangerPressed: {
    backgroundColor: theme.colors.dangerSoft,
  },
  outlineDangerText: {
    fontSize: 16,
    fontWeight: '700',
    color: theme.colors.danger,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
});
