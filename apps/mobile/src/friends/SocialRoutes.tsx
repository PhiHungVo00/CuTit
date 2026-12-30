import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Image, StyleSheet, Text, View, type ImageSourcePropType } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import { HandleSchema } from '@vietlearning/contracts/api/account';
import { DisplayNameSchema } from '@vietlearning/contracts/api/friends';
import type { SocialMeSchema } from '@vietlearning/contracts/api/chat-social';
import type { z } from 'zod';
import { copySensitive } from '../auth/sensitiveClipboard';
import { authErrorMessage, session } from '../auth/session';
import { socialFullMessages } from '../i18n/social';
import { settingsFullMessages } from '../i18n/learner';
import { DetailPage } from '../more/DetailParts';
import { MockHeroArt, PrimaryButton, QuietButton, SettingPaper, WebField } from '../more/WebControls';
import type { SubRouteProps } from '../more';
import { theme } from '../theme';
import { dayKey, friendsApi } from './friendsApi';
import { FriendDiscovery, SuggestMeSwitch } from './FriendDiscovery';
import { shareInvite } from './InviteCard';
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

function HandleSetup({
  title,
  eyebrow,
  suggested,
  needsHandle,
  needsDisplayName,
  onDone,
  onBack,
}: {
  title: string;
  eyebrow: string;
  suggested: string | null;
  needsHandle: boolean;
  needsDisplayName: boolean;
  onDone: () => void;
  onBack: () => void;
}) {
  const t = socialFullMessages.useT();
  const [askName, setAskName] = useState(needsDisplayName);
  const [name, setName] = useState('');
  const [value, setValue] = useState(suggested ?? '');
  const [busy, setBusy] = useState(false);
  const [nameErr, setNameErr] = useState<'badName' | 'nameRequired' | 'other' | null>(null);
  const [handleErr, setHandleErr] = useState<'bad' | 'handle_taken' | 'handle_cooldown' | 'other' | null>(null);

  const save = async () => {
    if (busy) return;
    const displayName = askName ? DisplayNameSchema.safeParse(name) : null;
    const handle = needsHandle ? HandleSchema.safeParse(value.trim().replace(/^@/, '')) : null;
    setNameErr(displayName?.success === false ? 'badName' : null);
    setHandleErr(handle?.success === false ? 'bad' : null);
    if (displayName?.success === false || handle?.success === false) return;

    setBusy(true);
    let savingName = displayName !== null;
    try {
      if (displayName) {
        await social.setDisplayName(displayName.data);
        setAskName(false);
        savingName = false;
      }
      if (handle) await social.setHandle(handle.data);
      onDone();
    } catch (error) {
      const code = errorCode(error);
      if (savingName) setNameErr('other');
      else if (code === 'display_name_required') {
        setAskName(true);
        setNameErr('nameRequired');
      } else {
        setHandleErr(code === 'handle_taken' || code === 'handle_cooldown' ? code : 'other');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <DetailPage title={t('handle.title') || title} eyebrow={eyebrow} zone="friends" withArrowIcon onBack={onBack}>
      <SettingPaper>
        {askName ? (
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('handle.displayName')}</Text>
            <WebField
              testID="friend-display-name"
              accessibilityLabel={t('handle.displayName')}
              value={name}
              editable={!busy}
              maxLength={24}
              onChangeText={next => {
                setName(next);
                setNameErr(null);
              }}
            />
            {nameErr ? (
              <Text testID="friend-display-name-error" accessibilityRole="alert" style={styles.errorNotice}>
                {t(`handle.err.${nameErr}`)}
              </Text>
            ) : null}
          </View>
        ) : null}
        {needsHandle ? (
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>{t('handle.label')}</Text>
            <Text style={styles.note}>{t('handle.intro')}</Text>
            <WebField
              testID="friend-handle-input"
              accessibilityLabel={t('handle.label')}
              value={value}
              editable={!busy}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={24}
              onChangeText={next => {
                setValue(next);
                setHandleErr(null);
              }}
            />
            <Text style={styles.note}>{t('handle.hint')}</Text>
            {handleErr ? (
              <Text testID="friend-handle-error" accessibilityRole="alert" style={styles.errorNotice}>
                {t(`handle.err.${handleErr}`)}
              </Text>
            ) : null}
          </View>
        ) : null}
        <PrimaryButton
          testID="friend-handle-save"
          fullWidth
          label={t('handle.save')}
          disabled={busy}
          onPress={() => void save()}
        />
      </SettingPaper>
    </DetailPage>
  );
}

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
  const [state, setState] = useState<{ me: Me; reason: Me['ineligible']; needsDisplayName: boolean }>();
  const [failed, setFailed] = useState<'none' | 'offline' | 'error'>('none');
  const [revision, setRevision] = useState(0);
  const reload = () => {
    setFailed('none');
    setRevision(value => value + 1);
  };

  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    const fetchMe = async () => {
      try {
        const data = await social.getSocialMe(controller.signal);
        // Như web: đã bỏ giới hạn tuổi, máy chủ cũ còn trả lý do tuổi thì chỉ cần đã có tên bạn bè.
        const reason = data.ineligible === 'minor' || data.ineligible === 'age_unknown'
          ? (data.handle ? null : 'no_handle')
          : data.ineligible;
        const checkName = friendsOnly
          ? !reason || reason === 'no_handle'
          : data.chatAvailable !== false && reason === 'no_handle';
        const profile = checkName ? await social.listFriends(undefined, controller.signal) : null;
        const needsDisplayName = profile !== null && !profile.displayName;
        if (active) setState({ me: data, reason, needsDisplayName });
      } catch (err) {
        if (!active) return;
        const isOff = err instanceof GatewayRequestError && (err.kind === 'offline' || err.kind === 'timeout');
        setFailed(isOff ? 'offline' : 'error');
      }
    };
    const off = session.onUserChange(() => {
      if (!active) return;
      setState(undefined);
      setFailed('none');
      setRevision(value => value + 1);
    });
    void fetchMe();
    return () => {
      active = false;
      off();
      controller.abort();
    };
  }, [revision, friendsOnly]);

  const me = state?.me;
  const reason = state?.reason;
  const needsDisplayName = state?.needsDisplayName ?? false;
  const blocked = !friendsOnly && me?.chatAvailable === false;
  if (failed === 'none' && state && !blocked && reason === null && !needsDisplayName) {
    return <>{children}</>;
  }

  const eyebrow = ts('friendsEyebrow').toUpperCase();

  if (failed === 'none' && state && !blocked && (reason === 'no_handle' || needsDisplayName)) {
    return (
      <HandleSetup
        title={title}
        eyebrow={eyebrow}
        suggested={state.me.suggestedHandle ?? null}
        needsHandle={reason === 'no_handle'}
        needsDisplayName={needsDisplayName}
        onDone={reload}
        onBack={onBack}
      />
    );
  }

  return (
    <DetailPage title={title} eyebrow={eyebrow} zone="friends" withArrowIcon onBack={onBack}>
      {failed !== 'none' ? (
        <GateEmpty
          image={cutitSad}
          title={t(failed === 'offline' ? 'offline' : 'failed')}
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
      ) : (
        <GateEmpty
          image={cutitSad}
          title={t('gate.pendingTitle')}
          body={t('gate.pendingBody')}
        />
      )}
    </DetailPage>
  );
}

