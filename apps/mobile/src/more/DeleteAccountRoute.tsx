/**
 * Màn Xóa tài khoản và dữ liệu (`/xoa-tai-khoan`).
 * - `?muc=huong-dan`: trang hướng dẫn xóa công khai (`DeleteAccountPage`).
 * - Mặc định: giao diện xóa tài khoản khớp web `apps/mfe-learner/src/account/AccountPanel.tsx`.
 */
import { ACCOUNT_DELETE_GRACE_DAYS } from '@vietlearning/contracts/api';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { deleteOwnAccount, type DeleteMode } from '../auth/deleteAccount';
import { session, authErrorMessage, type AuthUser } from '../auth/session';
import { accountMessages, dataMessages } from '../i18n/account';
import { deleteAccountMessages } from '../i18n/help';
import { learnerFullMessages } from '../i18n/learner';
import { theme } from '../theme';
import { DetailPage } from './DetailParts';
import { DeleteAccountPage } from './HelpPages';
import type { SubRouteProps } from './index';
import { PrimaryButton, QuietButton, WebField } from './WebControls';

export function DeleteAccountRoute(props: SubRouteProps) {
  if (props.route?.includes('?muc=huong-dan')) return <DeleteAccountPage {...props} />;
  return <DeleteAccountActions {...props} />;
}

