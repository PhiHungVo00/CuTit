/**
 * Rủ người chưa có trong CuTit: một lần bấm là mở bảng chia sẻ kèm link.
 * Chuyển từ `apps/mfe-learner/src/friends/InviteCard.tsx`. Dùng được cả với khách nên nằm ở tab Bạn bè.
 */
import { useState } from 'react';
import { Platform, Share, StyleSheet, Text, View } from 'react-native';
import type { FriendInvite } from '@vietlearning/contracts/api';
import { friendsMessages } from '../i18n/social';
import { useUiLanguage } from '../i18n';
import { PrimaryButton, QuietButton, SettingPaper, WebField } from '../more/WebControls';
import { theme } from '../theme';

/** Mở thẳng màn nhập mã đã điền sẵn trên web (cùng link với nút Gửi link mời của web) */
const INVITE_LINK = 'https://app.becutit.me/moi/';

export async function shareInvite(code: string, text: string): Promise<'shared' | 'dismissed' | 'failed'> {
  try {
    const result = await Share.share({ message: `${text}\n${INVITE_LINK}${encodeURIComponent(code)}` });
    return result.action === Share.sharedAction ? 'shared' : 'dismissed';
  } catch {
    return 'failed';
  }
}

export function InviteCard({ invite, lead, busy, onShare, onRenew, onAccept }: {
  invite: FriendInvite | null;
  /** Tab chưa có bạn nào: đây là việc chính của màn */
  lead: boolean;
  /** Yêu cầu đang chạy của cả tab (null = rảnh) */
  busy: string | null;
  onShare: () => void;
  onRenew: () => void;
  /** Trả true khi đã kết bạn, để gập ô nhập lại */
  onAccept: (code: string) => Promise<boolean>;
}) {
  const t = friendsMessages.useT();
  const lang = useUiLanguage();
  const [entering, setEntering] = useState(false);
  const [code, setCode] = useState('');
  const blocked = busy !== null || code.trim().length < 8;
  const accept = async () => {
    if (blocked || !(await onAccept(code.trim()))) return;
    setCode('');
    setEntering(false);
  };
  const ShareButton = lead ? PrimaryButton : QuietButton;
  return (
    <SettingPaper>
      <View>
        <Text accessibilityRole="header" style={styles.title}>{t('inviteTitle')}</Text>
        <Text style={styles.note}>{t('inviteHint')}</Text>
      </View>
      <ShareButton testID="friend-share-invite" fullWidth disabled={busy !== null} label={t(busy === 'invite' ? 'working' : 'share')} onPress={onShare} />
      {invite ? (
        <View style={styles.stack}>
          <Text style={styles.label}>{t('inviteCode')}</Text>
          <View style={styles.codeBox}>
            <Text testID="friend-invite-code" selectable style={styles.code}>{invite.code}</Text>
          </View>
          <View style={styles.expiry}>
            <Text style={[styles.note, styles.grow]}>
              {t('inviteExpires', {
                when: new Date(invite.expiresAt).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN', { dateStyle: 'short', timeStyle: 'short' }),
              })}
            </Text>
            <QuietButton disabled={busy !== null} label={t(busy === 'renew' ? 'working' : 'inviteNew')} onPress={onRenew} />
          </View>
        </View>
      ) : null}
      <QuietButton testID="friend-enter-code" fullWidth label={t('enterCode')} onPress={() => setEntering(value => !value)} />
      {entering ? (
        <View style={styles.stack}>
          <Text style={styles.label}>{t('acceptLabel')}</Text>
          <WebField
            testID="friend-code-input"
            accessibilityLabel={t('acceptLabel')}
            value={code}
            maxLength={20}
            autoFocus
            autoComplete="off"
            autoCorrect={false}
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            returnKeyType="done"
            onSubmitEditing={() => void accept()}
            onChangeText={setCode}
            style={styles.input}
          />
          <QuietButton testID="friend-accept-btn" fullWidth disabled={blocked} label={t(busy === 'accept' ? 'working' : 'acceptBtn')} onPress={() => void accept()} />
        </View>
      ) : null}
    </SettingPaper>
  );
}

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

const styles = StyleSheet.create({
  stack: {
    gap: 10,
  },
  title: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
  },
  codeBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.bookRim,
    borderRadius: 10,
    backgroundColor: theme.colors.zoneFriends,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  code: {
    fontFamily: mono,
    fontWeight: '800',
    fontSize: 24,
    lineHeight: 29,
    letterSpacing: 3.36,
    color: theme.colors.ink,
  },
  expiry: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
  },
  grow: {
    flex: 1,
    minWidth: 120,
  },
  input: {
    fontFamily: mono,
  },
});
