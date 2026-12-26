import { useRef, useState } from 'react';
import {
  Clipboard,
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { PASSWORD_MIN, UsernameSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { theme } from '../theme';
import {
  AuthButton,
  AuthCard,
  AuthField,
  AuthMessage,
  AuthPasswordField,
  authStyles,
  fonts,
} from './AuthParts';

export function BackupCode({
  code,
  fresh,
  onContinue,
}: {
  code: string;
  fresh?: boolean;
  onContinue: () => void;
}) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);

  return (
    <View style={authStyles.stack}>
      <View style={styles.backupHeading}>
        <Image
          source={require('../assets/cutit/cutit-khen.webp')}
          style={styles.mascot}
          resizeMode="contain"
        />
        <Text accessibilityRole="header" style={styles.heading}>
          {fresh ? 'Mã dự phòng mới' : 'Lưu mã dự phòng'}
        </Text>
      </View>
      <Text style={authStyles.caption}>
        {fresh
          ? 'Mã cũ đã hết hiệu lực. Hãy lưu mã mới này, nó chỉ hiện một lần.'
          : 'Mã này giúp bạn đặt lại mật khẩu nếu lỡ quên. Mã chỉ hiện một lần và không được lưu trên máy này. Hãy chụp màn hình hoặc ghi lại.'}
      </Text>
      <Text style={styles.label}>Mã dự phòng của bạn</Text>
      <Text selectable style={styles.code}>
        {code}
      </Text>
      <AuthButton
        label={copied ? 'Đã chép' : 'Chép mã'}
        onPress={() => {
          Clipboard.setString(code);
          setCopied(true);
        }}
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityState={{ checked: saved }}
        onPress={() => setSaved(!saved)}
        style={styles.checkRow}
      >
        <Text style={[styles.checkbox, saved && styles.checkboxChecked]}>
          {saved ? '✓' : ''}
        </Text>
        <Text style={styles.label}>Tôi đã lưu mã</Text>
      </Pressable>
      <AuthButton
        primary
        disabled={!saved}
        label="Tiếp tục"
        onPress={onContinue}
      />
    </View>
  );
}

const invalidBackup = 'Tên đăng nhập hoặc mã dự phòng không đúng.';

function PasswordStrength({ password }: { password: string }) {
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter(pattern =>
    pattern.test(password),
  ).length;
  const strong = password.length >= 12 || (password.length >= 10 && kinds >= 3);
  const level = password.length < PASSWORD_MIN ? 0 : strong ? 2 : 1;
  const labels = ['Còn ngắn', 'Tạm được', 'Tốt'];

  return (
    <View accessibilityLiveRegion="polite" style={styles.strength}>
      <View
        importantForAccessibility="no-hide-descendants"
        style={styles.strengthBars}
      >
        {[0, 1, 2].map(index => (
          <View
            key={index}
            style={[
              styles.strengthBar,
              index <= level &&
                (level === 0 ? styles.shortBar : styles.goodBar),
            ]}
          />
        ))}
      </View>
      <Text style={authStyles.caption}>Độ mạnh mật khẩu: {labels[level]}</Text>
    </View>
  );
}

