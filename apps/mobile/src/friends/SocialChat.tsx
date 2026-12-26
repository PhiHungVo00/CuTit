import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, StyleSheet, Text, View } from 'react-native';
import { createRealtime } from '@vietlearning/api-client/social';
import { CHAT_LIMITS, REPORT_REASONS, type Conversation, type Message, type ReportCreate } from '@vietlearning/contracts/api/chat-social';
import type { FriendQuest } from '@vietlearning/contracts/api/friends';
import { authErrorMessage, session } from '../auth/session';
import { socialMessages } from '../i18n/messages';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import { social, useSocialAction, type SocialProps } from './SocialRoutes';
import { ChatAttachment } from './ChatAttachment';
import {
  cleanupPickedMedia,
  pickChatImage,
  pickChatVoiceFile,
  startChatVoiceRecording,
  stopChatVoiceRecording,
  uploadChatAttachment,
} from './mediaPicker';

const conversationTitle = (conversation: Conversation) => conversation.title ?? conversation.peer?.displayName ?? 'Tin nhắn';
type GroupMember = Awaited<ReturnType<typeof social.listGroupMembers>>['members'][number];

export function InboxPage({ onBack, open }: SocialProps) {
  const [items, setItems] = useState<Conversation[]>();
  const [cursor, setCursor] = useState<string | null>();
  const action = useSocialAction();
  const load = (more?: string) => void action.run(async signal => {
    const page = await social.listConversations({ cursor: more }, signal);
    setItems(items => more ? [...(items ?? []), ...page.conversations.filter(item => !items?.some(old => old.id === item.id))] : page.conversations);
    setCursor(page.nextCursor);
  });
  useEffect(() => { load(); }, []); // Tải khi vào danh sách.
  return <DetailPage title="Tin nhắn" zone="friends" eyebrow="Bạn bè" onBack={onBack}>
    <DetailButton primary label="Tạo nhóm" onPress={() => open('/tin-nhan/moi')} />
    {action.notice && <DetailText>{action.notice}</DetailText>}
    {!items && action.busy && <DetailText>Đang tải…</DetailText>}
    {items?.length === 0 && <DetailText>Chưa có cuộc trò chuyện nào.</DetailText>}
    {items?.map(item => <DetailCard key={item.id}>
      <DetailButton label={`${conversationTitle(item)}${item.unread ? ` · ${item.unread} tin chưa đọc` : ''}`}
        onPress={() => open(`/tin-nhan/${item.id}`)} />
      {item.lastMessage?.preview && <DetailText>{item.lastMessage.preview}</DetailText>}
    </DetailCard>)}
    {cursor && <DetailButton label="Xem thêm" disabled={action.busy} onPress={() => load(cursor)} />}
    <DetailButton label={items ? 'Làm mới' : 'Thử lại'} disabled={action.busy} onPress={() => load()} />
  </DetailPage>;
}

export function OpenDirectPage({ onBack, open, replace, friendshipId }: SocialProps & { friendshipId: string }) {
  const action = useSocialAction();
  const start = () => void action.run(async signal => {
    const conversation = await social.createDm(friendshipId, signal);
    if (!signal.aborted) (replace ?? open)(`/tin-nhan/${conversation.id}`);
  });
  useEffect(() => { start(); }, []); // Chỉ mở một lần theo quan hệ đang xem.
  return <DetailPage title="Tin nhắn" zone="friends" eyebrow="Bạn bè" onBack={onBack}>
    {action.notice ? <DetailCard><DetailText>{action.notice}</DetailText><DetailButton label="Thử lại" onPress={start} /></DetailCard>
      : <DetailText>Đang mở cuộc trò chuyện…</DetailText>}
  </DetailPage>;
}

export function CreateGroupPage({ onBack, open, replace }: SocialProps) {
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const action = useSocialAction();
  return <DetailPage title="Tạo nhóm" zone="friends" eyebrow="Bạn bè" onBack={onBack}>
    <DetailCard>
      <DetailText title>Tên nhóm</DetailText>
      <DetailField accessibilityLabel="Tên nhóm" value={title} onChangeText={setTitle} maxLength={CHAT_LIMITS.groupTitleMax} editable={!action.busy} />
      <DetailText title>Chọn bạn bè</DetailText>
      <FriendPicker picked={picked} setPicked={setPicked} disabled={action.busy} />
      {action.notice && <DetailText>{action.notice}</DetailText>}
      <DetailButton primary label="Tạo nhóm" disabled={action.busy || !title.trim() || !picked.length}
        onPress={() => void action.run(async signal => {
          const memberIds = await resolvePeers(picked, signal);
          const result = await social.createGroup({ title: title.trim(), memberIds }, signal);
          if (!signal.aborted) (replace ?? open)(`/tin-nhan/${result.id}`);
        })} />
    </DetailCard>
  </DetailPage>;
}

