import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import { AgeDeclareRequestSchema, HandleSchema } from '@vietlearning/contracts/api/account';
import type { SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import type { FriendRequest } from '@vietlearning/contracts/api/friends';
import type { z } from 'zod';
import { authErrorMessage, session } from '../auth/session';
import { socialFullMessages } from '../i18n/social';
import { settingsFullMessages } from '../i18n/learner';
import { useUiLanguage } from '../i18n';
import { DetailPage } from '../more/DetailParts';
import { MockHeroArt, PrimaryButton, QuietButton, SettingPaper, WebField } from '../more/WebControls';
import type { SubRouteProps } from '../more';
import { theme } from '../theme';
import { dayKey, friendsApi } from './friendsApi';
import { ConversationPage, InboxPage, CreateGroupPage, OpenDirectPage } from './SocialChat';

export const social = createSocialRest();

const cutitSleep = require('../assets/cutit/cutit-ngu.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitSad = require('../assets/cutit/cutit-buon.webp');
const maiArt = require('../assets/mai.webp');

function GateEmpty({
  image,
  title,
  body,
  action,
  extra,
}: {
  image: ImageSourcePropType;
  title: string;
  body?: string;
  action?: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <View style={styles.emptyWrap}>
      <Image
        source={image}
        style={styles.emptyMascot}
        resizeMode="contain"
        accessible={false}
        accessibilityIgnoresInvertColors
      />
      <Text style={styles.emptyTitle}>{title}</Text>
      {body ? <Text style={styles.emptyBody}>{body}</Text> : null}
      {action ? <View style={styles.emptyAction}>{action}</View> : null}
      {extra}
    </View>
  );
}

export function useSocialAction() {
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const running = useRef(false);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  const run = async (
    action: (signal: AbortSignal) => Promise<string | void>,
    errorText?: (err: unknown) => string,
  ) => {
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
      if (!operation.signal.aborted) {
        setNotice(errorText ? errorText(err) : authErrorMessage(err));
      }
    } finally {
      running.current = false;
      if (!operation.signal.aborted) setBusy(false);
    }
  };
  return { busy, notice, run };
}

export function useSocialChatAvailable(enabled: boolean) {
  const [available, setAvailable] = useState<boolean>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const me = await social.getSocialMe(controller.signal);
        if (!controller.signal.aborted) {
          setAvailable(previous => me.chatAvailable ?? previous ?? true);
        }
      } catch {
        // Giữ trạng thái đã biết khi chưa kết nối được.
      } finally {
        pending = false;
      }
    };
    void refresh();
    const app = AppState.addEventListener('change', state => {
      if (state === 'active') void refresh();
    });
    const off = session.onUserChange(() => {
      controller.abort();
      setAvailable(undefined);
      setRevision(value => value + 1);
    });
    return () => {
      controller.abort();
      app.remove();
      off();
    };
  }, [enabled, revision]);
  return available;
}

export type SocialProps = SubRouteProps & { route: string };
type Me = z.infer<typeof SocialMeSchema>;

