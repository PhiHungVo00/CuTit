import type { WsClientFrame, WsServerFrame } from '@vietlearning/contracts/api';
import { errCode } from '../client/errors';
import type { ChatDraft, ChatOutbox, ChatReceipt, Conversation, ConnState, Message, QueuedChatMessage, SocialClient, SocialRest } from '../client/types';

/** Bản giả điều khiển được cho test (KHÔNG nằm trong bundle: chỉ test import). */
export function fakeClient(over: Partial<SocialRest> = {}, opts: { state?: ConnState } = {}) {
  const sent: WsClientFrame[] = [];
  const frameFns = new Set<(f: WsServerFrame) => void>();
  const stateFns = new Set<(s: ConnState) => void>();
  const realtime = {
    state: (opts.state ?? 'online') as ConnState,
    connect: () => undefined,
    close: () => undefined,
    sendOk: true,
    send(f: WsClientFrame) {
      if (!realtime.sendOk) return false;
      sent.push(f);
      return true;
    },
    on(fn: (f: WsServerFrame) => void) {
      frameFns.add(fn);
      return () => void frameFns.delete(fn);
    },
    onState(fn: (s: ConnState) => void) {
      stateFns.add(fn);
      return () => void stateFns.delete(fn);
    }
  };
  const never = (n: string) => () => Promise.reject(new Error('chưa giả lập ' + n));
  const rest: SocialRest = {
    me: never('me'),
    setHandle: never('setHandle'),
    getConversation: never('getConversation'),
    listConversations: never('listConversations'),
    listMessages: never('listMessages'),
    sendMessage: never('sendMessage'),
    uploadAttachment: never('uploadAttachment'),
    getAttachmentUrl: never('getAttachmentUrl'),
    markRead: async () => undefined,
    recall: async () => undefined,
    restore: async () => undefined,
    listFriendRequests: async () => ({ requests: [] }),
    createFriendRequest: never('createFriendRequest'),
    respondFriendRequest: async () => undefined,
    listFriendSuggestions: async () => ({ suggestions: [] }),
    cancelFriendRequest: async () => undefined,
    personPhoto: async () => null,
    myInvite: async () => ({ code: 'ABCD-EFGH' }),
    inviteSuggestion: async () => ({ status: 'pending' }),
    searchPeople: async () => ({ results: [] }),
    inviteFound: async () => ({ status: 'pending' }),
    getSearchSetting: async () => ({ findableByName: false }),
    setFindableByName: async () => undefined,
    dismissSuggestion: async () => undefined,
    setSuggestible: async () => undefined,
    setDisplayName: async () => undefined,
    acceptInvite: never('acceptInvite'),
    blockUser: async () => undefined,
    report: never('report'),
    listFriends: async () => ({ displayName: 'Minh', friends: [] }),
    createDm: never('createDm'),
    createGroup: never('createGroup'),
    listGroupMembers: async () => ({ members: [], nextCursor: null }),
    addGroupMembers: async () => undefined,
    removeGroupMember: async () => undefined,
    leaveGroup: async () => undefined,
    setGroupTitle: async () => undefined,
    setGroupRole: async () => undefined,
    listGroupReaders: async () => ({ count: 0, readers: [], nextCursor: null }),
    muteConversation: async () => undefined,
    startCall: never('startCall'),
    joinCall: never('joinCall'),
    getIceServers: async () => ({ iceServers: [], relayAvailable: true, ttlSec: 3600 }),
    reportCallStats: async () => undefined,
    leaveCall: async () => undefined,
    declineCall: async () => undefined,
    ...over
  };
  type TestDraft = ChatDraft & QueuedChatMessage;
  const drafts = new Map<string, TestDraft>();
  const changes = new Set<() => void>();
  const receipts = new Set<(receipt: ChatReceipt) => void>();
  const notify = () => changes.forEach((fn) => fn());
  const deliver = async (item: TestDraft) => {
    try {
      const { cid, clientMsgId, kind } = item;
      let result;
      if (kind === 'text') {
        result = await rest.sendMessage(cid, { clientMsgId, kind, body: item.body });
      } else {
        item.attachmentId ??= (await rest.uploadAttachment(cid, item.blob, item.meta)).attachmentId;
        result = await rest.sendMessage(cid, { clientMsgId, kind, attachmentId: item.attachmentId });
      }
      drafts.delete(clientMsgId);
      receipts.forEach((fn) => fn({ ...result, item }));
    } catch (error) {
      item.error = errCode(error);
      if (item.error !== 'chat_rate') item.status = 'failed';
    }
    notify();
  };
  const outbox: ChatOutbox = {
    async enqueue(draft) {
      const item: TestDraft = { ...draft, status: 'pending' };
      drafts.set(item.clientMsgId, item);
      notify();
      void deliver(item);
      return item;
    },
    async retry(id) {
      const item = drafts.get(id);
      if (item?.status !== 'failed') return;
      item.status = 'pending';
      delete item.error;
      notify();
      await deliver(item);
    },
    async discard(id) {
      drafts.delete(id);
      notify();
    },
    pending: (cid) => [...drafts.values()].filter((item) => item.cid === cid).map((item) => ({ ...item })),
    onChange(fn) {
      changes.add(fn);
      return () => { changes.delete(fn); };
    },
    onSent(fn) {
      receipts.add(fn);
      return () => { receipts.delete(fn); };
    }
  };
  const client: SocialClient = { rest, realtime, outbox };
  return {
    client,
    rest,
    sent,
    realtime,
    push: (f: WsServerFrame) => frameFns.forEach((fn) => fn(f)),
    setState: (s: ConnState) => {
      realtime.state = s;
      stateFns.forEach((fn) => fn(s));
    }
  };
}

export const ids = {
  c1: '11111111-1111-4111-8111-111111111111',
  c2: '22222222-2222-4222-8222-222222222222',
  c3: '33333333-3333-4333-8333-333333333333',
  u1: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  u2: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  u3: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  f1: 'f1f1f1f1-f1f1-4f1f-8f1f-f1f1f1f1f1f1',
  f2: 'f2f2f2f2-f2f2-4f2f-8f2f-f2f2f2f2f2f2',
  m: (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
};

export const eligibleMe = {
  handle: 'minh',
  suggestedHandle: null,
  ineligible: null,
  settings: { discoverable: true, showOnline: true, showReadReceipts: true, showPushPreview: false }
} as const;

export const conv = (over: Partial<Conversation> & { id: string }): Conversation => ({
  kind: 'dm',
  title: null,
  peer: { id: ids.u2, displayName: 'Minh' },
  lastSeq: 1,
  unread: 0,
  muted: false,
  ...over
});

export const msg = (seq: number, over: Partial<Message> = {}): Message => ({
  id: ids.m(seq),
  cid: ids.c1,
  seq,
  sender: { id: ids.u2, displayName: 'Minh' },
  kind: 'text',
  body: `tin ${seq}`,
  createdAt: new Date(Date.UTC(2026, 10, 26, 9, seq)).toISOString(),
  mine: false,
  ...over
});