async function resolvePeers(friendships: string[], signal: AbortSignal) {
  const ids = [];
  for (const friendship of friendships) {
    const dm = await social.createDm(friendship, signal);
    if (!dm.peer) throw new Error('Thiếu thông tin bạn bè');
    ids.push(dm.peer.id);
  }
  return ids;
}

function FriendPicker({ picked, setPicked, disabled }: {
  picked: string[]; setPicked(items: string[]): void; disabled: boolean;
}) {
  const [friends, setFriends] = useState<FriendQuest[]>();
  const load = useSocialAction();
  const refresh = () => void load.run(async signal => { setFriends((await social.listFriends(undefined, signal)).friends); });
  useEffect(() => { refresh(); }, []); // Danh sách quan hệ lấy từ Gateway.
  if (load.notice) return <><DetailText>{load.notice}</DetailText><DetailButton label="Thử lại" onPress={refresh} /></>;
  if (!friends) return <DetailText>Đang tải…</DetailText>;
  if (!friends.length) return <DetailText>Bạn chưa có bạn bè.</DetailText>;
  return <>{friends.map(friend => <DetailButton key={friend.id} label={friend.displayName} disabled={disabled}
    selected={picked.includes(friend.id)} onPress={() => setPicked(picked.includes(friend.id)
      ? picked.filter(id => id !== friend.id) : [...picked, friend.id])} />)}</>;
}

type Target = { userId: string; messageId?: string };
type ChatProps = SocialProps & { cid: string };

function mergeMessages(current: Message[], incoming: Message[]) {
  const index = new Map(current.map(item => [item.id, item]));
  for (const message of incoming) index.set(message.id, message);
  return [...index.values()].sort((a, b) => a.seq - b.seq);
}

