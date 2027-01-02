/**
 * Rủ người chưa có trong CuTit: một lần bấm là mở bảng chia sẻ kèm link.
 * Chuyển từ `apps/mfe-learner/src/friends/InviteCard.tsx`. Dùng được cả với khách nên nằm ở tab Bạn bè.
 */
import { useState } from 'react';
import { Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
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

  const compactCode = invite ? (
    <View style={styles.codeBlock}>
      <View style={styles.codeRow}>
        <View style={styles.codePair}>
          <Text style={styles.codeLabel}>{t('inviteCodeShort')}</Text>
          <Text testID="friend-invite-code" selectable style={styles.code}>{invite.code}</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy !== null }}
          disabled={busy !== null}
          onPress={onRenew}
          style={({ pressed }) => [styles.textBtn, busy !== null && styles.dimmed, pressed && busy === null && styles.textBtnPressed]}
        >
          <Text style={styles.textBtnLabel}>{t(busy === 'renew' ? 'working' : 'inviteNew')}</Text>
        </Pressable>
      </View>
      <Text style={styles.expiryNote}>
        {`${t('inviteExpires', {
          when: new Date(invite.expiresAt).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN', { dateStyle: 'short', timeStyle: 'short' }),
        })} · ${t('inviteSingleUse')}`}
      </Text>
    </View>
  ) : null;

  const enterForm = entering ? (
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
  ) : null;

  const hiddenHeading = (
    <Text accessibilityRole="header" style={styles.srOnly}>
      {t('inviteTitle')}
    </Text>
  );

  if (lead) {
    return (
      <View style={styles.leadWrap}>
        {hiddenHeading}
        <PrimaryButton testID="friend-share-invite" fullWidth disabled={busy !== null} label={t(busy === 'invite' ? 'working' : 'share')} onPress={onShare} />
        {compactCode}
        <Pressable
          testID="friend-enter-code"
          accessibilityRole="button"
          accessibilityState={{ expanded: entering }}
          onPress={() => setEntering(value => !value)}
          style={({ pressed }) => [styles.textBtn, styles.centerBtn, pressed && styles.textBtnPressed]}
        >
          <Text style={styles.textBtnLabel}>{t('hasCode')}</Text>
        </Pressable>
        {enterForm}
      </View>
    );
  }

  return (
    <View>
      <SettingPaper>
        {hiddenHeading}
        <View style={styles.rowActions}>
          <QuietButton
            testID="friend-share-invite"
            disabled={busy !== null}
            label={t(busy === 'invite' ? 'working' : 'share')}
            onPress={onShare}
            style={styles.rowActionBtn}
          />
          <QuietButton
            testID="friend-enter-code"
            label={t('enterCode')}
            onPress={() => setEntering(value => !value)}
            style={styles.rowActionBtn}
          />
        </View>
        {enterForm}
        {compactCode}
      </SettingPaper>
    </View>
  );
}

const mono = Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' });

const styles = StyleSheet.create({
  leadWrap: {
    gap: 6,
  },
  stack: {
    gap: 10,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  rowActionBtn: {
    flexGrow: 1,
    flexBasis: 130,
    alignSelf: 'auto',
  },
  codeBlock: {
    gap: 2,
  },
  codeRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    columnGap: 8,
    rowGap: 0,
  },
  codePair: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  codeLabel: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  code: {
    fontFamily: mono,
    fontWeight: '800',
    fontSize: 15,
    lineHeight: 20,
    letterSpacing: 1.2,
    color: theme.colors.ink,
  },
  expiryNote: {
    fontFamily: theme.fonts.body,
    fontSize: 12,
    lineHeight: 17,
    color: theme.colors.inkMuted,
    includeFontPadding: false,
  },
  textBtn: {
    minHeight: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
  },
  centerBtn: {
    alignSelf: 'center',
  },
  textBtnPressed: {
    backgroundColor: theme.colors.surface2,
  },
  textBtnLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  dimmed: {
    opacity: 0.55,
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
  },
  input: {
    fontFamily: mono,
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    margin: -1,
    padding: 0,
    overflow: 'hidden',
    left: -10000,
  },
});
