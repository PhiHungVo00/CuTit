import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { send } from '@vietlearning/api-client';
import { AVATAR_NO_CONTENT, AvatarPutBodySchema, ME_AVATAR_PATH } from '@vietlearning/contracts/api/avatar';
import { authErrorMessage, session, type AuthUser } from '../auth/session';
import { avatarMessages } from '../i18n/account';
import { settingsFullMessages } from '../i18n/learner';
import { knowledgeMessages } from '../i18n/tools';
import { DetailButton, DetailCard, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';
import { theme } from '../theme';
// Ảnh mẫu đã duyệt từ CuTit và avatar-art của web, nguyên byte WebP để gửi qua hợp đồng avatar.
import presets from './avatarPresets.json';

export function ownAvatar(owner: AuthUser, signal: AbortSignal): Promise<string | undefined> {
  return send('/v1' + ME_AVATAR_PATH, 'GET', undefined, signal, 'image/webp, image/jpeg', false, {
    getToken: rejected => session.getUserToken(owner, rejected),
  }).then(async response => {
    if (response.status === AVATAR_NO_CONTENT) return;
    const file = await response.blob();
    if (signal.aborted) return;
    return new Promise<string | undefined>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.readAsDataURL(file);
    });
  });
}

export function AvatarPage({ onBack }: SubRouteProps) {
  const t = avatarMessages.useT();
  const ts = settingsFullMessages.useT();
  const tk = knowledgeMessages.useT();
  const [owner, setOwner] = useState<AuthUser | null>();
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [hasAvatar, setHasAvatar] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void session.info().then(async user => {
      if (controller.signal.aborted) return;
      setOwner(user);
      if (user?.kind === 'account') {
        const avatar = await ownAvatar(user, controller.signal);
        if (!controller.signal.aborted) setHasAvatar(Boolean(avatar));
      }
    }).catch(() => undefined);
    return () => controller.abort();
  }, []);

  const save = async (remove = false) => {
    if (busy || owner?.kind !== 'account') return;
    setBusy(true);
    setError('');
    try {
      const body = remove ? undefined : AvatarPutBodySchema.parse({ image: presets[index].image });
      const result = await send('/v1' + ME_AVATAR_PATH, remove ? 'DELETE' : 'PUT', body, undefined, undefined, false, {
        getToken: rejected => session.getAccountToken(owner.userId, rejected),
      });
      if (result.status !== AVATAR_NO_CONTENT) throw new Error();
      onBack();
    } catch (err) { setError(authErrorMessage(err)); }
    finally { setBusy(false); }
  };

  return <DetailPage title={t('name')} eyebrow={t('intro')} back={t('back')} onBack={onBack}>
    <DetailCard>
      <View style={styles.stage}>
        <Image accessibilityLabel={t('preview')} source={{ uri: 'data:image/webp;base64,' + presets[index].image }}
          style={styles.avatar} resizeMode="contain" />
      </View>
      <DetailText title>{t('preset')}</DetailText>
      <View style={styles.picks}>
        {presets.map((item, i) => {
          const label = item.label === 'Nam' ? tk('gender.male') : item.label === 'Nữ' ? tk('gender.female') : item.label;
          return <DetailButton key={item.label} label={label} selected={index === i} disabled={busy} onPress={() => setIndex(i)} />;
        })}
      </View>
      {owner?.kind === 'account' ? <>
        <DetailButton primary label={t(busy ? 'saving' : 'save')} disabled={busy} onPress={() => void save()} />
        {hasAvatar && <DetailButton label={ts('avatarRemove')} disabled={busy} onPress={() => void save(true)} />}
      </> : <DetailText>{t('guest')}</DetailText>}
      {error && <DetailText>{error}</DetailText>}
    </DetailCard>
  </DetailPage>;
}
const styles = StyleSheet.create({
  stage: { alignItems: 'center', backgroundColor: theme.colors.surface2, borderRadius: theme.radius.lg },
  avatar: { width: '100%', maxWidth: 256, aspectRatio: 1 },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
