import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { AppState, Image, Pressable, StyleSheet, Text, TextInput, View, type ImageSourcePropType } from 'react-native';
import { GatewayRequestError } from '@vietlearning/api-client';
import { createSocialRest } from '@vietlearning/api-client/social';
import { HandleSchema } from '@vietlearning/contracts/api/account';
import {
  FRIEND_SEARCH_MAX_QUERY,
  FRIEND_SEARCH_MIN,
  SEARCH_DISABLED,
  type FriendSearchResult,
} from '@vietlearning/contracts/api/friend-search';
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
import { useRevealFocusedInput } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import { ChatActionIcon } from './ConversationParts';
import { dayKey, friendsApi } from './friendsApi';
import { FriendDiscovery, SuggestMeSwitch } from './FriendDiscovery';
import { FindableByNameSwitch, SearchResults } from './FriendSearch';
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

const SEARCH_DELAY_MS = 300;
const INVITE_CODE_RE = /^[A-Z0-9]{8}$/;
const cleanInviteCode = (s: string) => s.replace(/[\s-]/g, '').toUpperCase();
/** Chắc chắn là mã mời: link '/moi/…' hoặc 'abcd-2345' */
function readCode(typed: string): string | null {
  const s = typed.trim();
  const code = /\/moi\/([a-z0-9-]+)/i.exec(s)?.[1] ?? (/^[a-z0-9]{4}-[a-z0-9]{4}$/i.test(s) ? s : null);
  return code && cleanInviteCode(code);
}
/** 'abcd 2345' có thể là mã mà cũng có thể là tên ("Minh Tuan"): vẫn tìm tên, không thấy ai mới mời dùng làm mã */
const spacedCode = (typed: string) => (/^[a-z0-9]{4}\s[a-z0-9]{4}$/i.test(typed.trim()) ? cleanInviteCode(typed.trim()) : null);
const normalizeHandle = (s: string) => s.trim().replace(/^@/, '').toLowerCase();

const errorCode = (error: unknown) => (error instanceof GatewayRequestError ? error.code : undefined);
const isOfflineError = (error: unknown) =>
  error instanceof GatewayRequestError && (error.kind === 'offline' || error.kind === 'timeout');

