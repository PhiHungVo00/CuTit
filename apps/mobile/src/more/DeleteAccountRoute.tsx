import { ACCOUNT_DELETE_GRACE_DAYS } from '@vietlearning/contracts/api';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator } from 'react-native';
import { deleteOwnAccount, type DeleteMode } from '../auth/deleteAccount';
import { session, type AuthUser } from '../auth/session';
import { accountMessages, dataMessages } from '../i18n/account';
import { deleteAccountMessages } from '../i18n/help';
import { learnerFullMessages } from '../i18n/learner';
import { DetailPage, DetailText } from './DetailParts';
import { DeleteAccountPage } from './HelpPages';
import type { SubRouteProps } from './index';
import { PrimaryButton, QuietButton, SettingPaper, WebField } from './WebControls';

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
  const [mode, setMode] = useState<DeleteMode>();
  const [word, setWord] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);

  useEffect(() => {
    let mounted = true;
    void session.info().then(info => {
      if (mounted) setOwner(info);
    }).catch(() => {
      if (mounted) setError(t('errGeneric'));
    });
    return () => { mounted = false; };
  }, [t]);

  const locked = previousRoute === '/tai-khoan-bi-khoa';
  const graceLabel = locked ? td('lockedDeleteGrace', { days: ACCOUNT_DELETE_GRACE_DAYS }) :
    t('deleteGrace', { days: ACCOUNT_DELETE_GRACE_DAYS });

  async function run(action: () => Promise<void>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      const kind = (failure as { kind?: string } | null)?.kind;
      setError(t(kind === 'offline' || kind === 'timeout' ? 'errNetwork' : 'errGeneric'));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  function confirmNow() {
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
    if (!mode || mode === 'now' && (!word || typed.trim().toLowerCase() !== word.toLowerCase())) return;
    void run(async () => {
      await deleteOwnAccount(owner ?? null, mode);
      setTyped('');
      setWord('');
      setOwner(null);
      setDone(true);
    });
  }

  return (
    <DetailPage title={th('title')} onBack={onBack}>
      <SettingPaper>
        {done ? (
          <>
            <DetailText>{mode === 'grace' ? t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS }) : tl('deleted')}</DetailText>
            <PrimaryButton fullWidth label={th('home')} onPress={() => open('/')} />
          </>
        ) : owner === undefined ? (
          error ? null : <ActivityIndicator accessibilityLabel={t('working')} />
        ) : mode ? (
          <>
            <DetailText>{mode === 'grace' ? t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS }) : t('deleteNowAsk', { word })}</DetailText>
            {mode === 'now' && (
              <WebField value={typed} onChangeText={setTyped} editable={!busy} maxLength={64}
                autoCapitalize="none" autoCorrect={false} autoComplete="off"
                accessibilityLabel={t('deleteConfirmField')} />
            )}
            <QuietButton fullWidth testID="delete-account-confirm" label={busy ? t('working') : mode === 'grace' ? graceLabel : t('deleteNowGo')}
              disabled={busy || mode === 'now' && typed.trim().toLowerCase() !== word.toLowerCase()} onPress={remove} />
            <QuietButton fullWidth label={t('cancel')} disabled={busy} onPress={() => {
              setMode(undefined);
              setTyped('');
              setError('');
            }} />
          </>
        ) : (
          <>
            <DetailText>{owner?.kind === 'account' ? t('deleteHint', { days: ACCOUNT_DELETE_GRACE_DAYS }) : tl('resetConfirm')}</DetailText>
            {owner?.kind === 'account' && <QuietButton fullWidth label={graceLabel} disabled={busy} onPress={() => setMode('grace')} />}
            <QuietButton fullWidth testID="delete-account-now" label={busy ? t('working') : t('deleteNow')} disabled={busy} onPress={confirmNow} />
            {!owner && <QuietButton fullWidth label={th('signIn')} onPress={() => open('/dang-nhap')} />}
          </>
        )}
        {!!error && <DetailText>{error}</DetailText>}
      </SettingPaper>
      <QuietButton fullWidth label={th('privacy')} onPress={() => open('/quyen-rieng-tu')} />
      <QuietButton fullWidth label={th('howTitle')} onPress={() => open('/xoa-tai-khoan?muc=huong-dan')} />
    </DetailPage>
  );
}
