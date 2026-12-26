import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GatewayRequestError } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import { AgeDeclareRequestSchema, HandleSchema } from '@vietlearning/contracts/api/account';
import type { SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import type { FriendRequest } from '@vietlearning/contracts/api/friends';
import type { z } from 'zod';
import { View } from 'react-native';
import { authErrorMessage, session } from '../auth/session';
import { socialFullMessages } from '../i18n/social';
import { accountMessages } from '../i18n/account';
import { settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import type { SubRouteProps } from '../more';
import { dayKey, friendsApi } from './friendsApi';
import { ConversationPage, InboxPage, CreateGroupPage, OpenDirectPage } from './SocialChat';

export const social = createSocialRest();

export function useSocialAction() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const run = async (action: (signal: AbortSignal) => Promise<string | void>, errorText?: (err: unknown) => string) => {
    if (running.current) return;
    const operation = new AbortController();
    controller.current = operation;
    running.current = true;
    setBusy(true);
    setNotice('');
    try {
      const text = await action(operation.signal);
      if (!operation.signal.aborted && text) setNotice(text);
    } catch (err) {
      if (!operation.signal.aborted) setNotice(errorText ? errorText(err) : authErrorMessage(err));
    } finally {
      running.current = false;
      if (!operation.signal.aborted) setBusy(false);
    }
  };
  return { busy, notice, run };
}

export function useSocialChatAvailable(enabled: boolean) {
  const [available, setAvailable] = useState<boolean>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void social.getSocialMe(controller.signal).then(me => {
      if (!controller.signal.aborted) setAvailable(me.chatAvailable !== false);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);
  return available;
}

export type SocialProps = SubRouteProps & { route: string };
type Me = z.infer<typeof SocialMeSchema>;

function Gate({ title, friendsOnly, children, onBack, open }: SubRouteProps & {
  title: string; friendsOnly: boolean; children: ReactNode;
}) {
  const t = socialFullMessages.useT();
  const ta = accountMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [me, setMe] = useState<Me>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState('');
  const action = useSocialAction();
  const reload = () => { setFailed(false); setRevision(value => value + 1); };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const fetchMe = () => {
      void social.getSocialMe(controller.signal).then(data => {
        if (active) {
          setMe(data);
          setInput(data.ineligible === 'age_unknown' && !friendsOnly ? '' : data.suggestedHandle ?? '');
        }
      }).catch(() => { if (active) setFailed(true); });
    };
    const off = session.onUserChange(() => {
      if (!active) return;
      setMe(undefined);
      setFailed(false);
      setRevision(value => value + 1);
    });
    fetchMe();
    return () => { active = false; off(); controller.abort(); };
  }, [revision, friendsOnly]);

  const reason = me?.ineligible;
  const blocked = !friendsOnly && me?.chatAvailable === false;
  if (!failed && me && !blocked && (reason === null || (friendsOnly && Boolean(me.handle) && (reason === 'minor' || reason === 'age_unknown')))) {
    return <>{children}</>;
  }

  return <DetailPage title={title} eyebrow={ts('friendsScreenTitle')} zone="friends" onBack={onBack}>
    <DetailCard>
      {failed ? <>
        <DetailText>{lang === 'en' ? t('failed') : 'Chưa tải được. Hãy thử lại.'}</DetailText><DetailButton label={t('retry')} onPress={reload} />
      </> : !me ? <DetailText>{t('loading')}</DetailText>
      : blocked ? <DetailText>{lang === 'en' ? t('unavailable') : 'Tin nhắn chưa hoạt động.'}</DetailText>
      : reason === 'guest' ? <>
        <DetailText title>{t('gate.guestTitle')}</DetailText>
        <DetailText>{t('gate.guestBody')}</DetailText>
        <DetailButton primary label={t('gate.guestCta')} onPress={() => open('/dang-nhap?tab=dang-ky')} />
        <DetailButton label={ta('tabLogin')} onPress={() => open('/dang-nhap')} />
      </> : reason === 'restricted' ? <DetailText>{t('gate.restrictedBody')}</DetailText>
      : reason === 'pending_deletion' ? <DetailText>{t('gate.pendingBody')}</DetailText>
      : reason === 'minor' && !friendsOnly ? <DetailText>{lang === 'en' ? 'This account does not meet the age requirement for messaging.' : 'Tài khoản chưa đủ tuổi để sử dụng tin nhắn.'}</DetailText>
      : reason === 'age_unknown' && !friendsOnly ? <>
        <DetailText title>{lang === 'en' ? 'Confirm your age' : 'Xác nhận độ tuổi'}</DetailText>
        <DetailText>{lang === 'en' ? 'Enter your birth year to check messaging eligibility.' : 'Nhập năm sinh để kiểm tra điều kiện nhắn tin.'}</DetailText>
        <DetailField accessibilityLabel={lang === 'en' ? 'Birth year' : 'Năm sinh'} placeholder={lang === 'en' ? 'Birth year' : 'Năm sinh'} keyboardType="number-pad"
          value={input} onChangeText={setInput} maxLength={4} editable={!action.busy} />
        <DetailButton primary label={lang === 'en' ? 'Continue' : 'Tiếp tục'} disabled={action.busy || !/^\d{4}$/.test(input)}
          onPress={() => void action.run(async signal => {
            const parsed = AgeDeclareRequestSchema.safeParse({ birthYear: Number(input) });
            if (!parsed.success) return lang === 'en' ? 'Invalid birth year.' : 'Năm sinh chưa hợp lệ.';
            await social.declareAge(parsed.data.birthYear, signal);
            setInput('');
            reload();
          })} />
      </> : <>
        <DetailText title>{t('handle.title')}</DetailText>
        <DetailText>{t('handle.intro')}</DetailText>
        <DetailField accessibilityLabel={t('handle.label')} value={input} onChangeText={setInput}
          autoCapitalize="none" autoCorrect={false} maxLength={24} editable={!action.busy} />
        <DetailText>{t('handle.hint')}</DetailText>
        <DetailButton primary label={t('handle.save')} disabled={action.busy || !HandleSchema.safeParse(input.trim()).success}
          onPress={() => void action.run(async signal => {
            await social.setHandle(input.trim(), signal); reload();
          }, error => error instanceof GatewayRequestError && error.code === 'display_name_required'
            ? t('handle.err.display_name_required') : authErrorMessage(error))} />
        <DetailButton label={t('handle.openProfile')} onPress={() => open('/ho-so/ten-hien-thi')} />
      </>}
      {action.notice && <DetailText>{action.notice}</DetailText>}
      {friendsOnly && <DetailButton label={t('find.enterCode')} onPress={() => open('/moi')} />}
    </DetailCard>
  </DetailPage>;
}

