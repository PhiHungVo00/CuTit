import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import { DisplayNameSchema, FriendProfileResponseSchema, FriendsResponseSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { displayNameMessages } from '../i18n/account';
import { DetailPage } from '../more/DetailParts';
import { PrimaryButton, QuietButton, SettingPaper, WebField } from '../more/WebControls';
import type { SubRouteProps } from '../more';
import { theme } from '../theme';
import { rememberProfileSave } from './profileChanges';

export function DisplayNameScreen({ onBack }: SubRouteProps) {
  const t = displayNameMessages.useT();
  const [name, setName] = useState('');
  const [errorKey, setErrorKey] = useState<'failed' | 'bad' | 'saveFailed' | ''>('');
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const binding = useRef<{ ownerId: string; getToken: RequestTokenProvider; signal: AbortSignal } | null>(null);
  useEffect(() => {
    const off = session.onUserChange(() => {
      binding.current = null;
      setName('');
      setSaving(false);
      setReady(false);
      setErrorKey('');
      setRevision(n => n + 1);
    });
    return off;
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setReady(false);
    const load = async () => {
      if (!(await session.info())) await session.getToken();
      const owner = await session.info();
      if (!owner) throw new Error();
      const getToken: RequestTokenProvider = rejected => session.getUserToken(owner, rejected);
      const profile = await request('/v1/friends', {
        schema: FriendsResponseSchema,
        getToken,
        signal,
      });
      if (!signal.aborted) {
        binding.current = { ownerId: owner.userId, getToken, signal };
        setName(profile.displayName ?? '');
        setReady(true);
      }
    };
    void load().catch(() => {
      if (!signal.aborted) setErrorKey('failed');
    });
    return () => {
      binding.current = null;
      controller.abort();
    };
  }, [revision]);

  const save = async () => {
    const input = DisplayNameSchema.safeParse(name);
    const options = binding.current;
    if (!options || saving) return;
    if (!input.success) {
      setErrorKey('bad');
      return;
    }
    setSaving(true);
    setErrorKey('');
    try {
      await request('/v1/friends/profile', {
        getToken: options.getToken,
        signal: options.signal,
        method: 'PUT',
        body: { displayName: input.data },
        schema: FriendProfileResponseSchema,
      });
      if (!options.signal.aborted && binding.current === options) {
        rememberProfileSave(options.ownerId, 'displayNameSaved');
        onBack();
      }
    } catch (err) {
      if (!options.signal.aborted) {
        setErrorKey((err as { status?: number } | null)?.status === 400 ? 'bad' : 'saveFailed');
      }
    } finally {
      if (!options.signal.aborted) setSaving(false);
    }
  };

  return (
    <DetailPage
      title={t('title')}
      eyebrow={t('profile')}
      back={t('back')}
      withArrowIcon={false}
      onBack={onBack}
    >
      <SettingPaper style={styles.card}>
        {ready ? (
          <>
            <Text style={styles.explain}>{t('explain')}</Text>
            <View style={styles.fieldGroup}>
              <Text style={styles.label}>{t('label')}</Text>
              <WebField
                accessibilityLabel={t('label')}
                value={name}
                maxLength={40}
                editable={!saving}
                invalid={errorKey === 'bad'}
                onChangeText={value => {
                  setName(value);
                  setErrorKey('');
                }}
              />
            </View>
            <Text style={styles.hint}>{t('hint')}</Text>
            {errorKey ? <Text style={styles.errorBox}>{t(errorKey)}</Text> : null}
            <PrimaryButton
              fullWidth
              label={t(saving ? 'busy' : 'save')}
              disabled={saving || name.trim().length < 2}
              onPress={() => void save()}
            />
          </>
        ) : errorKey ? (
          <>
            <Text style={styles.errorBox}>{t(errorKey)}</Text>
            <QuietButton
              label={t('retry')}
              onPress={() => {
                setErrorKey('');
                setRevision(n => n + 1);
              }}
            />
          </>
        ) : (
          <Text style={styles.hint}>{t('loading')}</Text>
        )}
      </SettingPaper>
    </DetailPage>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingHorizontal: 14,
    paddingVertical: 14,
    gap: 10,
  },
  explain: {
    fontFamily: theme.fonts.body,
    fontSize: 13.5,
    lineHeight: 20,
    color: theme.colors.inkMuted,
  },
  fieldGroup: {
    gap: 6,
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.ink,
  },
  hint: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  errorBox: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
});
