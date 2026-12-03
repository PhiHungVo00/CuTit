import type { Realtime, SocialRest as ApiSocialRest } from '@vietlearning/api-client/social';
import type { SocialClient, SocialRest } from '@vietlearning/mfe-social';

/**
 * Ánh xạ client có kiểu của api-client sang giao diện mà mfe-social dùng (`mfe-social/src/client/types.ts`).
 * Tách khỏi `client.ts` để test được; không dùng ép kiểu, tsc là chốt kiểm hai giao diện khớp nhau.
 */
export interface AdapterDeps {
  rest: ApiSocialRest;
  realtime: Realtime;
  /** Địa chỉ Gateway: URL tệp đính kèm Gateway trả là đường dẫn tương đối */
  baseUrl: () => string;
  onUserChange: (cb: () => void) => void;
}

export function adaptSocialClient({ rest, realtime, baseUrl, onUserChange }: AdapterDeps): SocialClient {
  const adapted: SocialRest = {
    me: () => rest.getSocialMe(),
    setHandle: (handle) => rest.setHandle(handle),
    declareAge: (year) => rest.declareAge(year),
    listConversations: () => rest.listConversations(),
    listMessages: (cid, q) => rest.listMessages(cid, q),
    sendMessage: (cid, req) => rest.sendMessage(cid, req),
    uploadAttachment: (cid, blob, meta) => rest.uploadAttachment(cid, blob, blob.type.startsWith('image/') ? 'image' : 'voice', undefined, meta),
    getAttachmentUrl: async (id) => {
      const r = await rest.attachmentUrl(id);
      return { ...r, url: r.url.startsWith('/') ? baseUrl() + r.url : r.url };
    },
    markRead: (cid, seq) => rest.markRead(cid, seq),
    recall: (id) => rest.recallMessage(id),
    restore: (id) => rest.restoreMessage(id),
    listFriendRequests: () => rest.listFriendRequests(),
    createFriendRequest: (handle) => rest.sendFriendRequest(handle),
    respondFriendRequest: (id, accept) => (accept ? rest.acceptFriendRequest(id) : rest.declineFriendRequest(id)),
    acceptInvite: async (code) => ({ friend: { displayName: (await rest.acceptInvite(code)).displayName } }),
    blockUser: (userId) => rest.blockUser(userId),
    report: (req) => rest.report(req),
    listFriends: () => rest.listFriends(),
    createDm: (friendshipId) => rest.createDm(friendshipId),
    createGroup: (input) => rest.createGroup(input),
    listGroupMembers: (cid, cursor) => rest.listGroupMembers(cid, cursor),
    addGroupMembers: (cid, ids) => rest.addGroupMembers(cid, ids),
    removeGroupMember: (cid, userId) => rest.removeGroupMember(cid, userId),
    leaveGroup: (cid, successor) => rest.leaveGroup(cid, successor),
    setGroupTitle: (cid, title) => rest.setGroupTitle(cid, title),
    setGroupRole: (cid, userId, role) => rest.setGroupRole(cid, userId, role),
    listGroupReaders: (cid, seq, cursor) => rest.listGroupReaders(cid, seq, cursor),
    muteConversation: (cid, until) => rest.muteConversation(cid, until),
    startCall: (input) => rest.startCall(input),
    joinCall: (callId) => rest.joinCall(callId),
    getIceServers: (callId) => rest.getIceServers(callId),
    leaveCall: (callId) => rest.leaveCall(callId),
    declineCall: (callId) => rest.declineCall(callId),
    reportCallStats: (callId, seconds) => rest.reportCallStats(callId, seconds)
  };
  // Socket đã xác thực bằng người cũ: đăng xuất / đổi tài khoản thì đóng, màn kế tiếp tự nối lại bằng phiên mới
  onUserChange(() => realtime.close());
  return { rest: adapted, realtime };
}
