import type {
  CallJoinInfo,
  CallParticipant,
  CallStart,
  Conversation,
  FriendRequest,
  Message,
  MessagePage,
  ReportCreate,
  SendMessageRequest,
  SocialSettings,
  WsClientFrame,
  WsServerFrame
} from '@vietlearning/contracts/api';
import type { FriendSuggestion } from '@vietlearning/contracts/api/friend-suggestions';
import type { FriendSearchResult } from '@vietlearning/contracts/api/friend-search';

/**
 * Giao diện client mà mfe-social dùng (Dự án 4, Task 7). Chỉ `import type` từ contracts => không kéo zod vào chunk chat.
 *
 * Lỗi: mọi hàm reject bằng đối tượng có `status?` (HTTP) và `code?` (mã lỗi Gateway, vd. 'handle_not_found');
 * lỗi mạng có `kind: 'offline'` (khớp GatewayRequestError của api-client).
 */
/** Khớp SocialMeSchema (contracts/api/chat-social.ts; contracts chưa export kiểu này) */
export interface SocialMe {
  chatAvailable?: boolean;
  handle: string | null;
  suggestedHandle: string | null;
  ineligible: 'guest' | 'pending_deletion' | 'minor' | 'age_unknown' | 'no_handle' | 'restricted' | null;
  settings: SocialSettings;
}

/** Phần `meta` kèm tệp tải lên (Gateway đã kiểm: durationMs ≤ 120000, waveform ≤ 64 số, cạnh ≤ 1280) */
export interface AttachmentMeta {
  durationMs?: number;
  waveform?: number[];
  width?: number;
  height?: number;
}

export type SentFriendRequest = { status: 'pending' | 'accepted'; requestId?: string };

export interface SocialRest {
  me(): Promise<SocialMe>;
  setHandle(handle: string): Promise<{ handle: string }>;
  getConversation(cid: string, signal?: AbortSignal): Promise<Conversation>;
  listConversations(): Promise<{ conversations: Conversation[]; nextCursor: string | null }>;
  listMessages(cid: string, q?: { beforeSeq?: number; afterSeq?: number; limit?: number }): Promise<MessagePage>;
  sendMessage(cid: string, req: SendMessageRequest): Promise<{ id: string; seq: number; createdAt: string; duplicate?: boolean }>;
  /** Tải tệp đã chuẩn bị (ảnh WebP / giọng nói) lên cuộc trò chuyện; trả id để gắn vào tin. Task 8 (Gateway). */
  uploadAttachment(cid: string, blob: Blob, meta?: AttachmentMeta): Promise<{ attachmentId: string }>;
  /** URL ký có hạn (5 phút) để xem/nghe tệp; chỉ thành viên cuộc trò chuyện xin được. */
  getAttachmentUrl(id: string): Promise<{ url: string; expiresAt: string }>;
  markRead(cid: string, seq: number): Promise<void>;
  recall(messageId: string): Promise<void>;
  restore(messageId: string): Promise<void>;
  listFriendRequests(): Promise<{ requests: FriendRequest[] }>;
  /** `accepted` = bên kia cũng đang mời mình nên thành bạn ngay; `requestId` để hủy (Gateway cũ không trả) */
  createFriendRequest(handle: string): Promise<SentFriendRequest>;
  /** Chấp nhận thì trả id quan hệ bạn bè, đủ để mở cuộc trò chuyện ngay */
  respondFriendRequest(id: string, accept: boolean): Promise<string | undefined>;
  /** Rút lại lời mời mình vừa gửi */
  cancelFriendRequest(id: string): Promise<void>;
  /** Ảnh cạnh một lời mời hoặc gợi ý; null = không có. Phía gọi thu hồi blob URL. */
  personPhoto(of: { kind: 'request' | 'suggestion'; id: string }, signal: AbortSignal): Promise<string | null>;
  listFriendSuggestions(): Promise<{ suggestions: FriendSuggestion[] }>;
  inviteSuggestion(id: string): Promise<SentFriendRequest>;
  searchPeople(q: string, signal?: AbortSignal): Promise<{ results: FriendSearchResult[] }>;
  inviteFound(id: string, q: string): Promise<SentFriendRequest>;
  getSearchSetting(): Promise<{ findableByName: boolean }>;
  setFindableByName(on: boolean): Promise<void>;
  dismissSuggestion(id: string): Promise<void>;
  /** Cho người khác thấy mình trong Gợi ý */
  setSuggestible(on: boolean): Promise<void>;
  setDisplayName(name: string): Promise<void>;
  /** Mã mời đang dùng được của mình, chưa có thì tạo. Không tạo mới khi đang có, vì link đã gửi đi sẽ hỏng. */
  myInvite(): Promise<{ code: string }>;
  /** Mã mời (luồng hiện có): kết bạn ngay. Dùng được cả với khách. */
  acceptInvite(code: string): Promise<{ friend: { displayName: string } }>;
  blockUser(userId: string): Promise<void>;
  report(req: ReportCreate): Promise<{ id: string }>;
  // ----- nhóm học (Task 14) -----
  /** Bạn bè (id = id QUAN HỆ bạn bè, không phải id người dùng; xem `createDm`). */
  listFriends(): Promise<{ displayName: string | null; friends: { id: string; displayName: string }[] }>;
  /** Tạo/lấy cuộc trò chuyện 1-1 theo quan hệ bạn bè; trả `peer.id` = id người dùng, cần để thêm vào nhóm. */
  createDm(friendshipId: string): Promise<Conversation>;
  createGroup(input: { title: string; memberIds: string[] }): Promise<Conversation>;
  listGroupMembers(cid: string, cursor?: string): Promise<{ members: GroupMember[]; nextCursor: string | null }>;
  addGroupMembers(cid: string, memberIds: string[]): Promise<void>;
  removeGroupMember(cid: string, userId: string): Promise<void>;
  leaveGroup(cid: string, successorId?: string): Promise<void>;
  setGroupTitle(cid: string, title: string): Promise<void>;
  setGroupRole(cid: string, userId: string, role: 'admin' | 'member'): Promise<void>;
  listGroupReaders(cid: string, seq: number, cursor?: string): Promise<{ count: number; readers: { id: string; displayName: string }[]; nextCursor: string | null }>;
  muteConversation(cid: string, mutedUntil: string | null): Promise<void>;
  // ----- cuộc gọi (Task 15; Gateway: Task 13). Báo hiệu SDP/ICE đi qua `realtime.send`, không qua REST. -----
  startCall(input: CallStart): Promise<{ callId: string; join: CallJoinInfo }>;
  joinCall(callId: string): Promise<{ join: CallJoinInfo; participants: CallParticipant[] }>;
  /** Máy chủ ICE ngắn hạn (TTL ~1 giờ). `relayAvailable=false`: hết ngân sách TURN, vẫn thử P2P */
  getIceServers(callId: string): Promise<{ iceServers: IceServer[]; relayAvailable: boolean; ttlSec: number }>;
  /** Đường dự phòng REST khi `realtime.send` thất bại (mất mạng lúc gác máy); idempotent */
  leaveCall(callId: string): Promise<void>;
  declineCall(callId: string): Promise<void>;
  /** `relaySeconds` = TỔNG cộng dồn số giây đi qua relay */
  reportCallStats(callId: string, relaySeconds: number): Promise<void>;
}