export function ForgotPasswordForm({ onBack }: { onBack: () => void }) {
  const [username, setUsername] = useState('');
  const [backup, setBackup] = useState('');
  const [password, setPassword] = useState('');
  const [newCode, setNewCode] = useState<string>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const submit = async () => {
    if (submitting.current || !username || !backup || !password) return;
    const name = UsernameSchema.safeParse(username);
    if (!name.success) return setError(invalidBackup);
    if (password.length < PASSWORD_MIN)
      return setError('Mật khẩu cần từ 8 ký tự trở lên.');
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    Keyboard.dismiss();
    try {
      const result = await session.resetPasswordWithBackup(
        name.data,
        backup,
        password,
      );
      setPassword('');
      setBackup('');
      setNewCode(result.backupCode);
    } catch (err) {
      const issue = err as { code?: string; kind?: string } | null;
      if (
        issue?.code === 'invalid_credentials' ||
        (issue?.kind === 'invalid-request' && !issue.code)
      )
        setError(invalidBackup);
      else if (issue?.code === 'weak_password')
        setError(
          'Mật khẩu này quá phổ biến hoặc trùng tên đăng nhập. Bạn hãy chọn mật khẩu khác.',
        );
      else if (issue?.kind === 'offline' || issue?.kind === 'timeout')
        setError('Không có kết nối mạng. Hãy thử lại khi có mạng.');
      else if (issue?.code === 'rate_limited' || issue?.kind === 'quota')
        setError('Bạn thử hơi nhiều lần. Đợi một lát rồi thử lại nhé.');
      else setError('Chưa làm được. Bạn thử lại sau nhé.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  if (newCode)
    return (
      <AuthCard>
        <BackupCode fresh code={newCode} onContinue={onBack} />
      </AuthCard>
    );

  return (
    <AuthCard>
      <Text accessibilityRole="header" style={styles.heading}>
        Quên mật khẩu
      </Text>
      <Text style={authStyles.caption}>
        Đặt lại mật khẩu bằng mã dự phòng đã lưu, hoặc bằng mã gửi tới email đã
        gắn vào tài khoản.
      </Text>
      <AuthField
        label="Tên đăng nhập"
        value={username}
        onChangeText={setUsername}
        autoComplete="username"
        editable={!busy}
        maxLength={64}
      />
      <AuthField
        label="Mã dự phòng"
        value={backup}
        onChangeText={setBackup}
        editable={!busy}
        maxLength={40}
      />
      <AuthPasswordField
        label="Mật khẩu mới"
        value={password}
        onChangeText={setPassword}
        autoComplete="new-password"
        hint="Từ 8 ký tự trở lên."
        editable={!busy}
        onSubmitEditing={submit}
      />
      {password ? <PasswordStrength password={password} /> : null}
      <AuthButton
        primary
        label={busy ? 'Đang xử lý…' : 'Đặt lại mật khẩu'}
        disabled={busy || !username || !backup || !password}
        onPress={submit}
      />
      <Text style={authStyles.caption}>
        Tài khoản Google thì hãy đăng nhập bằng Google. Chưa có mã dự phòng thì
        hiện chưa lấy lại được mật khẩu.
      </Text>
      {error ? <AuthMessage error>{error}</AuthMessage> : null}
      <AuthButton label="← Quay lại" disabled={busy} onPress={onBack} />
    </AuthCard>
  );
}

const styles = StyleSheet.create({
  strength: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  strengthBars: { width: 80, flexDirection: 'row', gap: 4 },
  strengthBar: {
    flex: 1,
    height: 6,
    borderRadius: 3,
    backgroundColor: theme.colors.lineStrong,
  },
  shortBar: { backgroundColor: theme.colors.danger },
  goodBar: { backgroundColor: theme.colors.accent },
  backupHeading: { flexDirection: 'row', gap: 12, alignItems: 'center' },
  mascot: { width: 72, height: 72 },
  heading: {
    flexShrink: 1,
    fontFamily: fonts.display,
    fontSize: 22,
    color: theme.colors.heading,
  },
  label: {
    fontFamily: fonts.sansBold,
    fontSize: 15,
    color: theme.colors.inkSoft,
  },
  code: {
    fontFamily: 'monospace',
    fontSize: 20,
    letterSpacing: 1,
    textAlign: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
    color: theme.colors.ink,
  },
  checkRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 12,
    paddingHorizontal: 12,
    backgroundColor: theme.colors.surface2,
  },
  checkbox: {
    width: 20,
    height: 20,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: theme.colors.accent,
    borderRadius: 4,
    color: theme.colors.accentInk,
  },
  checkboxChecked: { backgroundColor: theme.colors.accent },
});
