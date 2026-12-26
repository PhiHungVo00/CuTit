import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, View } from 'react-native';
import { createRealtime } from '@vietlearning/api-client/social';
import { CHAT_LIMITS, REPORT_REASONS, type Conversation, type Message, type ReportCreate } from '@vietlearning/contracts/api/chat-social';
import type { FriendQuest } from '@vietlearning/contracts/api/friends';
import { authErrorMessage, session } from '../auth/session';
import { DetailButton, DetailCard, DetailField, DetailPage, DetailText } from '../more/DetailParts';
import { theme } from '../theme';
import { social, useSocialAction, type SocialProps } from './SocialRoutes';

const conversationTitle = (conversation: Conversation) => conversation.title ?? conversation.peer?.displayName ?? 'Tin nhắn';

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
  const sentReads = useRef(0);
  const draftId = useRef<{ text: string; id: string } | null>(null);
  const send = useSocialAction();
  const older = useSocialAction();
  const safety = useSocialAction();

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
    const realtime = createRealtime({
      build: 1,
      getToken: () => session.getToken(),
      refreshToken: async () => await session.handleUnauthorized() ? session.getToken() : null,
      visibility: {
        isVisible: () => AppState.currentState === 'active',
        subscribe: callback => {
          const sub = AppState.addEventListener('change', state => callback(state === 'active'));
          return () => sub.remove();
        },
      },
    });
    const offState = realtime.onState(state => { if (state === 'online') void load(); });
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
    void load();
    realtime.connect();
    return () => { controller.abort(); offState(); offFrame(); realtime.close(); };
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
    {report && <ReportPanel cid={cid} target={report} onClose={() => setReport(undefined)} />}
    {hasMore && <DetailButton label="Xem tin cũ hơn" disabled={older.busy} onPress={() => void older.run(async signal => {
      const beforeSeq = messages[0]?.seq;
      if (!beforeSeq) return;
      const page = await social.listMessages(cid, { beforeSeq }, signal);
      setHasMore(page.hasMore);
      setMessages(current => mergeMessages(current, page.messages));
    })} />}
    {older.notice && <DetailText>{older.notice}</DetailText>}
    {loaded && !messages.length && <DetailText>Hãy gửi lời chào đầu tiên!</DetailText>}
    {messages.map(message => <View key={message.id} style={{ alignSelf: message.mine ? 'flex-end' : 'flex-start', maxWidth: '95%' }}>
      <DetailCard>
        {!message.mine && message.sender && <DetailText title>{message.sender.displayName}</DetailText>}
        <DetailText>{message.blocked ? 'Tin của người bạn đã chặn' : message.deleted ? 'Tin nhắn đã thu hồi'
          : message.body ?? (message.kind === 'image' ? 'Ảnh đã gửi' : message.kind === 'voice' ? 'Tin nhắn thoại' : 'Hoạt động nhóm')}</DetailText>
        {conversation?.kind === 'group' && !message.mine && message.sender && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <DetailButton label="Báo cáo" onPress={() => setReport({ userId: message.sender!.id, messageId: message.id })} />
          <DetailButton label="Chặn" onPress={() => confirmBlock({ userId: message.sender!.id })} />
        </View>}
      </DetailCard>
    </View>)}
    {loaded && !blocked && <View style={{ gap: 8, padding: 10, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface }}>
      <DetailField accessibilityLabel="Tin nhắn" placeholder="Nhắn gì đó…" value={body} onChangeText={setBody}
        maxLength={CHAT_LIMITS.bodyMax} editable={!send.busy} />
      <DetailButton primary label="Gửi" disabled={send.busy || !body.trim()} onPress={() => void send.run(async signal => {
        const text = body.trim();
        if (draftId.current?.text !== text) {
          const id = globalThis.crypto?.randomUUID?.() ??
            'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
          draftId.current = { text, id };
        }
        await social.sendMessage(cid, { kind: 'text', body: text, clientMsgId: draftId.current.id }, signal);
        draftId.current = null;
        setBody('');
        setRevision(n => n + 1);
      })} />
      {send.notice && <DetailText>{send.notice}</DetailText>}
    </View>}
  </DetailPage>;
}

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
  const [members, setMembers] = useState<Awaited<ReturnType<typeof social.listGroupMembers>>['members']>();
  const manage = useSocialAction();
  const load = useSocialAction();
  const read = () => void load.run(async signal => { setMembers((await social.listGroupMembers(cid, undefined, signal)).members); });
  useEffect(() => { read(); }, [cid]);
  const canEdit = conversation.myRole === 'owner' || conversation.myRole === 'admin';
  return <DetailCard>
    <DetailText title>Thông tin nhóm</DetailText>
    {members?.map(member => <DetailText key={member.id}>{member.displayName}{member.role === 'owner' ? ' · Chủ nhóm' : member.role === 'admin' ? ' · Quản trị viên' : ''}</DetailText>)}
    {load.notice && <><DetailText>{load.notice}</DetailText><DetailButton label="Thử lại" onPress={read} /></>}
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
          setPicked([]); setAdding(false); read();
        })} />
      </>}
    </>}
    {manage.notice && <DetailText>{manage.notice}</DetailText>}
    {conversation.myRole !== 'owner' && <DetailButton label="Rời nhóm" disabled={manage.busy} onPress={() => Alert.alert('Rời nhóm?', undefined, [
      { text: 'Thôi', style: 'cancel' },
      { text: 'Rời nhóm', style: 'destructive', onPress: () => void manage.run(async signal => {
        await social.leaveGroup(cid, undefined, signal); onLeft();
      }) },
    ])} />}
  </DetailCard>;
}
