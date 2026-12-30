import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { onAccountLocked, session } from '../auth/session';
import { defineMessages } from '../i18n';
import { theme } from '../theme';
import { UpdateAction, UpdateDialog } from '../update/UpdateDialog';

/** Cùng ý và cùng chữ với `apps/host-shell/src/notice/NoticeBanner.tsx`. */
const messages = defineMessages(
  {
    accountDeleted:
      'Tài khoản đã bị xóa trên thiết bị khác nên dữ liệu học trên máy này cũng đã được xóa. Bạn bắt đầu lại như người mới.',
    signedOut: 'Phiên đăng nhập đã hết hạn. Dữ liệu trên máy vẫn còn; hãy đăng nhập lại để đồng bộ.',
    mergedElsewhere: 'Tiến độ máy này đã gộp vào tài khoản ở máy khác. Hãy đăng nhập để tiếp tục.',
    lockedTitle: 'Tài khoản đang bị khóa',
    accountLocked: 'Bạn vẫn học được trên máy này.',
    view: 'Xem',
    signIn: 'Đăng nhập',
    dismiss: 'Đã hiểu',
  },
  {
    accountDeleted:
      'Your account was deleted on another device, so the learning data on this device was cleared too. You are starting fresh.',
    signedOut: 'Your sign-in expired. The data on this device is still here; sign in again to sync.',
    mergedElsewhere: 'This device’s progress was merged into an account on another device. Please sign in to continue.',
    lockedTitle: 'Your account is locked',
    accountLocked: 'You can still learn on this device.',
    view: 'View',
    signIn: 'Sign in',
    dismiss: 'Got it',
  },
);

type NoticeKey = 'accountDeleted' | 'signedOut' | 'mergedElsewhere' | 'accountLocked';
const KEYS: readonly string[] = ['accountDeleted', 'signedOut', 'mergedElsewhere', 'accountLocked'];
// Khóa riêng, không nằm trong phần dữ liệu học bị xóa, để thông báo còn hiện khi mở lại app.
const NOTICE_KEY = 'cutit_rn_notice';

function remember(key: NoticeKey | null) {
  void (key ? AsyncStorage.setItem(NOTICE_KEY, key) : AsyncStorage.removeItem(NOTICE_KEY)).catch(() => undefined);
}

/** Thông báo tài khoản một lần: bị xóa ở máy khác, hết phiên, đã gộp nơi khác, đang bị khóa. */
export function useAccountNotice() {
  const [notice, setNotice] = useState<NoticeKey | null>(null);

  useEffect(() => {
    let changed = false;
    let lockedTold = false;
    const raise = (key: NoticeKey) => {
      changed = true;
      remember(key);
      setNotice(key);
    };
    void AsyncStorage.getItem(NOTICE_KEY).then(saved => {
      if (!changed && saved && KEYS.includes(saved)) setNotice(saved as NoticeKey);
    }).catch(() => undefined);
    // Báo một lần mỗi lần mở app, không cắt ngang bài đang học.
    const offLocked = onAccountLocked(() => {
      if (lockedTold) return;
      lockedTold = true;
      raise('accountLocked');
    });
    const offUser = session.onUserChange(event => {
      if (event.reason === 'signed-in' || event.reason === 'merged' || event.reason === 'recovered') {
        // Đăng nhập xong thì gỡ lời mời đăng nhập lại, giữ thông báo nghiêm trọng hơn.
        changed = true;
        setNotice(current => {
          if (current !== 'signedOut' && current !== 'mergedElsewhere') return current;
          remember(null);
          return null;
        });
      } else if (event.reason === 'merged-elsewhere') {
        raise('mergedElsewhere');
      } else if (event.reason === 'signed-out') {
        // Người dùng tự đăng xuất cũng phát sự kiện này; chỉ báo khi phiên bị chặn.
        if (session.blockedReason() === 'signed_out') raise('signedOut');
      } else if (event.reason === 'remote-deleted') {
        raise('accountDeleted');
      }
    });
    return () => {
      changed = true;
      offLocked();
      offUser();
    };
  }, []);

  const clear = useCallback(() => {
    remember(null);
    setNotice(null);
  }, []);
  /** Dải thông báo đã chừa sẵn phần tai thỏ nên màn bên dưới không chừa nữa. */
  return { notice, clear, banner: notice !== null && notice !== 'accountLocked' };
}

export function AccountNotice({ notice, clear, path, open, topInset }: {
  notice: NoticeKey | null;
  clear: () => void;
  path: string;
  open: (route: string) => void;
  topInset: number;
}) {
  const t = messages.useT();
  const go = (route: string) => { clear(); open(route); };
  if (!notice) return null;
  if (notice === 'accountLocked') {
    // Màn bị khóa đã nói điều này rồi
    if (path === '/tai-khoan-bi-khoa') return null;
    return <UpdateDialog
      testID="account-locked-dialog" mood="buon" stage="locked" title={t('lockedTitle')}
      description={<Text style={styles.description}>{t('accountLocked')}</Text>} dismiss={clear}
      actions={<>
        <UpdateAction secondary label={t('dismiss')} run={clear} />
        <UpdateAction label={t('view')} run={() => go('/tai-khoan-bi-khoa')} />
      </>} />;
  }
  return <View style={{ paddingTop: topInset + 8, backgroundColor: theme.colors.canvas }}>
    <View testID="account-notice" accessibilityRole="alert" style={styles.banner}>
      <Text style={styles.text}>{t(notice)}</Text>
      {notice !== 'accountDeleted' && <NoticeButton label={t('signIn')} run={() => go('/dang-nhap')} />}
      <NoticeButton label={t('dismiss')} run={clear} />
    </View>
  </View>;
}

function NoticeButton({ label, run }: { label: string; run: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={run}
    style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
    <Text style={styles.buttonText}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  banner: {
    marginHorizontal: 12, paddingVertical: 10, paddingHorizontal: 12, gap: 8,
    flexDirection: 'row', alignItems: 'center',
    borderWidth: 1, borderColor: '#e9b949', borderRadius: 16, backgroundColor: '#fdf1cf',
  },
  text: { flex: 1, color: theme.colors.ink, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22 },
  button: {
    minHeight: 44, paddingHorizontal: 14, justifyContent: 'center',
    borderWidth: 1, borderColor: theme.colors.line, borderRadius: 12, backgroundColor: theme.colors.surface,
  },
  pressed: { backgroundColor: theme.colors.surface2 },
  buttonText: { color: theme.colors.ink, fontFamily: theme.fonts.bodyBold, fontSize: 15 },
  description: { color: theme.colors.inkSoft, fontFamily: theme.fonts.body, fontSize: 15, lineHeight: 22, textAlign: 'center' },
});