/** 'https://…/moi/ABCD2345' | 'abcd-2345' => mã mời; còn lại là tên bạn bè (tên không bao giờ có gạch ngang hay '/') */
function readInviteCode(typed: string): string | null {
  const text = typed.trim();
  const code = /\/moi\/([a-z0-9-]+)/i.exec(text)?.[1] ?? (/^[a-z0-9]{4}[-\s][a-z0-9]{4}$/i.test(text) ? text : null);
  return code && code.replace(/[\s-]/g, '').toUpperCase();
}

const errorCode = (error: unknown) => (error instanceof GatewayRequestError ? error.code : undefined);

function FindFriendPage({ onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const [typed, setTyped] = useState('');
  const [me, setMe] = useState<Me>();
  const [copied, setCopied] = useState(false);
  const [revision, setRevision] = useState(0);
  const action = useSocialAction();
  const link = useSocialAction();
  const eyebrow = ts('friendsEyebrow').toUpperCase();
  useEffect(() => {
    // Chỉ để hiện tên bạn bè của mình và công tắc riêng tư; lỗi thì hai mục đó ẩn, màn vẫn dùng được
    const controller = new AbortController();
    social.getSocialMe(controller.signal).then(
      data => { if (!controller.signal.aborted) setMe(data); },
      () => {},
    );
    return () => controller.abort();
  }, []);

  const joinByCode = async (code: string, signal: AbortSignal) => {
    const friend = await friendsApi.accept(code, dayKey(), signal);
    setRevision(n => n + 1);
    return t('invite.ok', { name: friend.displayName });
  };
  const add = async (signal: AbortSignal): Promise<string> => {
    const code = readInviteCode(typed);
    if (code) {
      const msg = await joinByCode(code, signal);
      setTyped('');
      return msg;
    }
    const parsed = HandleSchema.safeParse(typed.trim().replace(/^@/, ''));
    if (!parsed.success) return t('find.badHandle');
    try {
      const { status } = await social.sendFriendRequest(parsed.data, signal);
      if (status === 'accepted') setRevision(n => n + 1);
      setTyped('');
      return t(status === 'accepted' ? 'find.matched' : 'find.sent');
    } catch (error) {
      // Mã mời gõ liền không gạch trông y như một tên: không có ai tên vậy thì thử như mã
      if (errorCode(error) !== 'handle_not_found' || !/^[a-z0-9]{8}$/.test(parsed.data)) throw error;
      const msg = await joinByCode(parsed.data.toUpperCase(), signal).catch(second => Promise.reject(errorCode(second) === 'invite_invalid' ? error : second));
      setTyped('');
      return msg;
    }
  };
  const problem = (error: unknown): string => {
    switch (errorCode(error)) {
      case 'handle_not_found': return t('find.err.handle_not_found');
      case 'request_limit': return t('find.err.request_limit');
      case 'already_friends': return t('find.err.already_friends');
      case 'invite_invalid': return t('invite.err.invite_invalid');
      case 'self_invite': return t('invite.err.self_invite');
      case 'display_name_required': return t('invite.err.display_name_required');
    }
    if (error instanceof GatewayRequestError && (error.kind === 'offline' || error.kind === 'timeout')) return t('offline');
    return authErrorMessage(error);
  };

  return (
    <DetailPage
      title={t('find.title')}
      eyebrow={eyebrow}
      zone="friends"
      withArrowIcon
      headerRight={<Image source={maiArt} style={styles.findHeaderArt} resizeMode="contain" accessible={false} />}
      onBack={onBack}
    >
      <FriendDiscovery
        revision={revision}
        onMessage={me && me.chatAvailable !== false ? id => open(`/tin-nhan/ban-be/${id}`) : undefined}
      />
      <SettingPaper>
        <Text accessibilityRole="header" style={styles.findTitle}>{t('find.missing')}</Text>
        <Text style={styles.label}>{t('find.label')}</Text>
        <WebField
          testID="find-friend-input"
          accessibilityLabel={t('find.label')}
          autoCapitalize="none"
          autoCorrect={false}
          value={typed}
          onChangeText={setTyped}
          editable={!action.busy}
          maxLength={80}
        />
        <Text style={styles.note}>{t('find.hint')}</Text>
        <PrimaryButton
          fullWidth
          label={action.busy ? t('find.sending') : t('find.submit')}
          disabled={action.busy || !typed.trim()}
          onPress={() => void action.run(add, problem)}
        />
        {action.notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{action.notice}</Text> : null}
        <QuietButton
          fullWidth
          disabled={link.busy}
          label={link.busy ? t('find.sending') : t('find.link')}
          onPress={() =>
            void link.run(async signal => {
              const { code } = (await friendsApi.list(dayKey(), signal)).invite ?? await friendsApi.invite(signal);
              const result = await shareInvite(code, t('find.linkText'));
              if (result !== 'shared') return t('find.linkManual', { code });
            }, problem)
          }
        />
        <Text style={styles.note}>{t('find.linkHint')}</Text>
        {link.notice ? <Text accessibilityLiveRegion="polite" style={styles.notice}>{link.notice}</Text> : null}
        {me?.handle ? (
          <View style={styles.mineRow}>
            <Text selectable style={[styles.note, styles.mineText]}>{t('find.mine', { handle: me.handle })}</Text>
            <QuietButton
              testID="find-copy-handle"
              label={t(copied ? 'find.copied' : 'find.copy')}
              onPress={() => {
                copySensitive(me.handle!);
                setCopied(true);
              }}
            />
          </View>
        ) : null}
      </SettingPaper>
      {me ? <SuggestMeSwitch initial={me.settings.suggestible} /> : null}
    </DetailPage>
  );
}

const cutitKhen = require('../assets/cutit/cutit-khen.webp');
const INVITE_CODE_RE = /^[A-Z0-9]{8}$/;
const cleanInviteCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();

function InvitePage({ route, onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const [code, setCode] = useState(cleanInviteCode(route.slice('/moi/'.length)));
  /** null = chưa cần; Gateway báo thiếu tên hiển thị thì hỏi ngay tại đây, không bắt rời màn rồi nhập lại mã */
  const [name, setName] = useState<string | null>(null);
  const [friendName, setFriendName] = useState<string | null>(null);
  const action = useSocialAction();
  const eyebrow = ts('friendsEyebrow').toUpperCase();
  const cleaned = cleanInviteCode(code);

  if (friendName) {
    return (
      <DetailPage title={t('invite.title')} eyebrow={eyebrow} zone="friends" withArrowIcon onBack={onBack}>
        <GateEmpty
          image={cutitKhen}
          title={t('invite.ok', { name: friendName })}
          action={
            <PrimaryButton
              fullWidth
              label={t('invite.toFriends')}
              onPress={() => open('/ban-be')}
            />
          }
        />
      </DetailPage>
    );
  }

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
          testID="invite-code-input"
          value={code}
          onChangeText={setCode}
          accessibilityLabel={t('invite.label')}
          maxLength={12}
          editable={!action.busy}
          autoCapitalize="characters"
          autoCorrect={false}
        />
        <Text style={styles.note}>{t('invite.hint')}</Text>
        {name !== null ? (
          <>
            <Text style={styles.label}>{t('invite.name')}</Text>
            <WebField
              testID="invite-name"
              value={name}
              onChangeText={setName}
              accessibilityLabel={t('invite.name')}
              maxLength={24}
              editable={!action.busy}
            />
            <Text style={styles.note}>{t('invite.nameHint')}</Text>
          </>
        ) : null}
        <PrimaryButton
          fullWidth
          label={action.busy ? t('invite.working') : t('invite.submit')}
          disabled={action.busy || !cleaned || (name !== null && !name.trim())}
          onPress={() =>
            void action.run(
              async signal => {
                if (!INVITE_CODE_RE.test(cleaned)) return t('invite.err.invite_invalid');
                if (name !== null) await social.setDisplayName(name.trim(), signal);
                const friend = await friendsApi.accept(cleaned, dayKey(), signal);
                setFriendName(friend.displayName);
                return t('invite.ok', { name: friend.displayName });
              },
              error => {
                if (error instanceof GatewayRequestError) {
                  if (error.code === 'invite_invalid') return t('invite.err.invite_invalid');
                  if (error.code === 'self_invite') return t('invite.err.self_invite');
                  if (error.code === 'already_friends') return t('invite.err.already_friends');
                  if (error.code === 'friend_limit') return t('invite.err.friend_limit');
                  if (error.code === 'display_name_required') {
                    setName(value => value ?? '');
                    return t('invite.err.display_name_required');
                  }
                  if (error.kind === 'offline' || error.kind === 'timeout') return t('offline');
                  if (name !== null && error.status === 400) return t('invite.nameBad');
                }
                return authErrorMessage(error);
              },
            )
          }
        />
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
  fieldGroup: {
    gap: 8,
  },
  errorNotice: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 14,
    lineHeight: 20,
    color: theme.colors.dangerInk,
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  findHeaderArt: {
    width: 56,
    height: 56,
  },
  mineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  mineText: {
    flex: 1,
    minWidth: 0,
  },
  findTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 20,
    lineHeight: 24,
    color: theme.colors.ink,
  },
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