function FindFriendPage({ onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const revealFocusedInput = useRevealFocusedInput();
  const [typed, setTyped] = useState('');
  const [searchOff, setSearchOff] = useState(false);
  const [found, setFound] = useState<{ q: string; results: FriendSearchResult[] | null } | null>(null);
  const seqRef = useRef(0);
  const [me, setMe] = useState<Me>();
  const [copied, setCopied] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [codeHintOpen, setCodeHintOpen] = useState(false);
  const [findableAvailable, setFindableAvailable] = useState<boolean | null>(null);
  const hidePrivacy = me?.settings.suggestible === undefined && findableAvailable !== true;
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState<'find' | 'link' | null>(null);
  const [msg, setMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const [linkMsg, setLinkMsg] = useState<{ tone: 'info' | 'error'; text: string } | null>(null);
  const findInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const runningRef = useRef(false);
  const actionRef = useRef<AbortController | null>(null);
  const eyebrow = ts('friendsEyebrow').toUpperCase();

  useEffect(() => () => actionRef.current?.abort(), []);

  useEffect(() => {
    // Chỉ để hiện tên bạn bè của mình và công tắc riêng tư; lỗi thì hai mục đó ẩn, màn vẫn dùng được
    const controller = new AbortController();
    social.getSocialMe(controller.signal).then(
      data => { if (!controller.signal.aborted) setMe(data); },
      () => {},
    );
    return () => controller.abort();
  }, []);

  const code = readCode(typed);
  const trimmed = typed.trim();
  const canSearch = !searchOff && !code && trimmed.length >= FRIEND_SEARCH_MIN && trimmed.length <= FRIEND_SEARCH_MAX_QUERY;
  const current = canSearch && found !== null && found.q === trimmed ? found : null;
  const results = current?.results ?? null;
  // Nút gửi: mã/link; gõ '@tên'; hoặc tìm không ra ai (hay tìm lỗi) mà chữ gõ có thể là @tên hay mã
  const handleParsed = HandleSchema.safeParse(normalizeHandle(typed));
  const sendable = spacedCode(typed) !== null || handleParsed.success;
  const showSubmit = code !== null || searchOff || (sendable && (trimmed.startsWith('@') || (current !== null && !results?.length)));

  useEffect(() => {
    const mySeq = ++seqRef.current;
    if (!canSearch) {
      setFound(null);
      return;
    }
    const stop = new AbortController();
    const timer = setTimeout(() => {
      social.searchPeople(trimmed, stop.signal).then(
        r => {
          if (!stop.signal.aborted && mySeq === seqRef.current) setFound({ q: trimmed, results: r.results });
        },
        e => {
          if (stop.signal.aborted || mySeq !== seqRef.current) return;
          if (e instanceof Error && e.name === 'AbortError') return;
          // Chỉ tắt hẳn khi chủ app tắt hoặc Gateway cũ chưa có; mất mạng hay quá lượt thì lần gõ sau thử lại
          const c = errorCode(e);
          const status = (e as { status?: number } | null)?.status;
          if (c === SEARCH_DISABLED || c === 'chat_disabled' || status === 404) setSearchOff(true);
          setFound({ q: trimmed, results: null });
        },
      );
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [trimmed, canSearch]);

  const joinByCode = async (inviteCode: string, signal: AbortSignal) => {
    const friend = await friendsApi.accept(inviteCode, dayKey(), signal);
    setRevision(n => n + 1);
    return t('invite.ok', { name: friend.displayName });
  };
  const add = async (signal: AbortSignal): Promise<string> => {
    const inviteCode = readCode(typed) ?? spacedCode(typed);
    if (inviteCode) return joinByCode(inviteCode, signal);
    const handle = normalizeHandle(typed);
    try {
      const { status } = await social.sendFriendRequest(handle, signal);
      if (status === 'accepted') setRevision(n => n + 1);
      return t(status === 'accepted' ? 'find.matched' : 'find.sent');
    } catch (error) {
      // Mã mời gõ liền không gạch trông y như một tên: không có ai tên vậy thì thử như mã
      if (errorCode(error) !== 'handle_not_found' || !/^[a-z0-9]{8}$/.test(handle)) throw error;
      return joinByCode(handle.toUpperCase(), signal).catch(second =>
        Promise.reject(errorCode(second) === 'invite_invalid' ? error : second),
      );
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
    return isOfflineError(error) ? t('offline') : t('find.err.other');
  };
  const submit = async () => {
    if (runningRef.current) return;
    if (!readCode(typed) && !spacedCode(typed) && !handleParsed.success) {
      setMsg({ tone: 'error', text: t('find.badHandle') });
      return;
    }
    const operation = new AbortController();
    actionRef.current = operation;
    runningRef.current = true;
    setBusy('find');
    setMsg(null);
    try {
      const text = await add(operation.signal);
      if (!operation.signal.aborted) {
        setMsg({ tone: 'info', text });
        setTyped('');
      }
    } catch (error) {
      if (!operation.signal.aborted) setMsg({ tone: 'error', text: problem(error) });
    } finally {
      runningRef.current = false;
      if (!operation.signal.aborted) setBusy(null);
    }
  };
  const sendLink = async () => {
    if (runningRef.current) return;
    const operation = new AbortController();
    actionRef.current = operation;
    runningRef.current = true;
    setBusy('link');
    setLinkMsg(null);
    try {
      const { code: inviteCode } = (await friendsApi.list(dayKey(), operation.signal)).invite ?? await friendsApi.invite(operation.signal);
      const result = await shareInvite(inviteCode, t('find.linkText'));
      if (!operation.signal.aborted && result !== 'shared') {
        setLinkMsg({ tone: 'info', text: t('find.linkManual', { code: inviteCode }) });
      }
    } catch (error) {
      if (!operation.signal.aborted) {
        setLinkMsg({ tone: 'error', text: isOfflineError(error) ? t('offline') : t('find.err.other') });
      }
    } finally {
      runningRef.current = false;
      if (!operation.signal.aborted) setBusy(null);
    }
  };
  const chatAvailable = me ? me.chatAvailable !== false : true;

  return (
    <DetailPage
      title={t('find.title')}
      eyebrow={eyebrow}
      zone="friends"
      withArrowIcon
      onBack={onBack}
    >
      {/* 1. Ô tìm và kết quả lên đầu */}
      <View style={styles.searchSection}>
        <View style={styles.searchBox}>
          <ChatActionIcon name="search" size={18} color={theme.colors.accent} />
          <TextInput
            ref={findInputRef}
            testID="find-friend-input"
            accessibilityLabel={t('find.label')}
            placeholder={t('find.placeholder')}
            placeholderTextColor={theme.colors.inkMuted}
            autoCapitalize="none"
            autoCorrect={false}
            value={typed}
            onFocus={revealFocusedInput}
            onChangeText={next => {
              setTyped(next);
              if (msg) setMsg(null);
            }}
            onSubmitEditing={() => {
              if (showSubmit && busy === null && typed.trim()) void submit();
            }}
            editable={busy === null}
            maxLength={80}
            style={styles.searchInput}
          />
          {typed ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('list.clearSearch')}
              onPress={() => {
                setTyped('');
                setMsg(null);
                findInputRef.current?.focus();
              }}
              style={styles.clearBtn}
            >
              <ChatActionIcon name="close" size={16} color={theme.colors.inkMuted} />
            </Pressable>
          ) : null}
        </View>
        {searchOff ? <Text testID="find-friend-hint" style={styles.note}>{t('find.hint')}</Text> : null}
        {codeHintOpen && !typed ? <Text style={styles.note}>{t('find.enterCodeHint')}</Text> : null}
        {msg ? (
          <Text
            accessibilityRole={msg.tone === 'error' ? 'alert' : undefined}
            accessibilityLiveRegion="polite"
            style={msg.tone === 'error' ? styles.errorNotice : styles.notice}
          >
            {msg.text}
          </Text>
        ) : null}
        {showSubmit ? (
          <PrimaryButton
            testID="find-friend-submit"
            fullWidth
            label={busy === 'find' ? t('find.sending') : t('find.submit')}
            disabled={busy !== null || !typed.trim()}
            onPress={() => void submit()}
          />
        ) : null}
        {results !== null ? (
          <View style={styles.resultsCard}>
            <SearchResults
              query={trimmed}
              results={results}
              chat={chatAvailable}
              onFriendsChanged={() => setRevision(n => n + 1)}
              onMessage={id => open(`/tin-nhan/ban-be/${id}`)}
            />
          </View>
        ) : null}
      </View>

      {/* 2. Thẻ Gửi link mời */}
      <View style={styles.inviteCard}>
        <View style={styles.inviteCopy}>
          <Text style={styles.inviteCardTitle}>{t('find.inviteCardTitle')}</Text>
          <Text style={styles.note}>{t('find.linkHint')}</Text>
          <View style={styles.inviteBtnWrap}>
            <PrimaryButton
              testID="find-send-link"
              disabled={busy !== null}
              label={busy === 'link' ? t('find.sending') : t('find.link')}
              onPress={() => void sendLink()}
            />
          </View>
        </View>
        <Image source={maiArt} style={styles.inviteArt} resizeMode="contain" accessible={false} />
      </View>
      {linkMsg ? (
        <Text
          accessibilityRole={linkMsg.tone === 'error' ? 'alert' : undefined}
          accessibilityLiveRegion="polite"
          style={linkMsg.tone === 'error' ? styles.errorNotice : styles.notice}
        >
          {linkMsg.text}
        </Text>
      ) : null}

      {/* 3. Nhập mã/dán link & 4. Tên của bạn + Chép */}
      <View style={styles.linksSection}>
        <Pressable
          testID="find-enter-code-row"
          accessibilityRole="button"
          accessibilityLabel={t('find.enterCodeRow')}
          onPress={() => {
            setCodeHintOpen(true);
            findInputRef.current?.focus();
          }}
          style={({ pressed }) => [styles.linkRow, pressed && styles.textActionPressed]}
        >
          <View style={styles.linkTile} accessible={false}>
            <ChatActionIcon name="link" size={18} color={theme.colors.accent} />
          </View>
          <Text style={styles.linkRowLabel}>{t('find.enterCodeRow')}</Text>
          <ChatActionIcon name="chevronRight" size={18} color={theme.colors.inkMuted} />
        </Pressable>
        {me?.handle ? (
          <View style={[styles.linkRow, styles.linkRowBorder]}>
            <View style={styles.linkTile} accessible={false}>
              <ChatActionIcon name="profile" size={18} color={theme.colors.accent} />
            </View>
            <Text selectable style={[styles.note, styles.mineText]}>{t('find.mine', { handle: me.handle })}</Text>
            <Pressable
              testID="find-copy-handle"
              accessibilityRole="button"
              accessibilityLabel={t(copied ? 'find.copied' : 'find.copy')}
              onPress={() => {
                copySensitive(me.handle!);
                setCopied(true);
              }}
              style={({ pressed }) => [styles.textAction, pressed && styles.textActionPressed]}
            >
              <Text style={styles.textActionLabel}>{t(copied ? 'find.copied' : 'find.copy')}</Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* 5. Ai tìm được mình? */}
      <SettingPaper style={[styles.privacyCard, hidePrivacy && styles.hidden]}>
        <Pressable
          testID="find-privacy-toggle"
          accessibilityRole="button"
          accessibilityLabel={t('find.privacyToggle')}
          accessibilityState={{ expanded: privacyOpen }}
          onPress={() => setPrivacyOpen(v => !v)}
          style={({ pressed }) => [styles.privacyToggle, pressed && styles.textActionPressed]}
        >
          <View style={styles.privacyToggleLeft}>
            <View style={styles.linkTile} accessible={false}>
              <CuIcon id="lock" size={18} />
            </View>
            <Text style={styles.privacyToggleText}>{t('find.privacyToggle')}</Text>
          </View>
          <View style={[styles.privacyChevron, privacyOpen && styles.privacyChevronOpen]} accessible={false}>
            <CuIcon id="chevron-down" size={18} color={theme.colors.inkMuted} />
          </View>
        </Pressable>
        <View style={[styles.privacyBody, !privacyOpen && styles.hidden]}>
          {me ? (
            <SuggestMeSwitch
              bare
              last={findableAvailable !== true}
              initial={me.settings.suggestible}
            />
          ) : null}
          <FindableByNameSwitch bare last onAvailable={setFindableAvailable} />
        </View>
      </SettingPaper>

      {/* Lời mời & Gợi ý giữ lại bên dưới */}
      <FriendDiscovery
        revision={revision}
        onMessage={me && me.chatAvailable !== false ? id => open(`/tin-nhan/ban-be/${id}`) : undefined}
      />
    </DetailPage>
  );
}

const cutitKhen = require('../assets/cutit/cutit-khen.webp');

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
  searchSection: {
    gap: 10,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    minHeight: 48,
    paddingHorizontal: 13,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingHorizontal: 0,
    paddingVertical: 6,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    color: theme.colors.ink,
  },
  clearBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultsCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  inviteCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.zoneFriends,
    paddingHorizontal: 14,
    paddingVertical: 15,
    marginTop: 4,
  },
  inviteCopy: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  inviteCardTitle: {
    fontFamily: theme.fonts.display,
    fontSize: 22,
    lineHeight: 26,
    color: theme.colors.heading,
    includeFontPadding: false,
  },
  inviteBtnWrap: {
    marginTop: 8,
  },
  inviteArt: {
    width: 76,
    height: 84,
    flexShrink: 0,
  },
  linksSection: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    marginTop: 4,
    paddingTop: 6,
  },
  linkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingVertical: 6,
  },
  linkRowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  linkTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  linkRowLabel: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14.5,
    lineHeight: 20,
    color: theme.colors.ink,
  },
  mineText: {
    flex: 1,
    minWidth: 0,
  },
  textAction: {
    minHeight: 44,
    paddingHorizontal: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
  },
  textActionPressed: {
    backgroundColor: theme.colors.surface2,
  },
  textActionLabel: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13.5,
    lineHeight: 18,
    color: theme.colors.accentText,
    includeFontPadding: false,
  },
  privacyCard: {
    paddingVertical: 8,
    gap: 0,
  },
  privacyToggle: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 4,
    borderRadius: theme.radius.sm,
  },
  privacyToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    minWidth: 0,
  },
  privacyToggleText: {
    fontFamily: theme.fonts.display,
    fontSize: 16,
    lineHeight: 20,
    color: theme.colors.ink,
    includeFontPadding: false,
    flexShrink: 1,
  },
  privacyChevron: {
    flexShrink: 0,
  },
  privacyChevronOpen: {
    transform: [{ rotate: '180deg' }],
  },
  privacyBody: {
    paddingTop: 4,
  },
  hidden: {
    display: 'none',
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
  label: {
    fontFamily: theme.fonts.bodyExtraBold,
    fontSize: 13.5,
    lineHeight: 19,
    color: theme.colors.ink,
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
