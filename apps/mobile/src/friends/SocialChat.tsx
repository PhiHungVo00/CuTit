import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AppState,
  Image,
  Keyboard,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { GatewayRequestError, request, send } from '@vietlearning/api-client';
import { createRealtime, createSocialRest } from '@vietlearning/api-client/social';
import { CHAT_LIMITS, SocialMeSchema, MessagePageSchema, ConversationSchema, type Conversation, type Message } from '@vietlearning/contracts/api/chat-social';
import type { FriendQuest } from '@vietlearning/contracts/api/friends';
import { authErrorMessage, session } from '../auth/session';
import { realtimeTokens } from '../auth/realtimeTokens';
import { appRealtimeDefaults } from '../update/realtime';
import { socialMessages } from '../i18n/messages';
import { socialFullMessages, socialGroupMessages } from '../i18n/social';
import { settingsFullMessages } from '../i18n/learner';
import { liveCallMessages } from '../i18n/messages';
import { useUiLanguage } from '../i18n';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import { QuietButton } from '../more/WebControls';
import { SocialPushCard } from '../push/PushPromptCard';
import { theme } from '../theme';
import { appAlert } from '../ui/appAlert';
import { AppKeyboardAvoidingView } from '../ui/AppKeyboardAvoidingView';
import { CuIcon } from '../ui/CuIcon';
import { FriendAvatar } from './FriendAvatar';
import { AvatarCircle } from './FriendParts';
import { GroupSheet } from './GroupSheet';
import {
  ChatActionIcon,
  formatChatTime,
  nextTypingState,
  PendingMessageBubble,
  ReadByButton,
  SystemLine,
  TypingStrip,
  type QueuedChatMessage,
  type QueuedMediaPayload,
} from './ConversationParts';
import { GroupInfoScreen } from './GroupInfoScreen';
import { ReportForm } from './ReportForm';
import { useInboxRealtime } from './useInboxRealtime';
import { social, useSocialAction, type SocialProps } from './SocialRoutes';
import { ChatAttachment } from './ChatAttachment';
import {
  cleanupPickedMedia,
  pickChatImage,
  pickChatVoiceFile,
  startChatVoiceRecording,
  stopChatVoiceRecording,
  uploadChatAttachment,
  stagePickedOutboxMedia, resolveManagedOutboxMedia, removeManagedOutboxMedia,
} from './mediaPicker';
import { createSocialOutbox } from './socialOutbox';
import { type DurableOutboxItem, validManagedRef } from './socialOutboxStore';

const TYPING_MAX_GROUP = 50;
const NEAR_BOTTOM = 80;
const CANCEL_VOICE_DRAG = 60;
const RECORDING_BARS = [10, 18, 26, 15, 29, 22, 12, 24, 30, 19, 14, 27, 21, 13, 25, 28, 16, 23, 18, 11];
// Bản nháp chỉ ở RAM và thuộc đúng tài khoản + cuộc trò chuyện. Không
// trộn bản nháp giữa tài khoản, kể cả cùng cid; xóa khi tài khoản bị xóa.
const chatDrafts = new Map<string, Map<string, string>>();
session.onUserChange(({reason,deletedOwnerId})=>{
  // Proven server-confirmed owner only, not whichever conversation was mounted
  // before a null-session event. Preliminary event fences and clears RAM so
  // grace restore of the same account cannot resurrect a deleted draft.
  if((reason==='deletion-confirmed'||reason==='deleted'||reason==='remote-deleted')&&deletedOwnerId)
    chatDrafts.delete(deletedOwnerId);
});
function saveChatDraft(owner: string, cid: string, body: string) {
  if (!body) {
    const drafts = chatDrafts.get(owner);
    drafts?.delete(cid);
    if (drafts?.size === 0) chatDrafts.delete(owner);
    return;
  }
  let drafts = chatDrafts.get(owner);
  if (!drafts) chatDrafts.set(owner, drafts = new Map());
  drafts.set(cid, body);
}

type ConversationOwner = { id: string; epoch: number; controller: AbortController };

const cutitSleep = require('../assets/cutit/cutit-ngu.webp');
const cutitThink = require('../assets/cutit/cutit-suy-nghi.webp');
const cutitSad = require('../assets/cutit/cutit-buon.webp');
const maiArt = require('../assets/mai.webp');

const conversationTitle = (conversation: Conversation, fallback: string) =>
  conversation.peer?.displayName ?? conversation.title ?? fallback;

// Ghép dấu tiếng Việt khi tìm, bao gồm đ/Đ (giống ConversationList.tsx trên web).
const fold = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/\s+/g, ' ');

function formatWhen(iso: string, lang: 'vi' | 'en') {
  const date = new Date(iso);
  const locale = lang === 'vi' ? 'vi-VN' : 'en-GB';
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
    : date.toLocaleDateString(locale, { day: 'numeric', month: 'numeric' });
}

export function InboxPage({ onBack, open }: SocialProps) {
  const t = socialFullMessages.useT();
  const tg = socialGroupMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const { items, cursor, busy, notice, offline, connState, load } = useInboxRealtime();
  const [query, setQuery] = useState('');
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const word = fold(query.trim());
  const list = items ?? [];
  const matches = word
    ? list.filter(c => fold(conversationTitle(c, t('list.group'))).includes(word))
    : list;
  const connLabel = offline
    ? t('chat.offlineBar')
    : connState === 'reconnecting' || connState === 'connecting'
      ? t('chat.reconnecting')
      : '';

  return (
    <DetailPage title={t('list.title')} zone="friends" eyebrow={ts('friendsEyebrow')} hideBack onBack={onBack}>
      {/* Thanh thao tác hộp thư giống .inbox-actions trên web */}
      <View style={inboxStyles.actions}>
        <Pressable accessibilityRole="button" accessibilityLabel={t('back')} onPress={onBack} style={inboxStyles.iconBtn}>
          <CuIcon id="back" size={20} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('list.privacy')} onPress={() => open('/cai-dat/quyen-rieng-tu')} style={inboxStyles.iconBtn}>
          <CuIcon id="lock" size={20} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('group.create')} onPress={() => open('/tin-nhan/moi')} style={inboxStyles.iconBtn}>
          <CuIcon id="people" size={20} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel={t('list.addFriend')} onPress={() => open('/ban-be/tim')} style={inboxStyles.iconBtn}>
          <CuIcon id="user" size={20} />
        </Pressable>
      </View>

      {connLabel ? (
        <Text testID="inbox-connection-bar" accessibilityLiveRegion="polite" style={inboxStyles.connBar}>
          {connLabel}
        </Text>
      ) : null}

      {notice ? (
        <View style={inboxStyles.emptyWrap}>
          <Image source={cutitSad} style={inboxStyles.emptyMascot} resizeMode="contain" accessible={false} />
          <Text style={inboxStyles.emptyTitle}>{notice}</Text>
          <DetailButton label={t('retry')} onPress={() => load()} />
        </View>
      ) : !items && busy ? (
        <View style={inboxStyles.emptyWrap}>
          <Image source={cutitThink} style={inboxStyles.emptyMascot} resizeMode="contain" accessible={false} />
          <Text style={inboxStyles.emptyTitle}>{t('loading')}</Text>
        </View>
      ) : items && items.length === 0 ? (
        <View style={inboxStyles.emptyWrap}>
          <Image source={cutitSleep} style={inboxStyles.emptyMascot} resizeMode="contain" accessible={false} />
          <Text style={inboxStyles.emptyTitle}>{t('list.empty')}</Text>
          <Text style={inboxStyles.emptyHint}>{t('list.emptyHint')}</Text>
          <DetailButton primary label={t('list.addFriend')} onPress={() => open('/ban-be/tim')} />
        </View>
      ) : items ? (
        <View style={inboxStyles.searchStack}>
          <View style={inboxStyles.searchRow}>
            <TextInput
              ref={inputRef}
              value={query}
              onChangeText={setQuery}
              placeholder={t('list.search')}
              placeholderTextColor={theme.colors.inkMuted}
              accessibilityLabel={t('list.search')}
              autoCorrect={false}
              returnKeyType="search"
              maxLength={100}
              style={inboxStyles.searchInput}
            />
            {query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('list.clearSearch')}
                onPress={() => { setQuery(''); inputRef.current?.focus(); }}
                style={inboxStyles.clearBtn}
              >
                <Text style={inboxStyles.clearText}>×</Text>
              </Pressable>
            ) : null}
          </View>
          {word ? (
            <Text accessibilityLiveRegion="polite" style={inboxStyles.note}>
              {matches.length
                ? t(matches.length === 1 ? 'list.foundOne' : 'list.found', { n: matches.length })
                : t('list.notFound')}{' '}
              {t('list.searchScope')}
            </Text>
          ) : null}
          {matches.length > 0 ? (
            <View style={inboxStyles.rowsCard}>
              {matches.map((item, idx) => {
                const name = conversationTitle(item, t('list.group'));
                const lm = item.lastMessage;
                const preview = !lm
                  ? t('list.noMessages')
                  : lm.kind === 'image'
                    ? t('list.image')
                    : lm.kind === 'voice'
                      ? t('list.voice')
                      : lm.kind === 'system'
                        ? t('list.system')
                        : (lm.preview ?? t('list.recalled'));
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityLabel={[
                      name,
                      item.kind === 'group' ? t('list.group') : undefined,
                      item.kind === 'group' && item.memberCount !== undefined
                        ? t('group.memberCount', { n: item.memberCount })
                        : undefined,
                      item.unread ? t('list.unread', { n: item.unread }) : undefined,
                    ].filter(Boolean).join(', ')}
                    onPress={() => open(`/tin-nhan/${item.id}`)}
                    style={({ pressed }) => [
                      inboxStyles.row,
                      idx > 0 && inboxStyles.rowBorder,
                      pressed && inboxStyles.rowPressed,
                    ]}
                  >
                    {item.kind === 'group' ? (
                      <View style={inboxStyles.groupAvatar} accessible={false}>
                        <CuIcon id="people" size={20} />
                      </View>
                    ) : item.peer?.id ? (
                      <FriendAvatar kind="user" id={item.peer.id} name={name} />
                    ) : (
                      <AvatarCircle name={name} />
                    )}
                    <View style={inboxStyles.who}>
                      <Text numberOfLines={1} style={[inboxStyles.rowName, item.unread > 0 && inboxStyles.rowUnread]}>
                        {name}
                      </Text>
                      <Text numberOfLines={1} style={inboxStyles.rowPreview}>{preview}</Text>
                    </View>
                    <View style={inboxStyles.when}>
                      {lm ? <Text style={inboxStyles.time}>{formatWhen(lm.createdAt, lang)}</Text> : null}
                      {item.unread > 0 ? (
                        <View style={inboxStyles.badge}>
                          <Text style={inboxStyles.badgeText}>{item.unread > 99 ? '99+' : item.unread}</Text>
                        </View>
                      ) : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ) : null}
          {cursor ? <DetailButton label={tg('group.more')} disabled={busy} onPress={() => load(cursor)} /> : null}
        </View>
      ) : null}

      <View style={inboxStyles.footer}>
        <DetailButton label={items ? t('list.refresh') : t('retry')} disabled={busy} onPress={() => load()} />
      </View>
      <SocialPushCard />
    </DetailPage>
  );
}