export type IceServer = { urls: string | string[]; username?: string; credential?: string };

export interface GroupMember {
  id: string;
  displayName: string;
  role: 'owner' | 'admin' | 'member';
  joinedAt: string;
}

export type ConnState = 'idle' | 'connecting' | 'online' | 'reconnecting';

export interface SocialRealtime {
  readonly state: ConnState;
  connect(): void;
  close(): void;
  on(fn: (f: WsServerFrame) => void): () => void;
  /** Gửi khung lên máy chủ (false = chưa gửi được vì mất kết nối) */
  send(frame: WsClientFrame): boolean;
  /** Giữ kết nối khi app ra nền (suốt cuộc gọi); trả hàm nhả */
  holdBackground?(): () => void;
  onState(fn: (s: ConnState) => void): () => void;
}

export type ChatDraft = { cid: string; clientMsgId: string } & (
  | { kind: 'text'; body: string }
  | { kind: 'image' | 'voice'; blob: Blob; meta: AttachmentMeta }
);

export interface QueuedChatMessage {
  cid: string;
  clientMsgId: string;
  kind: 'text' | 'image' | 'voice';
  body?: string;
  meta?: AttachmentMeta;
  attachmentId?: string;
  status: 'pending' | 'failed';
  error?: string;
  unsaved?: boolean;
}

export interface ChatReceipt {
  item: QueuedChatMessage;
  id: string;
  seq: number;
  createdAt: string;
  duplicate?: boolean;
}

/** Một hàng đợi do Host sở hữu theo tài khoản, dùng chung giữa các màn chat. */
export interface ChatOutbox {
  enqueue(input: ChatDraft): Promise<QueuedChatMessage>;
  retry(id: string): Promise<void>;
  discard(id: string): Promise<void>;
  pending(cid: string): QueuedChatMessage[];
  onChange(cb: () => void): () => void;
  onSent(cb: (receipt: ChatReceipt) => void): () => void;
}

export interface SocialClient {
  rest: SocialRest;
  realtime: SocialRealtime;
  outbox: ChatOutbox;
}

export type MessageAttachment = NonNullable<Message['attachment']>;
export type { Conversation, Message, CallJoinInfo, CallParticipant };
