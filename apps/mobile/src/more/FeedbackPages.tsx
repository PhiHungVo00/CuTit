import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { request } from '@vietlearning/api-client';
import { markFeedbackRead, submitFeedback } from '@vietlearning/api-client/feedback';
import { FEEDBACK_LIMITS, FeedbackCreateMetaSchema, MyFeedbackListSchema, type FeedbackKind, type MyFeedback } from '@vietlearning/contracts/api';
import { session, authErrorMessage } from '../auth/session';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from './DetailParts';
import type { SubRouteProps } from './index';

const kinds = { bug: 'Báo lỗi', idea: 'Góp ý', other: 'Khác' } as const;
const states = { received: 'Đã nhận', in_progress: 'Đang xử lý', done: 'Đã xử lý' } as const;

export function FeedbackPage({ onBack, open, previousRoute }: SubRouteProps) {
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
      locale: 'vi', route, recentRoutes: [route],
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
  return <DetailPage title="Góp ý / Báo lỗi" onBack={onBack}>
    <DetailCard>
      <DetailText title>Gửi góp ý</DetailText>
      <DetailText>Góp ý được tách khỏi bài học để bạn gửi khi thuận tiện.</DetailText>
      {status === 'done' ? <>
        <DetailText>Đã gửi góp ý. Cảm ơn bạn!</DetailText>
        <DetailButton label="Gửi góp ý khác" onPress={() => setStatus('idle')} />
      </> : <>
        <DetailText title>Bạn muốn gửi gì?</DetailText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(Object.keys(kinds) as FeedbackKind[]).map(value => <DetailButton key={value} label={kinds[value]}
            disabled={status === 'sending'} selected={kind === value} onPress={() => setKind(value)} />)}
        </View>
        <DetailText title>Nội dung</DetailText>
        <DetailField accessibilityLabel="Nội dung" multiline value={body} editable={status !== 'sending'}
          maxLength={FEEDBACK_LIMITS.bodyMax} onChangeText={setBody} />
        <DetailText>{length}/{FEEDBACK_LIMITS.bodyMax}</DetailText>
        {error && <DetailText>{error}</DetailText>}
        <DetailButton primary label={status === 'sending' ? 'Đang gửi…' : 'Gửi góp ý'}
          disabled={Platform.OS !== 'android' || length < FEEDBACK_LIMITS.bodyMin || status === 'sending'}
          onPress={() => void send()} />
      </>}
      <DetailButton label="Góp ý của tôi" onPress={() => open('/gop-y/cua-toi')} />
    </DetailCard>
  </DetailPage>;
}

export function MyFeedbackPage({ onBack }: SubRouteProps) {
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
  const show = async (item: MyFeedback) => {
    setExpanded(expanded === item.id ? undefined : item.id);
    if (!item.unread) return;
    try {
      await markFeedbackRead(item.id);
      setItems(current => current?.map(entry => entry.id === item.id ? { ...entry, unread: false } : entry));
    } catch (err) { setError(authErrorMessage(err)); }
  };
  return <DetailPage title="Góp ý của tôi" onBack={onBack}>
    {!items && !error && <DetailText>Đang tải…</DetailText>}
    {error && <DetailCard><DetailText>{error}</DetailText><DetailButton label="Thử lại" onPress={() => {
      setError(''); setRevision(value => value + 1);
    }} /></DetailCard>}
    {items?.length === 0 && <DetailText>Bạn chưa gửi góp ý nào.</DetailText>}
    {items?.map(item => <DetailCard key={item.id}>
      <DetailButton label={`${kinds[item.kind]} · ${states[item.status]}${item.unread ? ' · Có tin mới' : ''}`}
        onPress={() => void show(item)} />
      <DetailText>{new Date(item.createdAt).toLocaleString('vi-VN')}</DetailText>
      {expanded === item.id && <>
        <DetailText>{item.body}</DetailText>
        {item.events.map((event, index) => <DetailText key={`${event.at}:${index}`}>
          {new Date(event.at).toLocaleString('vi-VN')}{event.status ? ` · ${states[event.status]}` : ''}{event.message ? `\n${event.message}` : ''}
        </DetailText>)}
      </>}
    </DetailCard>)}
  </DetailPage>;
}