export function ConversationPage({ cid, onBack, open }: ChatProps) {
  const [conversation, setConversation] = useState<Conversation>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState('');
  const [body, setBody] = useState('');
  const [revision, setRevision] = useState(0);
  const [group, setGroup] = useState(false);
  const [report, setReport] = useState<Target>();
  const [blocked, setBlocked] = useState(false);
  const [connection, setConnection] = useState('Đang kết nối…');
  const [recordingVoice, setRecordingVoice] = useState(false);
  const tSocial = socialMessages.useT();
  const sentReads = useRef(0);
  const draftId = useRef<{ text: string; id: string } | null>(null);
  const send = useSocialAction();
  const mediaAction = useSocialAction();
  const older = useSocialAction();
  const safety = useSocialAction();

  const makeMsgId = () =>
    globalThis.crypto?.randomUUID?.() ??
    'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));

  const uploadAndSendMedia = (
    media: 'image' | 'voice',
    file: { uri: string; name: string; type: string; width?: number; height?: number; durationMs?: number; size: number; waveform?: number[] },
    signal: AbortSignal,
  ) =>
    (async () => {
      try {
        const attachmentId = await uploadChatAttachment(cid, file as Parameters<typeof uploadChatAttachment>[1], media, signal);
        await social.sendMessage(cid, { kind: media, attachmentId, clientMsgId: makeMsgId() }, signal);
        setRevision(n => n + 1);
      } finally {
        cleanupPickedMedia(file.uri);
      }
    })();

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let requestNumber = 0;
    const load = async () => {
      const number = ++requestNumber;
      try {
        const [info, page] = await Promise.all([social.getConversation(cid, signal), social.listMessages(cid, {}, signal)]);
        if (signal.aborted || number !== requestNumber) return;
        setConversation(info);
        setMessages(current => mergeMessages(current, page.messages));
        setHasMore(current => loaded ? current : page.hasMore);
        setLoaded(true);
        setError('');
      } catch (err) {
        if (!signal.aborted && number === requestNumber) setError(authErrorMessage(err));
      }
    };
    let owner: string | undefined;
    const realtime = createRealtime({
      build: 1,
      getToken: async () => owner ? session.getAccountToken(owner) : null,
      visibility: {
        isVisible: () => AppState.currentState === 'active',
        subscribe: callback => {
          const sub = AppState.addEventListener('change', state => callback(state === 'active'));
          return () => sub.remove();
        },
      },
    });
    const offState = realtime.onState(state => {
      setConnection(state === 'online' ? '' : state === 'reconnecting' ? 'Đang kết nối lại…' : 'Đang kết nối…');
      if (state === 'online') void load();
    });
    const offFrame = realtime.on(frame => {
      if (signal.aborted) return;
      if (frame.t === 'msg' && frame.message.cid === cid) setMessages(current => mergeMessages(current, [frame.message]));
      if (frame.t === 'restore' && frame.message.cid === cid) setMessages(current => mergeMessages(current, [frame.message]));
      if (frame.t === 'recall' && frame.cid === cid) {
        setMessages(current => current.map(message => message.id === frame.messageId
          ? { ...message, body: undefined, attachment: undefined, deleted: true } : message));
      }
      if ((frame.t === 'member' || frame.t === 'conv') && frame.cid === cid) void load();
    });
    const offUser = session.onUserChange(() => { controller.abort(); realtime.close(); });
    void session.info().then(user => {
      if (signal.aborted || user?.kind !== 'account') return;
      owner = user.userId;
      void load();
      realtime.connect();
    }).catch(err => { if (!signal.aborted) setError(authErrorMessage(err)); });
    return () => { controller.abort(); offUser(); offState(); offFrame(); realtime.close(); };
  }, [cid, revision]);

  const lastSeq = messages.at(-1)?.seq ?? 0;
  useEffect(() => {
    if (!lastSeq || sentReads.current >= lastSeq) return;
    const controller = new AbortController();
    void social.markRead(cid, lastSeq, controller.signal).then(() => {
      if (!controller.signal.aborted) sentReads.current = Math.max(lastSeq, sentReads.current);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [cid, lastSeq]);

  const confirmBlock = (target: Target) => Alert.alert('Chặn người này?', 'Bạn sẽ không còn nhận được tin nhắn từ người này.', [
    { text: 'Thôi', style: 'cancel' },
    { text: 'Chặn', style: 'destructive', onPress: () => void safety.run(async signal => {
      await social.blockUser(target.userId, signal);
      if (conversation?.peer?.id === target.userId) setBlocked(true);
      setMessages(current => current.map(message => message.sender?.id === target.userId
        ? { ...message, sender: undefined, body: undefined, attachment: undefined, blocked: true } : message));
      return 'Đã chặn.';
    }) },
  ]);

  return <DetailPage title={conversation ? conversationTitle(conversation) : 'Tin nhắn'} zone="friends" eyebrow="Bạn bè" onBack={onBack}>
    {error && <DetailCard><DetailText>{error}</DetailText><DetailButton label="Thử lại" onPress={() => setRevision(n => n + 1)} /></DetailCard>}
    {!loaded && !error && <DetailText>Đang tải…</DetailText>}
    {loaded && connection && <DetailText>{connection}</DetailText>}
    {conversation && !blocked && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <DetailButton label="Gọi thoại" onPress={() => open(`/goi/moi?cid=${cid}&video=0`)} />
      <DetailButton label="Gọi video" onPress={() => open(`/goi/moi?cid=${cid}&video=1`)} />
    </View>}
    {conversation?.kind === 'group' && <DetailButton label="Thông tin nhóm" onPress={() => setGroup(value => !value)} />}
    {group && conversation && <GroupPanel conversation={conversation} onChanged={() => setRevision(n => n + 1)} onLeft={() => open('/tin-nhan')} />}
    {conversation?.peer && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      <DetailButton label="Báo cáo" onPress={() => setReport({ userId: conversation.peer!.id })} />
      <DetailButton label={blocked ? 'Bỏ chặn' : 'Chặn'} disabled={safety.busy} onPress={() => {
        const peer = conversation.peer!;
        if (!blocked) confirmBlock({ userId: peer.id });
        else void safety.run(async signal => {
          await social.unblockUser(peer.id, signal); setBlocked(false); setRevision(n => n + 1); return 'Đã bỏ chặn.';
        });
      }} />
    </View>}
    {safety.notice && <DetailText>{safety.notice}</DetailText>}
    {report && <ReportPanel key={report.messageId ?? report.userId} cid={cid} target={report} onClose={() => setReport(undefined)} />}
    {hasMore && <DetailButton label="Xem tin cũ hơn" disabled={older.busy} onPress={() => void older.run(async signal => {
      const beforeSeq = messages[0]?.seq;
      if (!beforeSeq) return;
      const page = await social.listMessages(cid, { beforeSeq }, signal);
      setHasMore(page.hasMore);
      setMessages(current => mergeMessages(current, page.messages));
    })} />}
    {older.notice && <DetailText>{older.notice}</DetailText>}
    {loaded && !messages.length && <DetailText>Hãy gửi lời chào đầu tiên!</DetailText>}
    {messages.map(message => <View key={message.id} style={[chatStyles.message, message.mine && chatStyles.ownMessage]}>
        {!message.mine && message.sender && !message.deleted && <Text style={chatStyles.caption}>{message.sender.displayName}</Text>}
        {message.attachment && !message.deleted && !message.blocked
          ? <ChatAttachment key={message.attachment.id} attachment={message.attachment} />
          : <Text style={[chatStyles.bubble, message.mine && chatStyles.ownBubble, (message.deleted || message.blocked) && chatStyles.removed]}>
          {message.blocked ? 'Tin của người bạn đã chặn' : message.deleted ? 'Tin nhắn đã thu hồi'
            : message.body ?? (message.kind === 'image' ? 'Ảnh đã gửi' : message.kind === 'voice' ? 'Tin nhắn thoại' : 'Hoạt động nhóm')}
        </Text>}
        <Text style={chatStyles.caption}>{new Date(message.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}</Text>
        {message.mine && message.kind !== 'system' && !message.blocked && <DetailButton
          label={message.deleted ? 'Hoàn tác' : 'Thu hồi'} disabled={safety.busy}
          onPress={() => void safety.run(async signal => {
            await (message.deleted ? social.restoreMessage(message.id, signal) : social.recallMessage(message.id, signal));
            if (!message.deleted) setMessages(current => current.map(item => item.id === message.id
              ? { ...item, body: undefined, attachment: undefined, deleted: true } : item));
            const page = await social.listMessages(cid, { afterSeq: message.seq - 1, limit: 1 }, signal);
            setMessages(current => mergeMessages(current, page.messages));
          })} />}
        {!message.mine && !message.deleted && message.sender && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <DetailButton label="Báo cáo" onPress={() => setReport({ userId: message.sender!.id, messageId: message.id })} />
          {conversation?.kind === 'group' && <DetailButton label="Chặn" onPress={() => confirmBlock({ userId: message.sender!.id })} />}
        </View>}
    </View>)}
    {loaded && !blocked && <View style={{ gap: 8, padding: 10, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface }}>
      <DetailField accessibilityLabel="Tin nhắn" placeholder={tSocial('chat.compose')} value={body} onChangeText={setBody}
        maxLength={CHAT_LIMITS.bodyMax} editable={!send.busy && !mediaAction.busy} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <DetailButton testID="chat-send-image" label={tSocial('media.pickImage')} disabled={send.busy || mediaAction.busy || recordingVoice}
          onPress={() => void mediaAction.run(async signal => {
            const picked = await pickChatImage();
            if (!picked || signal.aborted) return;
            await uploadAndSendMedia('image', picked, signal);
          }, err => (err as { code?: string } | null)?.code === 'storage_full'
            ? tSocial('media.storageFull')
            : tSocial('media.imageFail'))} />
        <DetailButton testID="chat-send-file" label={tSocial('media.pickFile')} disabled={send.busy || mediaAction.busy || recordingVoice}
          onPress={() => void mediaAction.run(async signal => {
            const picked = await pickChatVoiceFile();
            if (!picked || signal.aborted) return;
            await uploadAndSendMedia('voice', picked, signal);
          }, err => (err as { code?: string } | null)?.code === 'storage_full'
            ? tSocial('media.storageFull')
            : tSocial('media.badFile'))} />
        <DetailButton testID="chat-record-voice"
          label={recordingVoice ? tSocial('media.recording') : tSocial('media.hold')}
          selected={recordingVoice}
          disabled={send.busy || mediaAction.busy}
          onPress={() => {
            if (!recordingVoice) {
              void startChatVoiceRecording()
                .then(() => setRecordingVoice(true))
                .catch(err => {
                  const denied = err instanceof Error && err.message === 'mic-permission-denied';
                  Alert.alert(tSocial('media.hold'), denied ? 'Chưa có quyền dùng micro.' : tSocial('media.badFile'));
                });
            } else {
              setRecordingVoice(false);
              void mediaAction.run(async signal => {
                const recorded = await stopChatVoiceRecording(false);
                if (!recorded || signal.aborted) return;
                await uploadAndSendMedia('voice', recorded, signal);
              }, err => (err as { code?: string } | null)?.code === 'storage_full'
                ? tSocial('media.storageFull')
                : tSocial('media.badFile'));
            }
          }} />
        <DetailButton primary label={tSocial('chat.send')} disabled={send.busy || mediaAction.busy || !body.trim()} onPress={() => void send.run(async signal => {
          const text = body.trim();
          if (draftId.current?.text !== text) {
            draftId.current = { text, id: makeMsgId() };
          }
          await social.sendMessage(cid, { kind: 'text', body: text, clientMsgId: draftId.current.id }, signal);
          draftId.current = null;
          setBody('');
          setRevision(n => n + 1);
        })} />
      </View>
      {mediaAction.busy && <DetailText>{tSocial('media.uploading')}</DetailText>}
      {(send.notice || mediaAction.notice) && <DetailText>{send.notice || mediaAction.notice}</DetailText>}
    </View>}
  </DetailPage>;
}

const chatStyles = StyleSheet.create({
  message: { alignSelf: 'flex-start', alignItems: 'flex-start', maxWidth: '82%', gap: 4 },
  ownMessage: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  caption: { color: theme.colors.inkMuted, fontFamily: theme.fonts.body, fontSize: 12, paddingHorizontal: 4 },
  bubble: { backgroundColor: theme.colors.surface, borderColor: theme.colors.line, borderWidth: 1,
    paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, color: theme.colors.ink,
    fontFamily: theme.fonts.body, fontSize: 14, lineHeight: 21 },
  ownBubble: { backgroundColor: theme.colors.zoneTrail },
  removed: { borderStyle: 'dashed', color: theme.colors.inkMuted, backgroundColor: theme.colors.canvas },
});

const reasons: Record<ReportCreate['reason'], string> = {
  spam: 'Tin rác', harassment: 'Quấy rối', sexual: 'Nội dung tình dục',
  minor_safety: 'An toàn trẻ em', scam: 'Lừa đảo', other: 'Khác',
};

function ReportPanel({ cid, target, onClose }: { cid: string; target: Target; onClose(): void }) {
  const [reason, setReason] = useState<ReportCreate['reason']>();
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false);
  const action = useSocialAction();
  return <DetailCard>
    <DetailText title>Báo cáo</DetailText>
    {!done && <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {REPORT_REASONS.map(value => <DetailButton key={value} label={reasons[value]} selected={value === reason} onPress={() => setReason(value)} />)}
      </View>
      <DetailField accessibilityLabel="Ghi chú thêm (không bắt buộc)" placeholder="Ghi chú thêm (không bắt buộc)"
        value={note} onChangeText={setNote} maxLength={CHAT_LIMITS.reportNoteMax} editable={!action.busy} />
      <DetailButton primary label="Gửi báo cáo" disabled={!reason || action.busy} onPress={() => void action.run(async signal => {
        if (!reason) return;
        await social.report({ conversationId: cid, reportedUserId: target.userId, messageId: target.messageId, reason, note }, signal);
        setDone(true);
        return 'Cảm ơn bạn. Chúng mình sẽ xem xét báo cáo này.';
      })} />
    </>}
    {action.notice && <DetailText>{action.notice}</DetailText>}
    <DetailButton label={done ? 'Đóng' : 'Thôi'} onPress={onClose} />
  </DetailCard>;
}

function GroupPanel({ conversation, onChanged, onLeft }: { conversation: Conversation; onChanged(): void; onLeft(): void }) {
  const cid = conversation.id;
  const [title, setTitle] = useState(conversation.title ?? '');
  const [picked, setPicked] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [members, setMembers] = useState<GroupMember[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [successor, setSuccessor] = useState<string>();
  const [leaving, setLeaving] = useState(false);
  const [muted, setMuted] = useState(conversation.muted);
  const manage = useSocialAction();
  const load = useSocialAction();
  const read = (after?: string) => void load.run(async signal => {
    const page = await social.listGroupMembers(cid, after, signal);
    setMembers(current => after ? [...current, ...page.members.filter(member => !current.some(old => old.id === member.id))] : page.members);
    setCursor(page.nextCursor);
  });
  useEffect(() => { read(); }, [cid]);
  const canEdit = conversation.myRole === 'owner' || conversation.myRole === 'admin';
  const owner = conversation.myRole === 'owner';
  const changed = () => { read(); onChanged(); };
  return <DetailCard>
    <DetailText title>Thông tin nhóm</DetailText>
    {members.map(member => <View key={member.id} style={{ gap: 6 }}>
      <DetailText>{member.displayName}{member.role === 'owner' ? ' · Chủ nhóm' : member.role === 'admin' ? ' · Quản trị viên' : ''}</DetailText>
      {owner && member.role !== 'owner' && <DetailButton label={member.role === 'admin' ? 'Đổi thành thành viên' : 'Đặt làm quản trị viên'}
        disabled={manage.busy} onPress={() => void manage.run(async signal => {
          const role = member.role === 'admin' ? 'member' : 'admin';
          await social.setGroupRole(cid, member.id, role, signal);
          setMembers(current => current.map(item => item.id === member.id ? { ...item, role } : item));
        })} />}
      {canEdit && (member.role === 'member' || (owner && member.role === 'admin')) && <DetailButton label="Xóa khỏi nhóm"
        disabled={manage.busy} onPress={() => Alert.alert(`Xóa ${member.displayName} khỏi nhóm?`, undefined, [
          { text: 'Thôi', style: 'cancel' },
          { text: 'Xóa', style: 'destructive', onPress: () => void manage.run(async signal => {
            await social.removeGroupMember(cid, member.id, signal);
            setMembers(current => current.filter(item => item.id !== member.id));
            if (successor === member.id) setSuccessor(undefined);
            onChanged();
          }) },
        ])} />}
    </View>)}
    {load.notice && <><DetailText>{load.notice}</DetailText><DetailButton label="Thử lại" onPress={() => read()} /></>}
    {cursor && <DetailButton label="Xem thêm thành viên" disabled={load.busy} onPress={() => read(cursor)} />}
    {canEdit && <>
      <DetailField accessibilityLabel="Tên nhóm" value={title} onChangeText={setTitle} maxLength={CHAT_LIMITS.groupTitleMax} />
      <DetailButton label="Lưu tên nhóm" disabled={manage.busy || !title.trim() || title.trim() === conversation.title} onPress={() => void manage.run(async signal => {
        await social.setGroupTitle(cid, title.trim(), signal); onChanged();
      })} />
      <DetailButton label="Thêm thành viên" onPress={() => setAdding(value => !value)} />
      {adding && <>
        <FriendPicker picked={picked} setPicked={setPicked} disabled={manage.busy} />
        <DetailButton primary label="Thêm" disabled={manage.busy || !picked.length} onPress={() => void manage.run(async signal => {
          await social.addGroupMembers(cid, await resolvePeers(picked, signal), signal);
          setPicked([]); setAdding(false); changed();
        })} />
      </>}
    </>}
    {manage.notice && <DetailText>{manage.notice}</DetailText>}
    <DetailButton label={muted ? 'Bật thông báo' : 'Tắt thông báo'} disabled={manage.busy} onPress={() => void manage.run(async signal => {
      await social.muteConversation(cid, muted ? null : new Date(Date.now() + 100 * 365 * 86400000).toISOString(), signal);
      setMuted(!muted);
    })} />
    {leaving ? <>
      {owner && <><DetailText>Chọn người tiếp quản nhóm trước khi rời.</DetailText>
        {members.filter(member => member.role !== 'owner').map(member => <DetailButton key={member.id}
          label={member.displayName} selected={successor === member.id} onPress={() => setSuccessor(member.id)} />)}
      </>}
      <DetailButton label="Xác nhận rời nhóm" disabled={manage.busy || (owner && !successor)}
        onPress={() => void manage.run(async signal => { await social.leaveGroup(cid, successor, signal); onLeft(); })} />
      <DetailButton label="Thôi" onPress={() => setLeaving(false)} />
    </> : <DetailButton label="Rời nhóm" onPress={() => setLeaving(true)} />}
  </DetailCard>;
}