function Gate({
  title,
  friendsOnly,
  children,
  onBack,
  open,
}: SubRouteProps & {
  title: string;
  friendsOnly: boolean;
  children: ReactNode;
}) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [me, setMe] = useState<Me>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [input, setInput] = useState('');
  const action = useSocialAction();
  const reload = () => {
    setFailed(false);
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const fetchMe = () => {
      void social
        .getSocialMe(controller.signal)
        .then(data => {
          if (active) {
            setMe(data);
            setInput(
              data.ineligible === 'age_unknown' && !friendsOnly
                ? ''
                : (data.suggestedHandle ?? ''),
            );
          }
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    };
    const off = session.onUserChange(() => {
      if (!active) return;
      setMe(undefined);
      setFailed(false);
      setRevision(value => value + 1);
    });
    fetchMe();
    return () => {
      active = false;
      off();
      controller.abort();
    };
  }, [revision, friendsOnly]);

  const reason = me?.ineligible;
  const blocked = !friendsOnly && me?.chatAvailable === false;
  if (
    !failed &&
    me &&
    !blocked &&
    (reason === null ||
      (friendsOnly && Boolean(me.handle) && (reason === 'minor' || reason === 'age_unknown')))
  ) {
    return <>{children}</>;
  }

  const eyebrow = ts('friendsEyebrow').toUpperCase();

  return (
    <DetailPage title={title} eyebrow={eyebrow} zone="friends" withArrowIcon onBack={onBack}>
      {failed ? (
        <GateEmpty
          image={cutitSad}
          title={t('failed')}
          action={<QuietButton fullWidth label={t('retry')} onPress={reload} />}
        />
      ) : !me ? (
        <GateEmpty image={cutitThink} title={t('loading')} />
      ) : blocked ? (
        <GateEmpty
          image={cutitSad}
          title={t('unavailable')}
          action={<PrimaryButton fullWidth label={t('backToLearn')} onPress={() => open('/')} />}
        />
      ) : reason === 'guest' ? (
        <GateEmpty
          image={cutitSleep}
          title={t('gate.guestTitle')}
          body={t('gate.guestBody')}
          action={
            <PrimaryButton
              fullWidth
              label={t('gate.guestCta')}
              onPress={() => open('/dang-nhap?tab=dang-ky')}
            />
          }
        />
      ) : reason === 'restricted' ? (
        <GateEmpty
          image={cutitSad}
          title={t('gate.restrictedTitle')}
          body={t('gate.restrictedBody')}
        />
      ) : reason === 'pending_deletion' ? (
        <GateEmpty
          image={cutitSad}
          title={t('gate.pendingTitle')}
          body={t('gate.pendingBody')}
        />
      ) : reason === 'minor' && !friendsOnly ? (
        <GateEmpty
          image={cutitThink}
          title={
            lang === 'en'
              ? 'This account does not meet the age requirement for messaging.'
              : 'Tài khoản chưa đủ tuổi để sử dụng tin nhắn.'
          }
        />
      ) : reason === 'age_unknown' && !friendsOnly ? (
        <SettingPaper>
          <Text style={styles.formTitle}>
            {lang === 'en' ? 'Confirm your age' : 'Xác nhận độ tuổi'}
          </Text>
          <Text style={styles.body}>
            {lang === 'en'
              ? 'Enter your birth year to check messaging eligibility.'
              : 'Nhập năm sinh để kiểm tra điều kiện nhắn tin.'}
          </Text>
          <WebField
            accessibilityLabel={lang === 'en' ? 'Birth year' : 'Năm sinh'}
            placeholder={lang === 'en' ? 'Birth year' : 'Năm sinh'}
            keyboardType="number-pad"
            value={input}
            onChangeText={setInput}
            maxLength={4}
            editable={!action.busy}
          />
          <PrimaryButton
            fullWidth
            label={lang === 'en' ? 'Continue' : 'Tiếp tục'}
            disabled={action.busy || !/^\d{4}$/.test(input)}
            onPress={() =>
              void action.run(async signal => {
                const parsed = AgeDeclareRequestSchema.safeParse({ birthYear: Number(input) });
                if (!parsed.success) {
                  return lang === 'en' ? 'Invalid birth year.' : 'Năm sinh chưa hợp lệ.';
                }
                await social.declareAge(parsed.data.birthYear, signal);
                setInput('');
                reload();
              })
            }
          />
          {action.notice ? <Text style={styles.notice}>{action.notice}</Text> : null}
        </SettingPaper>
      ) : (
        <SettingPaper>
          <Text style={styles.formTitle}>{t('handle.title')}</Text>
          <Text style={styles.body}>{t('handle.intro')}</Text>
          <Text style={styles.label}>{t('handle.label')}</Text>
          <WebField
            accessibilityLabel={t('handle.label')}
            value={input}
            onChangeText={setInput}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={24}
            editable={!action.busy}
          />
          <Text style={styles.note}>{t('handle.hint')}</Text>
          <PrimaryButton
            fullWidth
            label={t('handle.save')}
            disabled={action.busy || !HandleSchema.safeParse(input.trim()).success}
            onPress={() =>
              void action.run(
                async signal => {
                  await social.setHandle(input.trim(), signal);
                  reload();
                },
                error => {
                  if (error instanceof GatewayRequestError && error.code === 'display_name_required') {
                    return t('handle.err.display_name_required');
                  }
                  if (error instanceof GatewayRequestError && error.code === 'handle_taken') {
                    return t('handle.err.handle_taken');
                  }
                  if (error instanceof GatewayRequestError && error.code === 'handle_cooldown') {
                    return t('handle.err.handle_cooldown');
                  }
                  return authErrorMessage(error);
                },
              )
            }
          />
          <QuietButton
            fullWidth
            label={t('handle.openProfile')}
            onPress={() => open('/ho-so/ten-hien-thi')}
          />
          {friendsOnly ? (
            <QuietButton fullWidth label={t('find.enterCode')} onPress={() => open('/moi')} />
          ) : null}
          {action.notice ? <Text style={styles.notice}>{action.notice}</Text> : null}
        </SettingPaper>
      )}
    </DetailPage>
  );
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
  const eyebrow = ts('friendsEyebrow').toUpperCase();
  useEffect(() => {
    const controller = new AbortController();
    void social
      .listFriendRequests(controller.signal)
      .then(result => {
        if (!controller.signal.aborted) setRequests(result.requests);
      })
      .catch(err => {
        if (!controller.signal.aborted) setError(authErrorMessage(err));
      });
    return () => controller.abort();
  }, [revision]);
  const respond = (item: FriendRequest, accepted: boolean) =>
    void action.run(async signal => {
      await (accepted
        ? social.acceptFriendRequest(item.id, signal)
        : social.declineFriendRequest(item.id, signal));
      setRequests(list => list?.filter(entry => entry.id !== item.id));
      return accepted ? t('req.accepted', { name: item.from.displayName }) : t('req.declined');
    });

  return (
    <DetailPage
      title={showRequests ? t('req.title') : t('find.title')}
      eyebrow={eyebrow}
      zone="friends"
      withArrowIcon
      onBack={onBack}
    >
      {showRequests ? (
        <>
          {!requests && !error ? <Text style={styles.note}>{t('loading')}</Text> : null}
          {error ? (
            <GateEmpty
              image={cutitSad}
              title={error}
              action={
                <QuietButton
                  fullWidth
                  label={t('retry')}
                  onPress={() => {
                    setError('');
                    setRevision(n => n + 1);
                  }}
                />
              }
            />
          ) : null}
          {requests?.length === 0 ? <GateEmpty image={cutitSleep} title={t('req.empty')} /> : null}
          {requests?.map(item => (
            <SettingPaper key={item.id}>
              <Text style={styles.body}>
                {item.from.displayName} · {t('req.wants')}
              </Text>
              <View style={styles.rowActions}>
                <PrimaryButton
                  label={t('req.accept')}
                  disabled={action.busy}
                  onPress={() => respond(item, true)}
                />
                <QuietButton
                  label={t('req.decline')}
                  disabled={action.busy}
                  onPress={() => respond(item, false)}
                />
              </View>
            </SettingPaper>
          ))}
        </>
      ) : (
        <SettingPaper>
          <Text style={styles.label}>{t('find.label')}</Text>
          <WebField
            accessibilityLabel={t('find.label')}
            autoCapitalize="none"
            autoCorrect={false}
            value={handle}
            onChangeText={setHandle}
            editable={!action.busy}
            maxLength={24}
          />
          <Text style={styles.note}>{t('find.hint')}</Text>
          <PrimaryButton
            fullWidth
            label={action.busy ? t('find.sending') : t('find.submit')}
            disabled={action.busy || !handle.trim()}
            onPress={() =>
              void action.run(
                async signal => {
                  const parsed = HandleSchema.safeParse(handle.trim());
                  if (!parsed.success) return t('find.badHandle');
                  await social.sendFriendRequest(parsed.data, signal);
                  setHandle('');
                  return t('find.sent');
                },
                err => {
                  if (err instanceof GatewayRequestError) {
                    if (err.code === 'handle_not_found') return t('find.err.handle_not_found');
                    if (err.code === 'request_limit') return t('find.err.request_limit');
                    if (err.code === 'already_friends') return t('find.err.already_friends');
                    if (err.kind === 'offline' || err.kind === 'timeout') return t('offline');
                  }
                  return authErrorMessage(err);
                },
              )
            }
          />
          <QuietButton
            fullWidth
            label={
              requests?.length
                ? t('find.viewRequests', { n: requests.length })
                : t('find.viewRequestsNone')
            }
            onPress={() => open('/ban-be/tim/loi-moi')}
          />
          <QuietButton fullWidth label={t('find.enterCode')} onPress={() => open('/moi')} />
        </SettingPaper>
      )}
      {action.notice ? <Text style={styles.notice}>{action.notice}</Text> : null}
    </DetailPage>
  );
}