const inboxStyles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyWrap: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 16, gap: 10 },
  emptyMascot: { width: 108, height: 108 },
  emptyTitle: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 18, color: theme.colors.heading, textAlign: 'center' },
  emptyHint: { fontFamily: theme.fonts.body, fontSize: 14, color: theme.colors.inkMuted, textAlign: 'center' },
  searchStack: { gap: 10 },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  searchInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 48,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    color: theme.colors.ink,
    fontFamily: theme.fonts.body,
    fontSize: 15,
  },
  clearBtn: {
    width: 44,
    height: 44,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearText: { fontFamily: theme.fonts.bodyBold, fontSize: 20, color: theme.colors.ink },
  note: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.inkMuted },
  connBar: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    lineHeight: 18,
    color: theme.colors.ink,
    backgroundColor: theme.colors.surface2,
    borderRadius: theme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  rowsCard: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: theme.radius.lg,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, minHeight: 68 },
  rowBorder: { borderTopWidth: 1, borderTopColor: theme.colors.line },
  rowPressed: { backgroundColor: theme.colors.surface2 },
  groupAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  who: { flex: 1, minWidth: 0, gap: 2 },
  rowName: { fontFamily: theme.fonts.display, fontSize: 17, lineHeight: 20, color: theme.colors.ink },
  rowUnread: { color: theme.colors.accentText },
  rowPreview: { fontFamily: theme.fonts.body, fontSize: 13, color: theme.colors.inkMuted },
  when: { alignItems: 'flex-end', gap: 4, flexShrink: 0 },
  time: { fontFamily: theme.fonts.body, fontSize: 12, color: theme.colors.inkMuted },
  badge: {
    minWidth: 24,
    paddingHorizontal: 8,
    paddingVertical: 1,
    borderRadius: 12,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
  },
  badgeText: { fontFamily: theme.fonts.bodyExtraBold, fontSize: 12, color: theme.colors.accentInk },
  footer: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

export function OpenDirectPage({ onBack, open, replace, friendshipId }: SocialProps & { friendshipId: string }) {
  const t = socialFullMessages.useT();
  const ts = settingsFullMessages.useT();
  const action = useSocialAction();
  const start = () => void action.run(async signal => {
    const conversation = await social.createDm(friendshipId, signal);
    if (!signal.aborted) (replace ?? open)(`/tin-nhan/${conversation.id}`);
  }, error => error instanceof GatewayRequestError && error.code === 'peer_unavailable' ? t('dm.peerUnavailable') : authErrorMessage(error));
  // Gateway cố ý không nói lý do ở phía bạn kia, nên chỉ gợi ý việc hai người làm được.
  const peer = action.notice === t('dm.peerUnavailable');
  useEffect(() => { start(); }, []); // Chỉ mở một lần theo quan hệ đang xem.
  return <DetailPage title={t('list.title')} zone="friends" eyebrow={ts('friendsScreenTitle')} onBack={onBack}>
    {action.notice ? <DetailCard><DetailText title={peer}>{action.notice}</DetailText>{peer ? <DetailText>{t('dm.peerHint')}</DetailText> : null}<DetailButton label={t('retry')} onPress={start} /></DetailCard>
      : <DetailText>{t('dm.opening')}</DetailText>}
  </DetailPage>;
}

export function CreateGroupPage({ onBack, open, replace }: SocialProps) {
  const t = socialFullMessages.useT();
  const tg = socialGroupMessages.useT();
  const ts = settingsFullMessages.useT();
  const lang = useUiLanguage();
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const action = useSocialAction();
  return <DetailPage title={t('group.create')} zone="friends" eyebrow={ts('friendsScreenTitle')} onBack={onBack}>
    <DetailCard>
      <DetailText title>{tg('group.name')}</DetailText>
      <DetailField accessibilityLabel={tg('group.name')} value={title} onChangeText={setTitle} maxLength={CHAT_LIMITS.groupTitleMax} editable={!action.busy} />
      <DetailText title>{tg('group.pickFriends')}</DetailText>
      <FriendPicker picked={picked} setPicked={setPicked} disabled={action.busy} />
      {action.notice && <DetailText>{action.notice}</DetailText>}
      <DetailButton primary label={t('group.create')} disabled={action.busy || !title.trim() || !picked.length}
        onPress={() => void action.run(async signal => {
          const memberIds = await resolvePeers(picked, signal, lang);
          const result = await social.createGroup({ title: title.trim(), memberIds }, signal);
          if (!signal.aborted) (replace ?? open)(`/tin-nhan/${result.id}`);
        }, error => {
          const code = error instanceof GatewayRequestError ? error.code : undefined;
          if (code === 'chat_rate') return tg('group.err.chat_rate');
          if (code === 'group_full') return tg('group.err.group_full');
          return t('invite.err.other');
        })} />
    </DetailCard>
  </DetailPage>;
}

async function resolvePeers(friendships: string[], signal: AbortSignal, lang: 'vi' | 'en') {
  const ids = [];
  for (const friendship of friendships) {
    const dm = await social.createDm(friendship, signal);
    if (!dm.peer) throw new Error(lang === 'en' ? 'Missing friend details' : 'Thiếu thông tin bạn bè');
    ids.push(dm.peer.id);
  }
  return ids;
}

function FriendPicker({ picked, setPicked, disabled }: {
  picked: string[]; setPicked(items: string[]): void; disabled: boolean;
}) {
  const t = socialFullMessages.useT();
  const tg = socialGroupMessages.useT();
  const [friends, setFriends] = useState<FriendQuest[]>();
  const load = useSocialAction();
  const refresh = () => void load.run(async signal => { setFriends((await social.listFriends(undefined, signal)).friends); });
  useEffect(() => { refresh(); }, []); // Danh sách quan hệ lấy từ Gateway.
  if (load.notice) return <><DetailText>{load.notice}</DetailText><DetailButton label={t('retry')} onPress={refresh} /></>;
  if (!friends) return <DetailText>{t('loading')}</DetailText>;
  if (!friends.length) return <DetailText>{tg('group.noFriends')}</DetailText>;
  return <>{friends.map(friend => <DetailButton key={friend.id} label={friend.displayName} disabled={disabled}
    selected={picked.includes(friend.id)} onPress={() => setPicked(picked.includes(friend.id)
      ? picked.filter(id => id !== friend.id) : [...picked, friend.id])} />)}</>;
}

type Target = { type: 'message' | 'profile'; userId: string; messageId?: string; name?: string };
type ChatProps = SocialProps & { cid: string };

function mergeMessages(current: Message[], incoming: Message[]) {
  const index = new Map(current.map(item => [item.id, item]));
  for (const message of incoming) {
    if (!index.get(message.id)?.moderated || message.moderated) index.set(message.id, message);
  }
  return [...index.values()].sort((a, b) => a.seq - b.seq);
}

function makeMsgId() {
  return (
    globalThis.crypto?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () =>
      Math.floor(Math.random() * 16).toString(16),
    )
  );
}

function messageErrorCode(err: unknown): string | undefined {
  if (err instanceof GatewayRequestError) return err.code;
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  return undefined;
}

export function ConversationPage(props: ChatProps) {
  const [owner, setOwner] = useState<ConversationOwner>();
  const [ownerError, setOwnerError] = useState('');
  const retryOwner = useRef<() => void>(() => undefined);
  const currentOwner = useRef<ConversationOwner | undefined>(undefined);
  const epoch = useRef(0);
  useLayoutEffect(() => {
    let mounted = true;
    const refresh = () => {
      // Hủy đồng bộ trước khi React render phiên mới. Handler cũ không thể
      // lấy token của phiên mới, ngay cả lúc người dùng đổi qua lại cùng cid.
      currentOwner.current?.controller.abort();
      currentOwner.current = undefined;
      setOwner(undefined);
      setOwnerError('');
      const version = ++epoch.current;
      void session.info().then(user => {
        if (!mounted || version !== epoch.current || user?.kind !== 'account') return;
        const next = { id: user.userId, epoch: version, controller: new AbortController() };
        currentOwner.current = next;
        setOwner(next);
      }).catch(err => {
        if (mounted && version === epoch.current) setOwnerError(authErrorMessage(err));
      });
    };
    retryOwner.current = refresh;
    const unsubscribe = session.onUserChange(refresh);
    refresh();
    return () => {
      mounted = false;
      unsubscribe();
      currentOwner.current?.controller.abort();
      currentOwner.current = undefined;
    };
  }, []);
  // Đổi cid hay epoch buộc React giấu toàn bộ state/render cũ ngay trong
  // cùng commit, thay vì chờ useEffect mới dọn messages/pending/draft.
  return <ConversationSession key={JSON.stringify([props.cid, owner?.epoch ?? 0])}
    {...props} owner={owner} ownerError={ownerError} retryOwner={() => retryOwner.current()} />;
}