function FindFriendPage({ onBack, open, route }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const [handle, setHandle] = useState('');
  const [requests, setRequests] = useState<FriendRequest[]>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const action = useSocialAction();
  const showRequests = route === '/ban-be/tim/loi-moi';
  useEffect(() => {
    const controller = new AbortController();
    void social.listFriendRequests(controller.signal).then(result => {
      if (!controller.signal.aborted) setRequests(result.requests);
    }).catch(err => { if (!controller.signal.aborted) setError(authErrorMessage(err)); });
    return () => controller.abort();
  }, [revision]);
  const respond = (item: FriendRequest, accepted: boolean) => void action.run(async signal => {
    await (accepted ? social.acceptFriendRequest(item.id, signal) : social.declineFriendRequest(item.id, signal));
    setRequests(list => list?.filter(entry => entry.id !== item.id));
    return accepted ? t('req.accepted', { name: item.from.displayName }) : t('req.declined');
  });

  return <DetailPage title={showRequests ? t('req.title') : t('find.title')} eyebrow={ts('friendsScreenTitle')} zone="friends" onBack={onBack}>
    {showRequests ? <>
      {!requests && !error && <DetailText>{t('loading')}</DetailText>}
      {error && <DetailCard><DetailText>{error}</DetailText><DetailButton label={t('retry')} onPress={() => {
        setError(''); setRevision(n => n + 1);
      }} /></DetailCard>}
      {requests?.length === 0 && <DetailText>{t('req.empty')}</DetailText>}
      {requests?.map(item => <DetailCard key={item.id}>
        <DetailText>{item.from.displayName} · {t('req.wants')}</DetailText>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <DetailButton primary label={t('req.accept')} disabled={action.busy} onPress={() => respond(item, true)} />
          <DetailButton label={t('req.decline')} disabled={action.busy} onPress={() => respond(item, false)} />
        </View>
      </DetailCard>)}
    </> : <DetailCard>
      <DetailText title>{t('find.label')}</DetailText>
      <DetailField accessibilityLabel={t('find.label')} autoCapitalize="none" autoCorrect={false}
        value={handle} onChangeText={setHandle} editable={!action.busy} maxLength={24} />
      <DetailText>{t('find.hint')}</DetailText>
      <DetailButton primary label={action.busy ? t('find.sending') : t('find.submit')} disabled={action.busy || !handle.trim()}
        onPress={() => void action.run(async signal => {
          const parsed = HandleSchema.safeParse(handle.trim());
          if (!parsed.success) return t('find.badHandle');
          await social.sendFriendRequest(parsed.data, signal);
          setHandle('');
          return t('find.sent');
        }, err => err instanceof GatewayRequestError && err.code === 'handle_not_found'
          ? t('find.err.handle_not_found') : authErrorMessage(err))} />
      <DetailButton label={requests?.length ? t('find.viewRequests', { n: requests.length }) : t('find.viewRequestsNone')}
        onPress={() => open('/ban-be/tim/loi-moi')} />
      <DetailButton label={t('find.enterCode')} onPress={() => open('/moi')} />
    </DetailCard>}
    {action.notice && <DetailText>{action.notice}</DetailText>}
  </DetailPage>;
}