function InvitePage({ route, onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const [code, setCode] = useState(route.slice('/moi/'.length));
  const [done, setDone] = useState(false);
  const action = useSocialAction();
  const eyebrow = ts('friendsEyebrow').toUpperCase();
  return (
    <DetailPage title={t('invite.title')} eyebrow={eyebrow} zone="friends" withArrowIcon onBack={onBack}>
      <View style={styles.inviteHeroShadow}>
        <View style={styles.inviteHeroCard}>
          <View style={styles.inviteHero}>
            <View style={styles.inviteHeroCopy}>
              <Text style={styles.inviteHeroEyebrow}>{t('hero.invite').toUpperCase()}</Text>
              <Text style={styles.inviteHeroTitle}>{t('invite.title')}</Text>
            </View>
            <MockHeroArt image={maiArt} prop="letter-note-prop" />
          </View>
        </View>
      </View>
      <SettingPaper>
        <Text style={styles.label}>{t('invite.label')}</Text>
        <WebField
          value={code}
          onChangeText={setCode}
          accessibilityLabel={t('invite.label')}
          maxLength={8}
          editable={!action.busy && !done}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <Text style={styles.note}>{t('invite.hint')}</Text>
        {done ? (
          <QuietButton
            fullWidth
            label={t('invite.toFriends')}
            onPress={() => open('/ban-be')}
          />
        ) : (
          <PrimaryButton
            fullWidth
            label={action.busy ? t('invite.working') : t('invite.submit')}
            disabled={action.busy || code.trim().length !== 8}
            onPress={() =>
              void action.run(
                async signal => {
                  const friend = await friendsApi.accept(code.trim(), dayKey(), signal);
                  setDone(true);
                  return t('invite.ok', { name: friend.displayName });
                },
                error => {
                  if (error instanceof GatewayRequestError) {
                    if (error.code === 'invite_invalid') return t('invite.err.invite_invalid');
                    if (error.code === 'self_invite') return t('invite.err.self_invite');
                    if (error.code === 'already_friends') return t('invite.err.already_friends');
                    if (error.code === 'friend_limit') return t('invite.err.friend_limit');
                    if (error.code === 'display_name_required') return t('invite.err.display_name_required');
                    if (error.kind === 'offline' || error.kind === 'timeout') return t('offline');
                  }
                  return authErrorMessage(error);
                },
              )
            }
          />
        )}
        {action.notice ? <Text style={styles.notice}>{action.notice}</Text> : null}
      </SettingPaper>
    </DetailPage>
  );
}

export function isSocialRoute(route: string) {
  return (
    route === '/ban-be/tim' ||
    route === '/ban-be/tim/loi-moi' ||
    route === '/moi' ||
    route.startsWith('/moi/') ||
    route === '/tin-nhan' ||
    route.startsWith('/tin-nhan/')
  );
}

export function SocialRoutes(props: SocialProps) {
  const t = socialFullMessages.useT();
  const { route } = props;
  if (route === '/moi' || route.startsWith('/moi/')) return <InvitePage {...props} />;
  const find = route.startsWith('/ban-be/tim');
  const friend = /^\/tin-nhan\/ban-be\/([0-9a-f-]+)$/i.exec(route)?.[1];
  const cid = /^\/tin-nhan\/([0-9a-f-]+)$/i.exec(route)?.[1];
  return (
    <Gate {...props} title={find ? t('find.title') : t('list.title')} friendsOnly={find}>
      {find ? (
        <FindFriendPage {...props} />
      ) : friend ? (
        <OpenDirectPage {...props} friendshipId={friend} />
      ) : route === '/tin-nhan/moi' ? (
        <CreateGroupPage {...props} />
      ) : cid ? (
        <ConversationPage {...props} cid={cid} />
      ) : (
        <InboxPage {...props} />
      )}
    </Gate>
  );
}

const styles = StyleSheet.create({
  emptyWrap: {
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 28,
    paddingBottom: 18,
    gap: 12,
  },
  emptyMascot: {
    width: 112,
    height: 112,
  },
  emptyTitle: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 19,
    lineHeight: 25,
    color: theme.colors.heading,
    textAlign: 'center',
  },
  emptyBody: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22.5,
    color: theme.colors.inkSoft,
    textAlign: 'center',
    maxWidth: 330,
  },
  emptyAction: {
    width: '100%',
    maxWidth: 340,
    marginTop: 6,
  },
  formTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
  },
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.ink,
  },
  body: {
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
    color: theme.colors.inkSoft,
  },
  note: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    lineHeight: 19,
    color: theme.colors.inkMuted,
  },
  notice: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface2,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  rowActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  inviteHeroShadow: {
    backgroundColor: theme.colors.bookLayer,
    borderRadius: theme.radius.lg,
    paddingBottom: 3,
  },
  inviteHeroCard: {
    backgroundColor: theme.colors.zoneFriends,
    borderWidth: 1,
    borderColor: theme.colors.panelEdge,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  inviteHero: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    minHeight: 137,
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderStyle: 'dashed',
    borderBottomColor: theme.colors.bookRim,
  },
  inviteHeroCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  inviteHeroEyebrow: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 10,
    lineHeight: 14,
    letterSpacing: 0.9,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  inviteHeroTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 28,
    lineHeight: 30,
    letterSpacing: -0.7,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
});