function ConversationSession({ cid, onBack, open, owner, ownerError, retryOwner }: ChatProps & {
  owner?: ConversationOwner; ownerError: string; retryOwner(): void;
}) {
  const t = socialFullMessages.useT();
  const tl = liveCallMessages.useT();
  const tSocial = socialMessages.useT();
  const lang = useUiLanguage();

  const [conversation, setConversation] = useState<Conversation>();
  const [messages, setMessages] = useState<Message[]>([]);
  const historyRevision = useRef(0);
  const moderatedMessages = useRef(new Map<string, Message>());
  const syncCursor = useRef(0);
  const [confirmedSeq, setConfirmedSeq] = useState(0);
  const [readRevision, setReadRevision] = useState(0);
  const catchUpRef = useRef<(seq: number) => void>(() => undefined);
  const [volatilePending, setPending] = useState<QueuedChatMessage[]>([]);
  const [durablePending, setDurablePending] = useState<QueuedChatMessage[]>([]);
  const pending = [...durablePending, ...volatilePending];
  const queueRef = useRef<ReturnType<typeof createSocialOutbox> | null>(null);
  const queuingText = useRef(false);
  const [names, setNames] = useState<ReadonlyMap<string, string>>(new Map());
  const [typingUntil, setTypingUntil] = useState<Record<string, number>>({});
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setError] = useState('');
  const error = ownerError || loadError;
  const [body, setBody] = useState(() => owner ? chatDrafts.get(owner.id)?.get(cid) ?? '' : '');
  const bodyRef = useRef(body);
  bodyRef.current = body;
  const [revision, setRevision] = useState(0);
  const [info, setInfo] = useState(false);
  const [showSafety, setShowSafety] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [report, setReport] = useState<Target>();
  const [blocked, setBlocked] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [connection, setConnection] = useState<'connecting' | 'reconnecting' | ''>('connecting');
  const [preparingVoice, setPreparingVoice] = useState(false);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [cancellingVoice, setCancellingVoice] = useState(false);
  const [voiceElapsedMs, setVoiceElapsedMs] = useState(0);
  const [micDenied, setMicDenied] = useState(false);
  const [mediaNotice, setMediaNotice] = useState('');
  const [mediaBusy, setMediaBusy] = useState(false);
  const voiceStartedAt = useRef(0);

  useEffect(() => {
    if (!recordingVoice) {
      setVoiceElapsedMs(0);
      return;
    }
    voiceStartedAt.current = Date.now();
    const timer = setInterval(() => {
      setVoiceElapsedMs(Date.now() - voiceStartedAt.current);
    }, 250);
    return () => clearInterval(timer);
  }, [recordingVoice]);

  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const atBottomRef = useRef(true);
  const scrollMetrics = useRef({ contentH: 0, viewH: 0, offsetY: 0 });
  const seenRef = useRef({ n: 0, lastKey: '' });
  const sentReads = useRef(0);
  const loadedConversation = useRef<string | null>(null);
  const voice = useRef<{ controller: AbortController; started: boolean; sendOnStart: boolean } | null>(null);
  const voiceTouch = useRef<{ id: number; y: number } | null>(null);
  const pendingMediaUris = useRef<Set<string>>(new Set());
  const older = useSocialAction();
  const safety = useSocialAction();

  const activeScope = useRef<AbortController | null>(null);
  function isCurrent(operation = activeScope.current): operation is AbortController {
    return Boolean(owner && operation && activeScope.current === operation &&
      !operation.signal.aborted && !owner.controller.signal.aborted);
  }
  const tokenCache = useRef<{ operation: AbortController; provider: (rejected?: string) => Promise<string> } | undefined>(undefined);
  function ownerToken(operation: AbortController) {
    if (tokenCache.current?.operation === operation) return tokenCache.current.provider;
    const provider = async (rejected?: string): Promise<string> => {
      if (!owner || !isCurrent(operation)) throw new Error('stale conversation');
      const token = await session.getAccountToken(owner.id, rejected);
      if (!isCurrent(operation)) throw new Error('stale conversation');
      return token;
    };
    tokenCache.current = { operation, provider };
    return provider;
  }
  function readOwnedMessages(operation: AbortController, query: { beforeSeq?: number; afterSeq?: number; limit?: number }, signal = operation.signal) {
    const q = Object.entries(query).filter(([, value]) => value !== undefined)
      .map(([key, value]) => key + '=' + value).join('&');
    return request('/v1/chat/conversations/' + encodeURIComponent(cid) + '/messages' + (q ? '?' + q : ''), {
      schema: MessagePageSchema, signal, getToken: ownerToken(operation),
    }).then(page => ({ ...page, messages: page.messages.map(message => moderatedMessages.current.get(message.id) ?? message) }));
  }
  const updateBody = (next: string) => {
    if (!owner || !isCurrent()) return;
    bodyRef.current = next;
    setBody(next);
    saveChatDraft(owner.id, cid, next);
  };

  function advanceCursor(seq: number) {
    if (seq > syncCursor.current) {
      syncCursor.current = seq;
      setConfirmedSeq(seq);
    }
  }
  function observeAck(seq: number) {
    if (!loadedConversation.current) return;
    if (seq === syncCursor.current + 1) advanceCursor(seq);
    else if (seq > syncCursor.current + 1) catchUpRef.current(seq);
  }

  function releaseMedia(uri: string) {
    if (pendingMediaUris.current.delete(uri)) cleanupPickedMedia(uri);
  }

  useLayoutEffect(() => {
    if (!owner || owner.controller.signal.aborted) return;
    const operation = new AbortController();
    activeScope.current = operation;
    const revoke = () => {
      if (activeScope.current !== operation) return;
      activeScope.current = null;
      operation.abort();
      queueRef.current?.close();
      queueRef.current = null;
      const current = voice.current;
      voice.current = null;
      voiceTouch.current = null;
      current?.controller.abort();
      if (current?.started) void stopChatVoiceRecording(true).catch(() => undefined);
      for (const uri of pendingMediaUris.current) cleanupPickedMedia(uri);
      pendingMediaUris.current.clear();
    };
    owner.controller.signal.addEventListener('abort', revoke, { once: true });
    return () => {
      owner.controller.signal.removeEventListener('abort', revoke);
      revoke();
    };
  }, [owner, cid]);

  useEffect(() => {
    const operation = activeScope.current;
    if (!owner || !isCurrent(operation)) return;
    const token = ownerToken(operation);
    const rest = createSocialRest(token);
    const queue = createSocialOutbox({
      owner: owner.id,
      cid,
      signal: operation.signal,
      current: () => isCurrent(operation),
      visible: () => AppState.currentState === 'active',
      allowed: async () => {
        // createSocialRest's token provider is only bound to send/upload; bind this eligibility GET explicitly.
        const me = await request('/v1/chat/settings', { schema: SocialMeSchema, signal: operation.signal, getToken: token });
        return isCurrent(operation) && me.ineligible === null && me.chatAvailable !== false;
      },
      send: request => rest.sendMessage(cid, request, operation.signal),
      upload: async row => {
        if (row.kind === 'text' || !row.mediaRef) throw new Error('outbox_media_unavailable');
        const file = await resolveManagedOutboxMedia(owner.id, cid, row.clientMsgId, row.mediaRef, row.meta);
        if (!isCurrent(operation)) throw new Error('stale conversation');
        return uploadChatAttachment(cid, file, row.kind, operation.signal, token);
      },
      removeMedia: row => removeManagedOutboxMedia(owner.id, cid, row.clientMsgId, row.mediaRef),
      change: rows => {
        if (isCurrent(operation)) setDurablePending(rows.map(row => ({
          clientMsgId: row.clientMsgId, kind: row.kind, body: row.body, status: row.status,
          error: row.error, createdAt: new Date(row.createdAt).toISOString(),
          requiresConfirmation: row.requiresConfirmation,
        })));
      },
      sent: (row, ack) => {
        if (!isCurrent(operation)) return;
        setMessages(current => mergeMessages(current, [{
          id: ack.id, cid, seq: ack.seq, kind: row.kind, createdAt: ack.createdAt, mine: true,
          ...(row.kind === 'text' ? { body: row.body } : row.attachmentId ?
            { attachment: { id: row.attachmentId, media: row.kind, ...row.meta } } : {}),
        }]));
        observeAck(ack.seq);
      },
      error: () => { if (isCurrent(operation)) setMediaNotice(t('chat.outboxStorage')); },
    });
    queueRef.current = queue;
    void queue.load().catch(() => { if (isCurrent(operation)) setMediaNotice(t('chat.outboxStorage')); });
    const app = AppState.addEventListener('change', state => {
      if (state === 'active' && isCurrent(operation)) void queue.flush();
    });
    return () => {
      app.remove();
      queue.close();
      if (queueRef.current === queue) queueRef.current = null;
    };
  }, [cid, owner]);

  useEffect(() => {
    const scope = activeScope.current;
    if (!isCurrent(scope)) return;
    const controller = new AbortController();
    const { signal } = controller;
    const stop = () => controller.abort();
    scope.signal.addEventListener('abort', stop, { once: true });
    let requestNumber = 0;
    let refreshHistory = false;
    let filling: Promise<void> | null = null;
    let wantedSeq = 0;
    const buffered = new Map<number, Message>();
    const getToken = ownerToken(scope);
    const live = () => !signal.aborted && isCurrent(scope);
    const flushFrames = () => {
      const ready: Message[] = [];
      for (const frame of [...buffered.values()].sort((a, b) => a.seq - b.seq)) {
        if (frame.seq > syncCursor.current + 1) break;
        buffered.delete(frame.seq);
        ready.push(frame);
        advanceCursor(frame.seq);
      }
      if (ready.length) setMessages(current => mergeMessages(current, ready));
    };
    const fill = () => {
      if (filling) return filling;
      const version = historyRevision.current;
      const task = (async () => {
        // The latest page is not a gap repair: fetch every intervening page by
        // afterSeq, and refuse to mark/read past any unresolved gap.
        for (let i = 0; i < 20 && live(); i++) {
          const before = syncCursor.current;
          const page = await readOwnedMessages(scope, { afterSeq: before, limit: CHAT_LIMITS.pageMax || 100 }, signal);
          if (!live() || version !== historyRevision.current) return;
          if (page.messages.length) {
            setMessages(current => mergeMessages(current, page.messages));
            advanceCursor(Math.max(before, ...page.messages.map(message => message.seq)));
          }
          flushFrames();
          if (!page.hasMore && syncCursor.current >= wantedSeq) return;
          if (syncCursor.current <= before) throw new Error(t('chat.syncGap'));
        }
        if (live()) throw new Error(t('chat.syncGap'));
      })().finally(() => { if (filling === task) filling = null; });
      filling = task;
      return task;
    };
    const catchUp = (seq: number) => {
      wantedSeq = Math.max(wantedSeq, seq);
      if (!loadedConversation.current || !live()) return;
      void fill().catch(() => { if (live()) setError(t('chat.syncGap')); });
    };
    catchUpRef.current = catchUp;
    const load = async (refresh = false) => {
      const number = ++requestNumber;
      if (!live()) return;
      if (refresh && loadedConversation.current === cid) {
        refreshHistory = true;
        historyRevision.current++;
        buffered.clear();
        filling = null;
        setMessages([]);
        setHasMore(false);
      }
      try {
        const firstLoad = loadedConversation.current !== cid;
        const [infoRes, page] = await Promise.all([
          request('/v1/chat/conversations/' + encodeURIComponent(cid), { schema: ConversationSchema, signal, getToken }),
          firstLoad || refreshHistory ? readOwnedMessages(scope, {}, signal) : Promise.resolve(undefined),
        ]);
        if (!live() || number !== requestNumber) return;
        setConversation(infoRes);
        if (page) {
          setMessages(current => mergeMessages(current, page.messages));
          if (firstLoad) advanceCursor(Math.max(0, ...page.messages.map(message => message.seq)));
          loadedConversation.current = cid;
          setHasMore(page.hasMore);
          flushFrames();
          if (refreshHistory || wantedSeq > syncCursor.current) {
            refreshHistory = false;
            await fill();
          }
        } else {
          await fill();
        }
        if (!live() || number !== requestNumber) return;
        setLoaded(true);
        setError('');
      } catch (err) {
        if (live() && number === requestNumber) setError(authErrorMessage(err));
      }
    };
    const realtime = createRealtime({
      ...appRealtimeDefaults(),
      ...realtimeTokens(getToken, live),
      visibility: {
        isVisible: () => AppState.currentState === 'active',
        subscribe: callback => {
          const sub = AppState.addEventListener('change', state => callback(state === 'active'));
          return () => sub.remove();
        },
      },
    });
    const offState = realtime.onState(state => {
      if (signal.aborted || !isCurrent(scope)) return;
      setConnection(state === 'online' ? '' : state === 'reconnecting' ? 'reconnecting' : 'connecting');
      if (state === 'online') { void load(true); void queueRef.current?.flush(); }
    });
    const offFrame = realtime.on(frame => {
      if (signal.aborted || !isCurrent(scope)) return;
      if (frame.t === 'msg' && frame.message.cid === cid) {
        const message = moderatedMessages.current.get(frame.message.id) ?? frame.message;
        if (!loadedConversation.current || message.seq > syncCursor.current + 1) {
          buffered.set(message.seq, message);
          catchUp(message.seq);
        } else {
          advanceCursor(message.seq);
          setMessages(current => mergeMessages(current, [message]));
          flushFrames();
        }
      }
      if (frame.t === 'restore' && frame.message.cid === cid) {
        if (frame.message.moderated) moderatedMessages.current.set(frame.message.id, frame.message);
        if (buffered.has(frame.message.seq)) buffered.set(frame.message.seq, frame.message);
        setMessages(current => !frame.message.moderated || current.some(message => message.id === frame.message.id)
          ? mergeMessages(current, [frame.message]) : current);
      }
      if (frame.t === 'recall' && frame.cid === cid) {
        setMessages(current =>
          current.map(message =>
            message.id === frame.messageId
              ? { ...message, body: undefined, attachment: undefined, deleted: true }
              : message,
          ),
        );
      }
      if (frame.t === 'typing' && frame.cid === cid) {
        setTypingUntil(current => nextTypingState(current, frame, cid) ?? current);
      }
      if ((frame.t === 'member' || frame.t === 'conv') && frame.cid === cid) {
        void load(frame.t === 'member' && frame.change === 'removed' && frame.userId === owner?.id);
      }
    });
    void load();
    realtime.connect();
    return () => {
      controller.abort();
      scope.signal.removeEventListener('abort', stop);
      offState();
      offFrame();
      if (catchUpRef.current === catchUp) catchUpRef.current = () => undefined;
      realtime.close();
    };
  }, [cid, owner, revision]);

  const isGroup = conversation?.kind === 'group';
  useEffect(() => {
    const scope = activeScope.current;
    if (!isGroup || !isCurrent(scope)) return;
    const controller = new AbortController();
    const stop = () => controller.abort();
    scope.signal.addEventListener('abort', stop, { once: true });
    void social.listGroupMembers(cid, undefined, controller.signal).then(
      res => {
        if (!controller.signal.aborted && isCurrent(scope))
          setNames(new Map(res.members.map(member => [member.id, member.displayName])));
      },
      () => undefined,
    );
    return () => {
      controller.abort();
      scope.signal.removeEventListener('abort', stop);
    };
  }, [cid, owner, isGroup, revision]);

  const toBottom = useCallback(() => {
    scrollRef.current?.scrollToEnd?.({ animated: false });
    atBottomRef.current = true;
    setNewBelow(false);
  }, []);

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const sub = Keyboard.addListener(showEvent, () => {
      if (atBottomRef.current) toBottom();
    });
    return () => sub.remove();
  }, [toBottom]);

  useEffect(() => {
    const last = messages[messages.length - 1];
    const key = `${last?.id ?? ''}:${pending.length}`;
    if (key === seenRef.current.lastKey) return;
    const firstPaint = seenRef.current.n === 0;
    seenRef.current = { n: messages.length, lastKey: key };
    if (!report && (firstPaint || atBottomRef.current || last?.mine || pending.length > 0)) toBottom();
    else setNewBelow(true);
  }, [messages, pending.length, report, toBottom]);

  useLayoutEffect(() => {
    if (report) scrollRef.current?.scrollTo?.({ y: 0, animated: false });
  }, [report]);

  const lastSeq = confirmedSeq;
  useEffect(() => {
    const scope = activeScope.current;
    if (!isCurrent(scope) || !lastSeq || sentReads.current >= lastSeq || !atBottomRef.current) return;
    const controller = new AbortController();
    const stop = () => controller.abort();
    scope.signal.addEventListener('abort', stop, { once: true });
    void send('/v1/chat/conversations/' + encodeURIComponent(cid) + '/read', 'POST', { seq: lastSeq }, controller.signal, 'application/json', false, { getToken: ownerToken(scope) })
      .then(() => {
        if (!controller.signal.aborted && isCurrent(scope)) sentReads.current = Math.max(lastSeq, sentReads.current);
      })
      .catch(() => undefined);
    return () => {
      controller.abort();
      scope.signal.removeEventListener('abort', stop);
    };
  }, [cid, owner, lastSeq, readRevision]);

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    scrollMetrics.current = {
      contentH: contentSize.height,
      viewH: layoutMeasurement.height,
      offsetY: contentOffset.y,
    };
    const distance = contentSize.height - contentOffset.y - layoutMeasurement.height;
    const near = distance < NEAR_BOTTOM;
    if (near && !atBottomRef.current) setReadRevision(n => n + 1);
    atBottomRef.current = near;
    if (near) setNewBelow(false);
  };

  const deliverText = useCallback(
    async (clientMsgId: string, text: string, operation: AbortController) => {
      if (!isCurrent(operation)) return;
      try {
        const res = await createSocialRest(ownerToken(operation)).sendMessage(
          cid, { kind: 'text', body: text, clientMsgId }, operation.signal,
        );
        if (!isCurrent(operation)) return;
        setPending(current => current.filter(item => item.clientMsgId !== clientMsgId));
        observeAck(res.seq);
        setMessages(current =>
          mergeMessages(current, [
            {
              id: res.id,
              cid,
              seq: res.seq,
              kind: 'text',
              body: text,
              createdAt: res.createdAt,
              mine: true,
            },
          ]),
        );
      } catch (err) {
        if (!isCurrent(operation)) return;
        const code = messageErrorCode(err);
        setPending(current =>
          current.map(item =>
            item.clientMsgId === clientMsgId
              ? { ...item, status: 'failed', error: code }
              : item,
          ),
        );
      }
    },
    [cid, owner],
  );

  const deliverMedia = useCallback(
    async (clientMsgId: string, media: 'image' | 'voice', file: QueuedMediaPayload, operation: AbortController) => {
      if (!isCurrent(operation)) return;
      setMediaBusy(true);
      try {
        // Cùng provider gắn chủ tài khoản cho cả upload, gửi tin và 401 retry.
        const getToken = ownerToken(operation);
        const attachmentId = await uploadChatAttachment(
          cid,
          file as Parameters<typeof uploadChatAttachment>[1],
          media, operation.signal, getToken,
        );
        if (!isCurrent(operation)) return;
        const res = await createSocialRest(getToken).sendMessage(
          cid, { kind: media, attachmentId, clientMsgId }, operation.signal,
        );
        if (!isCurrent(operation)) return;
        releaseMedia(file.uri);
        setPending(current => current.filter(item => item.clientMsgId !== clientMsgId));
        observeAck(res.seq);
        setMessages(current =>
          mergeMessages(current, [
            {
              id: res.id,
              cid,
              seq: res.seq,
              kind: media,
              createdAt: res.createdAt,
              mine: true,
              attachment: {
                id: attachmentId, media,
                ...(media === 'image' ? { width: file.width, height: file.height }
                  : { durationMs: file.durationMs, waveform: file.waveform }),
              },
            },
          ]),
        );
      } catch (err) {
        if (!isCurrent(operation)) return;
        const code = messageErrorCode(err);
        setPending(current =>
          current.map(item =>
            item.clientMsgId === clientMsgId
              ? { ...item, status: 'failed', error: code }
              : item,
          ),
        );
      } finally {
        if (isCurrent(operation)) setMediaBusy(false);
      }
    },
    [cid, owner],
  );

  const sendText = async () => {
    const operation = activeScope.current;
    const queue = queueRef.current;
    if (!isCurrent(operation) || !queue || queuingText.current) return;
    const original = body;
    const trimmed = original.trim();
    if (!trimmed || original.length > CHAT_LIMITS.bodyMax) return;
    const item: DurableOutboxItem = {
      cid, clientMsgId: makeMsgId(), kind: 'text', body: trimmed,
      status: 'pending', attempts: 0, createdAt: Date.now(),
    };
    queuingText.current = true;
    try {
      await queue.enqueue(item);
      if (!isCurrent(operation)) return;
      if (bodyRef.current === original) updateBody('');
      toBottom();
    } catch (err) {
      if (isCurrent(operation)) setMediaNotice(err instanceof Error && err.message === 'outbox_full'
        ? t('chat.outboxFull') : t('chat.outboxStorage'));
    } finally {
      queuingText.current = false;
    }
  };

  const queueMedia = async (media: 'image' | 'voice', file: QueuedMediaPayload, operation: AbortController) => {
    if (!isCurrent(operation)) {
      cleanupPickedMedia(file.uri);
      return;
    }
    const clientMsgId = makeMsgId();
    const queue = queueRef.current;
    try {
      const mediaRef = owner && queue ? await stagePickedOutboxMedia(owner.id, cid, clientMsgId,
        file as Parameters<typeof stagePickedOutboxMedia>[3]) : undefined;
      if (!isCurrent(operation)) {
        cleanupPickedMedia(file.uri);
        if (owner && mediaRef) void removeManagedOutboxMedia(owner.id, cid, clientMsgId, mediaRef).catch(() => undefined);
        return;
      }
      if (mediaRef && owner && queue) {
        if (!validManagedRef(mediaRef, media)) throw new Error('outbox_media_unavailable');
        const meta = media === 'image' ? { width: file.width, height: file.height } :
          { durationMs: file.durationMs, waveform: file.waveform };
        try {
          await queue.enqueue({ cid, clientMsgId, kind: media, mediaRef, meta, status: 'pending', attempts: 0, createdAt: Date.now() });
        } catch (err) {
          // The original picker file still exists. Do not send on a failed durable save.
          void removeManagedOutboxMedia(owner.id, cid, clientMsgId, mediaRef).catch(() => undefined);
          throw err;
        }
        cleanupPickedMedia(file.uri);
        if (isCurrent(operation)) toBottom();
        return;
      }
      // Older native builds can still send picked media, but it is not durable.
      // Tell the learner explicitly and never pretend that a cache path is staged.
      setMediaNotice(t('chat.volatileMedia'));
    } catch {
      if (!isCurrent(operation)) { cleanupPickedMedia(file.uri); return; }
      pendingMediaUris.current.add(file.uri);
      setPending(current => [...current, { clientMsgId, kind: media, media: file, status: 'failed',
        error: 'outbox_storage_failed', unsaved: true, createdAt: new Date().toISOString() }]);
      setMediaNotice(t('chat.outboxStorage'));
      return;
    }
    pendingMediaUris.current.add(file.uri);
    const item: QueuedChatMessage = {
      clientMsgId,
      kind: media,
      media: file,
      status: 'pending',
      unsaved: true,
      createdAt: new Date().toISOString(),
    };
    setPending(current => [...current, item]);
    toBottom();
    void deliverMedia(clientMsgId, media, file, operation);
  };

  const resendPending = (clientMsgId: string) => {
    const operation = activeScope.current;
    if (!isCurrent(operation)) return;
    if (durablePending.some(item => item.clientMsgId === clientMsgId)) {
      void queueRef.current?.retry(clientMsgId).catch(() => setMediaNotice(t('chat.outboxStorage')));
      return;
    }
    const target = volatilePending.find(item => item.clientMsgId === clientMsgId);
    if (!target) return;
    setPending(current =>
      current.map(item =>
        item.clientMsgId === clientMsgId
          ? { ...item, status: 'pending', error: undefined }
          : item,
      ),
    );
    if (target.kind === 'text' && target.body) {
      void deliverText(clientMsgId, target.body, operation);
    } else if ((target.kind === 'image' || target.kind === 'voice') && target.media) {
      void deliverMedia(clientMsgId, target.kind, target.media, operation);
    }
  };

  const discardPending = (clientMsgId: string) => {
    if (!isCurrent()) return;
    if (durablePending.some(item => item.clientMsgId === clientMsgId)) {
      void queueRef.current?.discard(clientMsgId).catch(() => setMediaNotice(t('chat.outboxStorage')));
      return;
    }
    const target = volatilePending.find(item => item.clientMsgId === clientMsgId);
    if (target?.media) releaseMedia(target.media.uri);
    setPending(current => current.filter(item => item.clientMsgId !== clientMsgId));
  };

  const confirmBlock = (target: { userId: string }, targetName?: string) =>
    appAlert(
      t('safety.block'),
      targetName
        ? t('safety.blockConfirm', { name: targetName })
        : t('safety.blockConfirmGeneric'),
      [
        { text: t('safety.cancel'), style: 'cancel' },
        {
          text: t('safety.blockYes'),
          style: 'destructive',
          onPress: () =>
            void safety.run(async operationSignal => {
              const scope = activeScope.current;
              if (operationSignal.aborted || !isCurrent(scope)) return;
              const signal = scope.signal;
              await social.blockUser(target.userId, signal);
              if (operationSignal.aborted || !isCurrent(scope)) return;
              if (conversation?.kind === 'dm' && conversation.peer?.id === target.userId) {
                setShowSafety(false);
                open('/tin-nhan');
                return t('safety.blocked');
              }
              if (conversation?.peer?.id === target.userId) setBlocked(true);
              setShowSafety(false);
              setMessages(current =>
                current.map(message =>
                  message.sender?.id === target.userId
                    ? { ...message, sender: undefined, body: undefined, attachment: undefined, blocked: true }
                    : message,
                ),
              );
              return t('safety.blocked');
            }),
        },
      ],
    );

  const pickImage = async () => {
    const operation = activeScope.current;
    if (!isCurrent(operation)) return;
    setAttachOpen(false);
    setMediaNotice('');
    try {
      const picked = await pickChatImage();
      if (!picked) return;
      void queueMedia('image', picked, operation);
    } catch (err) {
      if (!isCurrent(operation)) return;
      setMediaNotice(
        messageErrorCode(err) === 'storage_full' ? tSocial('media.storageFull') : tSocial('media.imageFail'),
      );
    }
  };

  const pickVoice = async () => {
    const operation = activeScope.current;
    if (!isCurrent(operation)) return;
    setAttachOpen(false);
    setMediaNotice('');
    try {
      const picked = await pickChatVoiceFile();
      if (!picked) return;
      void queueMedia('voice', picked, operation);
    } catch (err) {
      if (!isCurrent(operation)) return;
      setMediaNotice(
        messageErrorCode(err) === 'storage_full' ? tSocial('media.storageFull') : tSocial('media.badFile'),
      );
    }
  };

  const cancelVoiceRecord = () => {
    voiceTouch.current = null;
    setCancellingVoice(false);
    const current = voice.current;
    if (!current) return;
    setPreparingVoice(false);
    setRecordingVoice(false);
    if (!current.started) {
      current.controller.abort();
      return;
    }
    voice.current = null;
    void stopChatVoiceRecording(true).catch(() => undefined);
  };

  const toggleVoiceRecord = () => {
    const operation = activeScope.current;
    if (!isCurrent(operation)) return;
    setMediaNotice('');
    setMicDenied(false);
    const current = voice.current;
    if (!current) {
      setAttachOpen(false);
      const capture = { controller: new AbortController(), started: false, sendOnStart: false };
      voice.current = capture;
      setPreparingVoice(true);
      void startChatVoiceRecording(capture.controller.signal)
        .then(async started => {
          if (!isCurrent(operation) || voice.current !== capture || capture.controller.signal.aborted) {
            if (started) await stopChatVoiceRecording(true).catch(() => undefined);
            if (voice.current === capture) voice.current = null;
            return;
          }
          capture.started = started;
          if (!started) voice.current = null;
          setPreparingVoice(false);
          setRecordingVoice(started);
          if (started && capture.sendOnStart) toggleVoiceRecord();
        })
        .catch(err => {
          if (!isCurrent(operation) || voice.current !== capture) return;
          voice.current = null;
          setPreparingVoice(false);
          if (capture.controller.signal.aborted) return;
          const denied = err instanceof Error && err.message === 'mic-permission-denied';
          if (denied) {
            setMicDenied(true);
            setMediaNotice(tl('micPermissionDenied'));
          } else {
            setMediaNotice(t('media.recFailed'));
          }
        });
    } else if (!current.started) {
      cancelVoiceRecord();
    } else {
      voice.current = null;
      setPreparingVoice(false);
      setRecordingVoice(false);
      void stopChatVoiceRecording(false)
        .then(recorded => {
          if (!recorded) return;
          if (recorded.durationMs < 500) {
            cleanupPickedMedia(recorded.uri);
            setMediaNotice(t('media.tooShort'));
            return;
          }
          void queueMedia('voice', recorded, operation);
        })
        .catch(err => {
          if (!isCurrent(operation)) return;
          const nativeCode = (err as { code?: string } | null)?.code;
          if (nativeCode === 'E_RECORD_SHORT') {
            setMediaNotice(t('media.tooShort'));
            return;
          }
          setMediaNotice(
            messageErrorCode(err) === 'storage_full' ? tSocial('media.storageFull') : tSocial('media.badFile'),
          );
        });
    }
  };

  const startVoiceTouch = ({ nativeEvent }: GestureResponderEvent) => {
    if (voice.current || mediaBusy || !isCurrent(activeScope.current)) return;
    voiceTouch.current = { id: nativeEvent.identifier, y: nativeEvent.pageY };
    toggleVoiceRecord();
  };

  const moveVoiceTouch = ({ nativeEvent }: GestureResponderEvent) => {
    const touch = voiceTouch.current;
    if (touch?.id === nativeEvent.identifier) {
      setCancellingVoice(touch.y - nativeEvent.pageY > CANCEL_VOICE_DRAG);
    }
  };

  const endVoiceTouch = ({ nativeEvent }: GestureResponderEvent) => {
    const touch = voiceTouch.current;
    if (!touch || touch.id !== nativeEvent.identifier) return;
    if (touch.y - nativeEvent.pageY > CANCEL_VOICE_DRAG) {
      cancelVoiceRecord();
      return;
    }
    voiceTouch.current = null;
    setCancellingVoice(false);
    const capture = voice.current;
    if (!capture || capture.controller.signal.aborted) return;
    if (capture.started) toggleVoiceRecord();
    else capture.sendOnStart = true;
  };

  const title = conversation ? conversationTitle(conversation, t('list.group')) : t('chat.title');

  if (info && conversation?.kind === 'group') {
    return (
      <GroupInfoScreen
        conversation={conversation}
        renderFriendPicker={props => <FriendPicker {...props} />}
        resolvePeerIds={resolvePeers}
        onClose={() => setInfo(false)}
        onChanged={() => setRevision(n => n + 1)}
        onLeft={() => open('/tin-nhan')}
      />
    );
  }

  const connectionLabel =
    connection === 'reconnecting'
      ? t('chat.reconnectingShort')
      : connection === 'connecting'
        ? t('chat.reconnecting')
        : '';

  const empty = loaded && messages.length === 0 && pending.length === 0;
  const lastMine = [...messages].reverse().find(m => m.mine && !m.deleted);
  const trackTyping = isGroup && (conversation?.memberCount ?? 0) <= TYPING_MAX_GROUP;
  const tooLong = body.length > CHAT_LIMITS.bodyMax;
  const canSend = Boolean(body.trim()) && !tooLong && !mediaBusy;
  const voiceTime = `${Math.floor(voiceElapsedMs / 60000)}:${String(Math.floor(voiceElapsedMs / 1000) % 60).padStart(2, '0')}`;
  const isRecordingOrPreparing = recordingVoice || preparingVoice;
  const attachDisabled = mediaBusy || isRecordingOrPreparing;
  const activeBarIdx = Math.floor(voiceElapsedMs / 250) % RECORDING_BARS.length;

  return (
    <AppKeyboardAvoidingView
      testID="social-chat-avoiding"
      style={chatStyles.screen}
    >
      {/* Header gọn kiểu .chat-head */}
      <View testID="chat-head" style={chatStyles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('back')}
          onPress={onBack}
          style={({ pressed }) => [chatStyles.headBackBtn, pressed && chatStyles.pressed]}
        >
          <CuIcon id="back" size={22} color={theme.colors.accent} />
        </Pressable>
        {isGroup ? (
          <View style={chatStyles.headGroupAvatar} accessible={false}>
            <CuIcon id="people" size={18} />
          </View>
        ) : conversation?.peer?.id ? (
          <FriendAvatar kind="user" id={conversation.peer.id} name={title} px={32} />
        ) : (
          <AvatarCircle name={title} />
        )}
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          adjustsFontSizeToFit={Array.from(title.normalize('NFC')).length <= 16}
          minimumFontScale={2 / 3}
          style={chatStyles.headTitle}
        >
          {title}
        </Text>
        <View style={chatStyles.headActions}>
          {conversation && !blocked ? (
            <>
              <Pressable
                testID="chat-call-voice"
                accessibilityRole="button"
                accessibilityLabel={t('chat.callVoice')}
                onPress={() => open(`/goi/moi?cid=${cid}&video=0`)}
                style={({ pressed }) => [chatStyles.headBtn, pressed && chatStyles.pressed]}
              >
                <ChatActionIcon name="phone" size={19} color={theme.colors.accent} />
              </Pressable>
              <Pressable
                testID="chat-call-video"
                accessibilityRole="button"
                accessibilityLabel={t('chat.callVideo')}
                onPress={() => open(`/goi/moi?cid=${cid}&video=1`)}
                style={({ pressed }) => [chatStyles.headBtn, pressed && chatStyles.pressed]}
              >
                <ChatActionIcon name="video" size={20} color={theme.colors.accent} />
              </Pressable>
            </>
          ) : null}
          {isGroup ? (
            <Pressable
              testID="chat-group-info"
              accessibilityRole="button"
              accessibilityLabel={t('group.info')}
              onPress={() => setInfo(true)}
              style={({ pressed }) => [chatStyles.headBtn, pressed && chatStyles.pressed]}
            >
              <ChatActionIcon name="info" size={20} color={theme.colors.accent} />
            </Pressable>
          ) : null}
          {conversation?.kind === 'dm' && conversation.peer ? (
            <Pressable
              testID="chat-safety-menu"
              accessibilityRole="button"
              accessibilityLabel={t('safety.menu')}
              accessibilityState={{ expanded: showSafety }}
              onPress={() => setShowSafety(value => !value)}
              style={({ pressed }) => [chatStyles.headBtn, pressed && chatStyles.pressed]}
            >
              <CuIcon id="dots" size={20} color={theme.colors.accent} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Dải trạng thái kết nối & an toàn */}
      {loaded && connectionLabel ? (
        <View style={chatStyles.strip}>
          <Text accessibilityLiveRegion="polite" style={chatStyles.msgBar}>
            {connectionLabel}
          </Text>
        </View>
      ) : null}

      {error ? (
        <View style={chatStyles.strip}>
          <DetailCard>
            <DetailText>{error}</DetailText>
            <DetailButton label={t('retry')} onPress={() => owner ? setRevision(n => n + 1) : retryOwner()} />
          </DetailCard>
        </View>
      ) : null}

      {showSafety && conversation?.peer ? (
        <GroupSheet
          testID="chat-safety-sheet"
          title={t('safety.menu')}
          subtitle={conversation.peer.displayName}
          onClose={() => setShowSafety(false)}
        >
          <View style={chatStyles.sheetList}>
            <Pressable
              testID="chat-safety-report"
              accessibilityRole="button"
              accessibilityLabel={t('safety.report')}
              onPress={() => {
                setShowSafety(false);
                setReport({ type: 'message', userId: conversation.peer!.id, name: conversation.peer!.displayName });
              }}
              style={({ pressed }) => [chatStyles.sheetRow, pressed && chatStyles.pressed]}
            >
              <View style={chatStyles.sheetTile} accessible={false}>
                <ChatActionIcon name="flag" size={18} color={theme.colors.accent} />
              </View>
              <Text style={chatStyles.sheetRowLabel}>{t('safety.report')}</Text>
            </Pressable>
            <Pressable
              testID="chat-safety-report-profile"
              accessibilityRole="button"
              accessibilityLabel={t('safety.reportProfile')}
              onPress={() => {
                setShowSafety(false);
                setReport({ type: 'profile', userId: conversation.peer!.id, name: conversation.peer!.displayName });
              }}
              style={({ pressed }) => [chatStyles.sheetRow, chatStyles.sheetRowBorder, pressed && chatStyles.pressed]}
            >
              <View style={chatStyles.sheetTile} accessible={false}>
                <ChatActionIcon name="profile" size={18} color={theme.colors.accent} />
              </View>
              <Text style={chatStyles.sheetRowLabel}>{t('safety.reportProfile')}</Text>
            </Pressable>
            <Pressable
              testID="chat-safety-block"
              accessibilityRole="button"
              accessibilityLabel={blocked ? t('safety.unblock') : t('safety.block')}
              accessibilityState={{ disabled: safety.busy }}
              disabled={safety.busy}
              onPress={() => {
                const peer = conversation.peer!;
                if (!blocked) {
                  setShowSafety(false);
                  confirmBlock({ userId: peer.id }, peer.displayName);
                } else {
                  void safety.run(async operationSignal => {
                    const scope = activeScope.current;
                    if (operationSignal.aborted || !isCurrent(scope)) return;
                    const signal = scope.signal;
                    await social.unblockUser(peer.id, signal);
                    if (operationSignal.aborted || !isCurrent(scope)) return;
                    setBlocked(false);
                    setShowSafety(false);
                    setRevision(n => n + 1);
                    return t('safety.unblocked');
                  });
                }
              }}
              style={({ pressed }) => [
                chatStyles.sheetRow,
                chatStyles.sheetRowBorder,
                safety.busy && chatStyles.disabled,
                pressed && !safety.busy && chatStyles.pressed,
              ]}
            >
              <View
                style={[chatStyles.sheetTile, !blocked && chatStyles.sheetTileDanger]}
                accessible={false}
              >
                <ChatActionIcon
                  name="ban"
                  size={18}
                  color={blocked ? theme.colors.accent : theme.colors.danger}
                />
              </View>
              <Text style={[chatStyles.sheetRowLabel, !blocked && chatStyles.sheetDangerLabel]}>
                {blocked ? t('safety.unblock') : t('safety.block')}
              </Text>
            </Pressable>
          </View>
          <QuietButton
            testID="chat-safety-close"
            fullWidth
            label={t('media.close')}
            onPress={() => setShowSafety(false)}
          />
        </GroupSheet>
      ) : null}

      {safety.notice ? (
        <View style={chatStyles.strip}>
          <Text style={chatStyles.msgBar}>{safety.notice}</Text>
        </View>
      ) : null}

      {/* Danh sách tin nhắn */}
      <ScrollView
        ref={scrollRef}
        testID="chat-scroll"
        style={chatStyles.scroll}
        contentContainerStyle={[chatStyles.scrollContent, report && chatStyles.reportContent]}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={handleScroll}
        onLayout={event => {
          scrollMetrics.current.viewH = event.nativeEvent.layout.height;
        }}
        onContentSizeChange={(_w, h) => {
          scrollMetrics.current.contentH = h;
          if (!report && atBottomRef.current && seenRef.current.n > 0) {
            scrollRef.current?.scrollToEnd?.({ animated: false });
          }
        }}
      >
        {report ? (
          <ReportForm
            key={`${report.type}:${report.messageId ?? report.userId}`}
            target={
              report.type === 'profile'
                ? {
                    type: 'profile',
                    reportedUserId: report.userId,
                    conversationId: cid,
                    name: report.name ?? conversation?.peer?.displayName ?? t('chat.title'),
                  }
                : {
                    type: 'message',
                    conversationId: cid,
                    reportedUserId: report.userId,
                    messageId: report.messageId,
                    name: report.name ?? conversation?.peer?.displayName ?? t('chat.title'),
                  }
            }
            onClose={() => setReport(undefined)}
          />
        ) : null}

        {!loaded && !error ? <Text style={chatStyles.loadingText}>{t('loading')}</Text> : null}

        {hasMore ? (
          <View style={chatStyles.loadOlderWrap}>
            <DetailButton
              label={t('chat.loadOlder')}
              disabled={older.busy}
              onPress={() =>
                void older.run(async operationSignal => {
                  const scope = activeScope.current;
                  if (operationSignal.aborted || !isCurrent(scope)) return;
                  const signal = scope.signal;
                  const version = historyRevision.current;
                  const beforeSeq = messages[0]?.seq;
                  if (!beforeSeq) return;
                  const page = await readOwnedMessages(scope, { beforeSeq }, signal);
                  if (operationSignal.aborted || !isCurrent(scope) || historyRevision.current !== version) return;
                  setHasMore(page.hasMore);
                  setMessages(current => mergeMessages(current, page.messages));
                })
              }
            />
          </View>
        ) : null}

        {older.notice ? <Text style={chatStyles.msgBar}>{older.notice}</Text> : null}

        {empty ? (
          <View style={chatStyles.emptyWrap}>
            <Image source={maiArt} style={chatStyles.emptyMascot} resizeMode="contain" accessible={false} />
            <DetailText title>{t('chat.empty')}</DetailText>
          </View>
        ) : null}

        {messages.map(message => {
          if (message.kind === 'system' && message.system) {
            return <SystemLine key={message.id} ev={message.system} names={names} />;
          }
          if (message.blocked) {
            return (
              <View key={message.id} style={chatStyles.removedBox}>
                <Text style={chatStyles.removedText}>{t('chat.blockedMsg')}</Text>
              </View>
            );
          }
          if (message.deleted) {
            return (
              <View
                key={message.id}
                style={[chatStyles.removedBox, message.mine && chatStyles.ownMessage, message.mine && chatStyles.ownRemovedBox]}
              >
                <Text style={chatStyles.removedText}>
                  {t(message.moderated ? 'chat.moderated' : message.mine ? 'chat.recalledMine' : 'chat.recalledTheirs')}
                </Text>
                {message.mine && !message.moderated ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={safety.busy}
                    onPress={() =>
                      void safety.run(async operationSignal => {
                        const scope = activeScope.current;
                        if (operationSignal.aborted || !isCurrent(scope)) return;
                        const signal = scope.signal;
                        await social.restoreMessage(message.id, signal);
                        if (operationSignal.aborted || !isCurrent(scope)) return;
                        const page = await readOwnedMessages(scope, { afterSeq: message.seq - 1, limit: 1 }, signal);
                        if (operationSignal.aborted || !isCurrent(scope)) return;
                        setMessages(current => mergeMessages(current, page.messages));
                      })
                    }
                    style={chatStyles.metaChip}
                  >
                    <Text style={chatStyles.metaChipText}>{t('chat.restore')}</Text>
                  </Pressable>
                ) : null}
              </View>
            );
          }
          return (
            <View key={message.id} style={chatStyles.messageGroup}>
              <View style={[chatStyles.message, message.mine && chatStyles.ownMessage]}>
                {!message.mine && message.sender ? (
                  <Text style={chatStyles.caption}>{message.sender.displayName}</Text>
                ) : null}
                {message.attachment ? (
                  <ChatAttachment
                    key={message.attachment.id}
                    attachment={message.attachment}
                    mine={Boolean(message.mine)}
                  />
                ) : (
                  <View style={[chatStyles.bubble, message.mine && chatStyles.ownBubble]}>
                    <Text style={chatStyles.bubbleText}>
                      {message.body ?? (message.kind === 'image' ? t('list.image') : message.kind === 'voice' ? t('list.voice') : t('chat.attachment'))}
                    </Text>
                  </View>
                )}
                <View style={chatStyles.metaRow}>
                  <Text style={chatStyles.caption}>{formatChatTime(message.createdAt, lang)}</Text>
                  {message.mine ? (
                    <Pressable
                      accessibilityRole="button"
                      disabled={safety.busy}
                      onPress={() =>
                        void safety.run(async operationSignal => {
                          const scope = activeScope.current;
                          if (operationSignal.aborted || !isCurrent(scope)) return;
                          const signal = scope.signal;
                          await social.recallMessage(message.id, signal);
                          if (operationSignal.aborted || !isCurrent(scope)) return;
                          setMessages(current =>
                            current.map(item =>
                              item.id === message.id
                                ? { ...item, body: undefined, attachment: undefined, deleted: true }
                                : item,
                            ),
                          );
                          const page = await readOwnedMessages(scope, { afterSeq: message.seq - 1, limit: 1 }, signal);
                          if (operationSignal.aborted || !isCurrent(scope)) return;
                          setMessages(current => mergeMessages(current, page.messages));
                        })
                      }
                      style={chatStyles.metaChip}
                    >
                      <Text style={chatStyles.metaChipText}>{t('chat.recall')}</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
              {isGroup && lastMine?.id === message.id ? (
                <ReadByButton cid={cid} seq={message.seq} />
              ) : null}
            </View>
          );
        })}

        {pending.map(item => (
          <PendingMessageBubble
            key={item.clientMsgId}
            item={item}
            onResend={resendPending}
            onDiscard={discardPending}
          />
        ))}
      </ScrollView>

      {/* Nút "Có tin mới ↓" */}
      {newBelow ? (
        <View style={chatStyles.belowWrap}>
          <Pressable
            testID="chat-new-below"
            accessibilityRole="button"
            onPress={toBottom}
            style={chatStyles.belowBtn}
          >
            <Text style={chatStyles.belowText}>{t('chat.newBelow')}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* "X đang gõ…" */}
      {trackTyping ? <TypingStrip typingUntil={typingUntil} names={names} /> : null}

      {/* Thanh soạn tin gọn kiểu .chat-composer */}
      {loaded && !blocked && !report ? (
        <View style={chatStyles.composer}>
          {tooLong || mediaNotice ? (
            <View accessibilityRole="alert" style={{ gap: 6 }}>
              <Text style={chatStyles.composerError}>
                {tooLong ? t('chat.bodyTooLong', { n: CHAT_LIMITS.bodyMax }) : mediaNotice}
              </Text>
              {micDenied && !tooLong ? (
                <DetailButton
                  label={t('media.openSettings')}
                  onPress={() => void Linking.openSettings().catch(() => undefined)}
                />
              ) : null}
            </View>
          ) : null}
          {isRecordingOrPreparing ? (
            <View testID="chat-recorder-card" accessibilityLiveRegion="polite" style={chatStyles.recCard}>
              <View style={chatStyles.recTop}>
                <View style={chatStyles.recLabelRow}>
                  <View style={chatStyles.recDotRing} accessible={false}>
                    <View style={chatStyles.recDot} />
                  </View>
                  <Text style={chatStyles.recLabelText}>
                    {t(recordingVoice ? 'media.recordingLabel' : 'media.preparingLabel')}
                  </Text>
                </View>
                <Text testID="chat-recording-timer" style={chatStyles.recTimer}>
                  {voiceTime}
                </Text>
              </View>
              <View style={chatStyles.recWave} accessible={false}>
                {RECORDING_BARS.map((height, idx) => (
                  <View
                    key={idx}
                    style={[
                      chatStyles.recWaveBar,
                      {
                        height,
                        opacity: recordingVoice
                          ? idx <= activeBarIdx
                            ? 0.92
                            : 0.35
                          : 0.25,
                      },
                    ]}
                  />
                ))}
              </View>
              <View style={chatStyles.recActions}>
                <Pressable
                  testID="chat-record-cancel"
                  accessibilityRole="button"
                  accessibilityLabel={t('media.cancel')}
                  onPress={cancelVoiceRecord}
                  style={({ pressed }) => [chatStyles.recCancelBtn, pressed && chatStyles.pressed]}
                >
                  <Text style={chatStyles.recCancelText}>{t('media.cancel')}</Text>
                </Pressable>
                <Pressable
                  testID="chat-record-send"
                  accessibilityRole="button"
                  accessibilityLabel={t('media.send')}
                  accessibilityState={{ disabled: !recordingVoice }}
                  disabled={!recordingVoice}
                  onPress={toggleVoiceRecord}
                  style={({ pressed }) => [
                    chatStyles.recSendBtn,
                    !recordingVoice && chatStyles.disabled,
                    pressed && recordingVoice && chatStyles.pressed,
                  ]}
                >
                  <Text style={chatStyles.recSendText}>{t('media.send')}</Text>
                </Pressable>
              </View>
              {voiceTouch.current ? (
                <Text style={chatStyles.recGesture}>
                  {t(cancellingVoice ? 'media.releaseToCancel' : 'media.releaseToSend')}
                </Text>
              ) : null}
            </View>
          ) : null}
          {attachOpen && !isRecordingOrPreparing ? (
            <View testID="chat-attach-menu" style={chatStyles.attachMenu}>
              <Pressable
                testID="chat-send-image"
                accessibilityRole="button"
                accessibilityLabel={tSocial('media.pickImage')}
                accessibilityState={{ disabled: attachDisabled }}
                disabled={attachDisabled}
                onPress={() => void pickImage()}
                style={({ pressed }) => [
                  chatStyles.attachChip,
                  attachDisabled && chatStyles.disabled,
                  pressed && !attachDisabled && chatStyles.pressed,
                ]}
              >
                <ChatActionIcon name="image" size={18} color={theme.colors.accent} />
                <Text style={chatStyles.attachChipText}>{t('media.photoShort')}</Text>
              </Pressable>
              <Pressable
                testID="chat-send-file"
                accessibilityRole="button"
                accessibilityLabel={tSocial('media.pickFile')}
                accessibilityState={{ disabled: attachDisabled }}
                disabled={attachDisabled}
                onPress={() => void pickVoice()}
                style={({ pressed }) => [
                  chatStyles.attachChip,
                  attachDisabled && chatStyles.disabled,
                  pressed && !attachDisabled && chatStyles.pressed,
                ]}
              >
                <ChatActionIcon name="clip" size={18} color={theme.colors.accent} />
                <Text style={chatStyles.attachChipText}>{t('media.fileShort')}</Text>
              </Pressable>
            </View>
          ) : null}
          {mediaBusy ? <Text style={chatStyles.composerNote}>{tSocial('media.uploading')}</Text> : null}
          <View style={chatStyles.composerRow}>
            <Pressable
              testID="chat-attach-toggle"
              accessibilityRole="button"
              accessibilityLabel={t('media.attach')}
              accessibilityState={{ expanded: attachOpen && !isRecordingOrPreparing, disabled: attachDisabled }}
              disabled={attachDisabled}
              onPress={() => setAttachOpen(openNow => !openNow)}
              style={({ pressed }) => [
                chatStyles.composerIconBtn,
                attachOpen && !isRecordingOrPreparing && chatStyles.composerIconTint,
                attachDisabled && chatStyles.disabled,
                pressed && !attachDisabled && chatStyles.pressed,
              ]}
            >
              <ChatActionIcon
                name="clip"
                size={20}
                color={theme.colors.accent}
              />
            </Pressable>
            <TextInput
              accessibilityLabel={tSocial('chat.compose')}
              placeholder={tSocial('chat.compose')}
              placeholderTextColor={theme.colors.inkMuted}
              value={body}
              onChangeText={updateBody}
              multiline
              maxLength={CHAT_LIMITS.bodyMax + 1}
              editable={!mediaBusy}
              style={chatStyles.composerInput}
            />
            <Pressable
              testID="chat-record-voice"
              accessibilityRole="button"
              accessibilityLabel={
                isRecordingOrPreparing
                  ? tSocial('media.recording', { time: voiceTime })
                  : tSocial('media.hold')
              }
              accessibilityState={{ selected: isRecordingOrPreparing, disabled: mediaBusy }}
              disabled={mediaBusy}
              onTouchStart={startVoiceTouch}
              onTouchMove={moveVoiceTouch}
              onTouchEnd={endVoiceTouch}
              onTouchCancel={() => { if (voiceTouch.current) cancelVoiceRecord(); }}
              // Pressable cũng nhận thao tác kích hoạt từ TalkBack và bàn phím.
              onPress={event => { if (!event?.nativeEvent?.changedTouches?.length) toggleVoiceRecord(); }}
              style={({ pressed }) => [
                chatStyles.composerIconBtn,
                isRecordingOrPreparing && chatStyles.composerIconActive,
                mediaBusy && chatStyles.disabled,
                pressed && chatStyles.pressed,
              ]}
            >
              <ChatActionIcon
                name="mic"
                size={20}
                color={isRecordingOrPreparing ? theme.colors.accentInk : theme.colors.accent}
              />
            </Pressable>
            <Pressable
              testID="chat-send"
              accessibilityRole="button"
              accessibilityLabel={tSocial('chat.send')}
              accessibilityState={{ disabled: !canSend }}
              disabled={!canSend}
              onPress={sendText}
              style={({ pressed }) => [
                chatStyles.composerSendBtn,
                !canSend && chatStyles.composerSendDisabled,
                pressed && canSend && chatStyles.pressed,
              ]}
            >
              <ChatActionIcon
                name="send"
                size={19}
                color={canSend ? theme.colors.accentInk : theme.colors.inkMuted}
              />
            </Pressable>
          </View>
        </View>
      ) : null}
    </AppKeyboardAvoidingView>
  );
}

const chatStyles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: theme.colors.canvas,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.line,
  },
  headBackBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headActions: {
    flexDirection: 'row',
    gap: 8,
    flexShrink: 0,
  },
  headBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headGroupAvatar: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: theme.colors.zoneFriends,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  headTitle: {
    flex: 1,
    minWidth: 0,
    fontFamily: theme.fonts.display,
    fontSize: 18,
    lineHeight: 24,
    includeFontPadding: false,
    color: theme.colors.heading,
  },
  strip: {
    paddingHorizontal: 12,
    paddingTop: 8,
  },
  msgBar: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: theme.colors.surface2,
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.ink,
  },
  sheetList: {
    gap: 0,
  },
  sheetRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 58,
    paddingVertical: 8,
  },
  sheetRowBorder: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
  },
  sheetTile: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  sheetTileDanger: {
    backgroundColor: theme.colors.dangerSoft,
  },
  sheetRowLabel: {
    flex: 1,
    fontFamily: theme.fonts.bodyBold,
    fontSize: 15,
    lineHeight: 21,
    color: theme.colors.ink,
  },
  sheetDangerLabel: {
    color: theme.colors.danger,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 12,
    gap: 12,
    flexGrow: 1,
  },
  reportContent: { paddingTop: 8, gap: 12 },
  loadingText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    color: theme.colors.inkMuted,
    textAlign: 'center',
    paddingVertical: 16,
  },
  loadOlderWrap: {
    alignItems: 'center',
    paddingBottom: 6,
  },
  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 24,
    gap: 8,
  },
  emptyMascot: { width: 120, height: 120 },
  messageGroup: { gap: 4 },
  message: {
    alignSelf: 'flex-start',
    alignItems: 'flex-start',
    maxWidth: '86%',
    gap: 3,
  },
  ownMessage: {
    alignSelf: 'flex-end',
    alignItems: 'flex-end',
  },
  caption: {
    color: theme.colors.inkMuted,
    fontFamily: theme.fonts.body,
    fontSize: 11.5,
    paddingHorizontal: 4,
  },
  bubble: {
    backgroundColor: theme.colors.zoneFriends,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 16,
    borderBottomLeftRadius: 5,
  },
  ownBubble: {
    backgroundColor: theme.colors.zoneTrail,
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 5,
  },
  bubbleText: {
    color: theme.colors.ink,
    fontFamily: theme.fonts.body,
    fontSize: 15,
    lineHeight: 22,
  },
  removedBox: {
    alignSelf: 'flex-start',
    maxWidth: '86%',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: theme.colors.lineStrong,
    borderRadius: 16,
    borderBottomLeftRadius: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 4,
  },
  ownRemovedBox: {
    borderBottomLeftRadius: 16,
    borderBottomRightRadius: 5,
  },
  removedText: {
    fontFamily: theme.fonts.body,
    fontSize: 14,
    fontStyle: 'italic',
    color: theme.colors.inkMuted,
  },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 2,
  },
  metaChip: {
    minHeight: 32,
    justifyContent: 'center',
    paddingHorizontal: 6,
    borderRadius: 8,
  },
  metaChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 12,
    color: theme.colors.accentText,
  },
  belowWrap: {
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 6,
  },
  belowBtn: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 999,
    backgroundColor: theme.colors.accent,
    boxShadow: `0 2px 0 ${theme.colors.btnEdge}`,
  },
  belowText: {
    fontFamily: theme.fonts.display,
    fontSize: 15,
    color: theme.colors.accentInk,
  },
  composer: {
    borderTopWidth: 1,
    borderTopColor: theme.colors.line,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: 12,
    paddingTop: 9,
    paddingBottom: 10,
    gap: 8,
  },
  composerError: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13,
    color: theme.colors.dangerInk,
    paddingHorizontal: 4,
  },
  composerNote: {
    fontFamily: theme.fonts.body,
    fontSize: 13,
    color: theme.colors.inkMuted,
    paddingHorizontal: 4,
  },
  recCard: {
    borderRadius: 17,
    backgroundColor: theme.colors.dangerSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  recTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  recLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexShrink: 1,
  },
  recDotRing: {
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: 'rgba(184, 58, 40, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: theme.colors.danger,
  },
  recLabelText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  recTimer: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    fontVariant: ['tabular-nums'],
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  recWave: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 32,
    gap: 2,
    paddingHorizontal: 2,
  },
  recWaveBar: {
    flex: 1,
    maxWidth: 4,
    borderRadius: 8,
    backgroundColor: theme.colors.danger,
  },
  recActions: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 2,
  },
  recCancelBtn: {
    minHeight: 44,
    minWidth: 80,
    borderRadius: 12,
    paddingHorizontal: 16,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recCancelText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  recSendBtn: {
    minHeight: 44,
    minWidth: 80,
    borderRadius: 12,
    paddingHorizontal: 18,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recSendText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 14,
    color: theme.colors.accentInk,
    includeFontPadding: false,
  },
  recGesture: {
    textAlign: 'center',
    fontFamily: theme.fonts.body,
    fontSize: 12,
    color: theme.colors.dangerInk,
    includeFontPadding: false,
  },
  attachMenu: {
    flexDirection: 'row',
    gap: 8,
  },
  attachChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    backgroundColor: theme.colors.surface2,
  },
  attachChipText: {
    fontFamily: theme.fonts.bodyBold,
    fontSize: 13.5,
    color: theme.colors.ink,
    includeFontPadding: false,
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  composerInput: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    maxHeight: 112,
    borderWidth: 1,
    borderColor: theme.colors.line,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 10,
    backgroundColor: theme.colors.canvas,
    color: theme.colors.ink,
    fontFamily: theme.fonts.body,
    fontSize: 15,
  },
  composerIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  composerIconTint: {
    borderWidth: 1,
    borderColor: theme.colors.accent,
  },
  composerIconActive: {
    backgroundColor: theme.colors.danger,
  },
  composerSendBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: theme.colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  composerSendDisabled: {
    backgroundColor: theme.colors.line,
  },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.8 },
});