function InvitePage({ route, onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const [code, setCode] = useState(route.slice('/moi/'.length));
  const [done, setDone] = useState(false);
  const action = useSocialAction();
  return <DetailPage title={t('invite.title')} eyebrow={ts('friendsScreenTitle')} zone="friends" onBack={onBack}>
    <DetailCard>
      <DetailText title>{t('invite.label')}</DetailText>
      <DetailField value={code} onChangeText={setCode} accessibilityLabel={t('invite.label')}
        maxLength={8} editable={!action.busy && !done} autoCapitalize="characters" autoCorrect={false} />
      <DetailText>{t('invite.hint')}</DetailText>
      {done ? <DetailButton label={t('invite.toFriends')} onPress={() => open('/ban-be')} />
        : <DetailButton primary label={action.busy ? t('invite.working') : t('invite.submit')} disabled={action.busy || code.trim().length !== 8}
          onPress={() => void action.run(async signal => {
            const friend = await friendsApi.accept(code.trim(), dayKey(), signal);
            setDone(true);
            return t('invite.ok', { name: friend.displayName });
          }, error => {
            if (error instanceof GatewayRequestError && error.code === 'invite_invalid') {
              return t('invite.err.invite_invalid');
            }
            if (error instanceof GatewayRequestError && error.code === 'display_name_required') {
              return t('invite.err.display_name_required');
            }
            return authErrorMessage(error);
          })} />}
      {!done && <DetailButton label={ts('rowDisplayName')} onPress={() => open('/ho-so/ten-hien-thi')} />}
      {action.notice && <DetailText>{action.notice}</DetailText>}
    </DetailCard>
  </DetailPage>;
}

export function isSocialRoute(route: string) {
  return route === '/ban-be/tim' || route === '/ban-be/tim/loi-moi' ||
    route === '/moi' || route.startsWith('/moi/') || route === '/tin-nhan' || route.startsWith('/tin-nhan/');
}

export function SocialRoutes(props: SocialProps) {
  const t = socialFullMessages.useT();
  const { route } = props;
  if (route === '/moi' || route.startsWith('/moi/')) return <InvitePage {...props} />;
  const find = route.startsWith('/ban-be/tim');
  const friend = /^\/tin-nhan\/ban-be\/([0-9a-f-]+)$/i.exec(route)?.[1];
  const cid = /^\/tin-nhan\/([0-9a-f-]+)$/i.exec(route)?.[1];
  return <Gate {...props} title={find ? t('find.title') : t('list.title')} friendsOnly={find}>
    {find ? <FindFriendPage {...props} /> : friend ? <OpenDirectPage {...props} friendshipId={friend} />
      : route === '/tin-nhan/moi' ? <CreateGroupPage {...props} />
      : cid ? <ConversationPage {...props} cid={cid} /> : <InboxPage {...props} />}
  </Gate>;
}
