import { useEffect, useRef, useState } from 'react';
import { request, type RequestTokenProvider } from '@vietlearning/api-client';
import { DisplayNameSchema, FriendProfileResponseSchema } from '@vietlearning/contracts/api';
import { session } from '../auth/session';
import { displayNameMessages } from '../i18n/account';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';

export function DisplayNameScreen({ onBack }: SubRouteProps) {
  const t = displayNameMessages.useT();
  const [name, setName] = useState('');
  const [errorKey, setErrorKey] = useState<'failed' | 'bad' | 'saveFailed' | ''>('');
  const [saving, setSaving] = useState(false);
  const [ready, setReady] = useState(false);
  const [revision, setRevision] = useState(0);
  const binding = useRef<{ getToken: RequestTokenProvider; signal: AbortSignal } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const load = async () => {
      if (!(await session.info())) await session.getToken();
      const owner = await session.info();
      if (!owner) throw new Error();
      const getToken: RequestTokenProvider = rejected => session.getUserToken(owner, rejected);
      const profile = await request('/v1/friends/profile', { schema: FriendProfileResponseSchema, getToken, signal });
      if (!signal.aborted) {
        binding.current = { getToken, signal };
        setName(profile.displayName ?? '');
        setReady(true);
      }
    };
    void load().catch(() => { if (!signal.aborted) setErrorKey('failed'); });
    return () => { binding.current = null; controller.abort(); };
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
      await request('/v1/friends/profile', { ...options, method: 'PUT', body: { displayName: input.data }, schema: FriendProfileResponseSchema });
      if (!options.signal.aborted) onBack();
    } catch {
      if (!options.signal.aborted) setErrorKey('saveFailed');
    } finally {
      if (!options.signal.aborted) setSaving(false);
    }
  };

  return <DetailPage title={t('title')} eyebrow={t('profile')} onBack={onBack}>
    <DetailCard>
      {ready ? <>
        <DetailText>{t('explain')}</DetailText>
        <DetailText title>{t('label')}</DetailText>
        <DetailField accessibilityLabel={t('label')} value={name} maxLength={40}
          editable={!saving} onChangeText={value => { setName(value); setErrorKey(''); }} />
        <DetailText>{t('hint')}</DetailText>
        <DetailButton primary label={t(saving ? 'busy' : 'save')} disabled={saving || name.trim().length < 2} onPress={() => void save()} />
      </> : errorKey ? <DetailButton label={t('retry')} onPress={() => { setErrorKey(''); setRevision(n => n + 1); }} />
        : <DetailText>{t('loading')}</DetailText>}
      {errorKey ? <DetailText>{t(errorKey)}</DetailText> : null}
    </DetailCard>
  </DetailPage>;
}