function DeleteAccountActions({ onBack, open, previousRoute }: SubRouteProps) {
  const t = accountMessages.useT();
  const th = deleteAccountMessages.useT();
  const td = dataMessages.useT();
  const tl = learnerFullMessages.useT();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [mode, setMode] = useState<DeleteMode | 'guest-confirm'>();
  const [word, setWord] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);

  useEffect(() => {
    let mounted = true;
    void session
      .info()
      .then(info => {
        if (mounted) setOwner(info);
      })
      .catch(() => {
        if (mounted) setError(t('errGeneric'));
      });
    return () => {
      mounted = false;
    };
  }, [t]);

  const locked = previousRoute === '/tai-khoan-bi-khoa';
  const graceLabel = locked
    ? td('lockedDeleteGrace', { days: ACCOUNT_DELETE_GRACE_DAYS })
    : t('deleteGrace', { days: ACCOUNT_DELETE_GRACE_DAYS });
  const nowBtnLabel = locked ? td('lockedDeleteNow') : t('deleteNow');
  const cancelLabel = locked ? td('lockedCancel') : t('cancel');

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      const kind = (failure as { kind?: string } | null)?.kind;
      if((failure as {code?:string}|null)?.code==='account_deleted_local_cleanup')setError(authErrorMessage(failure));
      else setError(t(kind === 'offline' || kind === 'timeout' ? 'errNetwork' : 'errGeneric'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function confirmNow() {
    if (owner?.kind !== 'account') {
      setMode('guest-confirm');
      return;
    }
    void run(async () => {
      let confirmation = locked ? td('lockedDeleteWord') : t('deleteWordGoogle');
      if (owner?.providers.includes('password') && !locked) {
        const password = (await session.identities()).find(identity => identity.provider === 'password');
        if (!password?.display) throw new Error('missing-username');
        confirmation = password.display;
      }
      setWord(confirmation);
      setMode('now');
    });
  }

  function remove() {
    if (!mode || (mode === 'now' && (!word || typed.trim().toLowerCase() !== word.toLowerCase()))) return;
    const apiMode: DeleteMode = mode === 'guest-confirm' ? 'now' : mode;
    void run(async () => {
      await deleteOwnAccount(owner ?? null, apiMode);
      setTyped('');
      setWord('');
      setOwner(null);
      setDone(true);
    });
  }

  const nowMismatch = mode === 'now' && typed.trim().toLowerCase() !== word.toLowerCase();

  return (
    <DetailPage title={th('title')} eyebrow={th('eyebrow')} onBack={onBack}>
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>
          {t('deleteTitle')}
        </Text>
        {done ? (
          <>
            <Text style={styles.body}>
              {mode === 'grace' ? t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS }) : tl('deleted')}
            </Text>
            <PrimaryButton fullWidth label={th('home')} onPress={() => open('/')} />
          </>
        ) : owner === undefined ? (
          error ? null : <ActivityIndicator color={theme.colors.accent} accessibilityLabel={t('working')} />
        ) : mode === 'grace' ? (
          <>
            <Text style={styles.body}>
              {locked ? td('lockedDeleteWarn') : t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS })}
            </Text>
            <View accessibilityRole="alert" style={styles.dangerBox}>
              <Text style={styles.dangerAlertText}>
                {t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS })}
              </Text>
              <Pressable
                testID="delete-account-confirm"
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={remove}
                style={({ pressed }) => [
                  styles.dangerBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                {busy ? (
                  <View style={styles.busyRow}>
                    <ActivityIndicator size="small" color="#ffffff" />
                    <Text style={styles.dangerBtnText}>{t('working')}</Text>
                  </View>
                ) : (
                  <Text style={styles.dangerBtnText}>{graceLabel}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setMode(undefined);
                  setTyped('');
                  setError('');
                }}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                <Text style={styles.secondaryBtnText}>{cancelLabel}</Text>
              </Pressable>
            </View>
          </>
        ) : mode === 'guest-confirm' ? (
          <>
            <Text style={styles.body}>{tl('resetConfirm')}</Text>
            <View accessibilityRole="alert" style={styles.dangerBox}>
              <Text style={styles.dangerAlertText}>{tl('resetConfirm')}</Text>
              <Pressable
                testID="delete-account-confirm"
                accessibilityRole="button"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={remove}
                style={({ pressed }) => [
                  styles.dangerBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                {busy ? (
                  <View style={styles.busyRow}>
                    <ActivityIndicator size="small" color="#ffffff" />
                    <Text style={styles.dangerBtnText}>{t('working')}</Text>
                  </View>
                ) : (
                  <Text style={styles.dangerBtnText}>{tl('resetYes')}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setMode(undefined);
                  setError('');
                }}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                <Text style={styles.secondaryBtnText}>{cancelLabel}</Text>
              </Pressable>
            </View>
          </>
        ) : mode === 'now' ? (
          <>
            <Text style={styles.body}>
              {owner?.kind === 'account'
                ? locked
                  ? td('lockedDeleteWarn')
                  : t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS })
                : tl('resetConfirm')}
            </Text>
            <View style={styles.dangerBox}>
              <Text accessibilityRole="alert" style={styles.dangerAlertText}>
                {locked ? td('lockedDeleteType', { word }) : t('deleteNowAsk', { word })}
              </Text>
              <View style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{t('deleteConfirmField')}</Text>
                <WebField
                  value={typed}
                  onChangeText={setTyped}
                  editable={!busy}
                  maxLength={64}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="off"
                  accessibilityLabel={t('deleteConfirmField')}
                />
              </View>
              <Pressable
                testID="delete-account-confirm"
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || nowMismatch, busy }}
                disabled={busy || nowMismatch}
                onPress={remove}
                style={({ pressed }) => [
                  styles.dangerBtn,
                  (busy || nowMismatch) && styles.dimmed,
                  pressed && !busy && !nowMismatch && styles.pressedSoft,
                ]}
              >
                {busy ? (
                  <View style={styles.busyRow}>
                    <ActivityIndicator size="small" color="#ffffff" />
                    <Text style={styles.dangerBtnText}>{t('working')}</Text>
                  </View>
                ) : (
                  <Text style={styles.dangerBtnText}>{t('deleteNowGo')}</Text>
                )}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => {
                  setMode(undefined);
                  setTyped('');
                  setError('');
                }}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                <Text style={styles.secondaryBtnText}>{cancelLabel}</Text>
              </Pressable>
            </View>
          </>
        ) : (
          <>
            <Text style={styles.body}>
              {owner?.kind === 'account'
                ? locked
                  ? td('lockedDeleteWarn')
                  : t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS })
                : tl('resetConfirm')}
            </Text>
            {owner?.kind === 'account' ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={() => setMode('grace')}
                style={({ pressed }) => [
                  styles.secondaryBtn,
                  busy && styles.dimmed,
                  pressed && !busy && styles.pressedSoft,
                ]}
              >
                <Text style={styles.secondaryBtnText}>{graceLabel}</Text>
              </Pressable>
            ) : null}
            <Pressable
              testID="delete-account-now"
              accessibilityRole="button"
              accessibilityState={{ disabled: busy, busy }}
              disabled={busy}
              onPress={confirmNow}
              style={({ pressed }) => [
                styles.secondaryBtn,
                busy && styles.dimmed,
                pressed && !busy && styles.pressedSoft,
              ]}
            >
              <Text style={styles.secondaryBtnText}>{busy ? t('working') : nowBtnLabel}</Text>
            </Pressable>
            {!owner ? (
              <QuietButton fullWidth label={th('signIn')} onPress={() => open('/dang-nhap')} />
            ) : null}
          </>
        )}
        {error ? (
          <View accessibilityRole="alert" style={styles.dangerBox}>
            <Text style={styles.dangerAlertText}>{error}</Text>
          </View>
        ) : null}
      </View>

      <QuietButton fullWidth label={th('privacy')} onPress={() => open('/quyen-rieng-tu')} />
      <QuietButton fullWidth label={th('howTitle')} onPress={() => open('/xoa-tai-khoan?muc=huong-dan')} />
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface,
    padding: 16,
    gap: 12,
    boxShadow: '0 2px 0 rgba(40, 98, 73, 0.07)',
  },
  heading: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 18,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
  },
  dangerBox: {
    gap: 8,
    borderRadius: 12,
    backgroundColor: theme.colors.dangerSoft,
    padding: 12,
  },
  dangerAlertText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.dangerInk,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 19,
    color: theme.colors.inkSoft,
  },
  dangerBtn: {
    minHeight: 48,
    width: '100%',
    borderRadius: 12,
    backgroundColor: theme.colors.danger,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerBtnText: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 15,
    color: '#ffffff',
  },
  secondaryBtn: {
    minHeight: 48,
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.lineStrong,
    backgroundColor: theme.colors.surface2,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    color: theme.colors.ink,
  },
  busyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dimmed: {
    opacity: 0.5,
  },
  pressedSoft: {
    opacity: 0.85,
  },
});
