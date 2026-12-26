import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { markFeedbackRead, submitFeedback } from '@vietlearning/api-client/feedback';
import { FEEDBACK_LIMITS, FeedbackCreateMetaSchema, MyFeedbackListSchema, type FeedbackKind, type MyFeedback } from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { learnerFullMessages, settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from './DetailParts';
import type { SubRouteProps } from './index';

export function FeedbackPage({ onBack, open, previousRoute }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const lang = useUiLanguage();
  const [kind, setKind] = useState<FeedbackKind>('bug');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<'idle' | 'sending' | 'done'>('idle');
  const [error, setError] = useState('');
  const length = [...body.trim()].length;
  const send = async () => {
    if (status === 'sending') return;
    const route = previousRoute === '/tro-giup' ? '/tro-giup' : '/ho-so';
    const meta = FeedbackCreateMetaSchema.safeParse({ kind, body, context: {
      appVersion: '1.0', build: '1', platform: Platform.OS, osVersion: String(Platform.Version),
      locale: lang, route, recentRoutes: [route],
    } });
    if (!meta.success) return;
    setError('');
    setStatus('sending');
    try {
      await submitFeedback(meta.data, [], () => {});
      setStatus('done');
      setBody('');
    } catch (err) {
      setError(authErrorMessage(err));
      setStatus('idle');
    }
  };
  return <DetailPage title={t('fbTitle')} onBack={onBack}>
    <DetailCard>
      <DetailText title>{t('fbHeroTitle')}</DetailText>
      <DetailText>{t('fbHeroCopy')}</DetailText>
      {status === 'done' ? <>
        <DetailText>{lang === 'en' ? t('fbThanks') : 'Đã gửi góp ý. Cảm ơn bạn!'}</DetailText>
        <DetailButton label={t('fbAnother')} onPress={() => setStatus('idle')} />
      </> : <>
        <DetailText title>{t('fbKindLegend')}</DetailText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(['bug', 'idea', 'other'] as FeedbackKind[]).map(value => <DetailButton key={value} label={t(`fbKind.${value}`)}
            disabled={status === 'sending'} selected={kind === value} onPress={() => setKind(value)} />)}
        </View>
        <DetailText title>{t('fbBodyLabel')}</DetailText>
        <DetailField accessibilityLabel={t('fbBodyLabel')} multiline value={body} editable={status !== 'sending'}
          maxLength={FEEDBACK_LIMITS.bodyMax} onChangeText={setBody} />
        <DetailText>{length}/{FEEDBACK_LIMITS.bodyMax}</DetailText>
        {error && <DetailText>{error}</DetailText>}
        <DetailButton primary label={status === 'sending' ? t('fbSending') : (lang === 'en' ? t('fbSend') : 'Gửi góp ý')}
          disabled={Platform.OS !== 'android' || length < FEEDBACK_LIMITS.bodyMin || status === 'sending'}
          onPress={() => void send()} />
      </>}
      <DetailButton label={t('fbMine')} onPress={() => open('/gop-y/cua-toi')} />
    </DetailCard>
  </DetailPage>;
}

export function MyFeedbackPage({ onBack }: SubRouteProps) {
  const t = learnerFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [items, setItems] = useState<MyFeedback[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const owner = await session.info();
      if (!owner) return [];
      const response = await request('/v1/feedback/mine', { schema: MyFeedbackListSchema, signal: controller.signal,
        getToken: rejected => session.getUserToken(owner, rejected) });
      return response.items;
    };
    void load().then(list => { if (!controller.signal.aborted) setItems(list); })
      .catch(err => { if (!controller.signal.aborted) setError(authErrorMessage(err)); });
    return () => controller.abort();
  }, [revision]);
  const [expanded, setExpanded] = useState<string>();
  const statusLabel = (s: MyFeedback['status']) => s === 'done' && lang !== 'en' ? 'Đã xử lý' : t(`fbStatus.${s}`);
  const show = async (item: MyFeedback) => {
    setExpanded(expanded === item.id ? undefined : item.id);
    if (!item.unread) return;
    try {
      await markFeedbackRead(item.id);
      setItems(current => current?.map(entry => entry.id === item.id ? { ...entry, unread: false } : entry));
    } catch (err) { setError(authErrorMessage(err)); }
  };
  return <DetailPage title={t('fbMineTitle')} onBack={onBack}>
    {!items && !error && <DetailText>{t('fbLoading')}</DetailText>}
    {error && <DetailCard><DetailText>{error}</DetailText><DetailButton label={t('retry')} onPress={() => {
      setError(''); setRevision(value => value + 1);
    }} /></DetailCard>}
    {items?.length === 0 && <DetailText>{t('fbEmpty')}</DetailText>}
    {items?.map(item => <DetailCard key={item.id}>
      <DetailButton label={`${t(`fbKind.${item.kind}`)} · ${statusLabel(item.status)}${item.unread ? ` · ${ts('rowFeedbackDot')}` : ''}`}
        onPress={() => void show(item)} />
      <DetailText>{new Date(item.createdAt).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}</DetailText>
      {expanded === item.id && <>
        <DetailText>{item.body}</DetailText>
        {item.events.map((event, index) => <DetailText key={`${event.at}:${index}`}>
          {new Date(event.at).toLocaleString(lang === 'en' ? 'en-GB' : 'vi-VN')}{event.status ? ` · ${statusLabel(event.status)}` : ''}{event.message ? `\n${event.message}` : ''}
        </DetailText>)}
      </>}
    </DetailCard>)}
  </DetailPage>;
}
