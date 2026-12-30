/** Điểm vào công khai của mfe-social (Dự án 4): Host chỉ import từ đây (ghép lúc build, nạp lười theo route). */
export { ChatListScreen } from './chat/ConversationList';
export { ChatScreen } from './chat/ConversationScreen';
export { OpenDirectMessageScreen } from './chat/OpenDirectMessageEntry';
export { FindFriendScreen, InviteScreen } from './friends/FriendEntry';
export { FriendDiscovery } from './friends/DiscoveryEntry';
export { CreateGroupScreen } from './groups/CreateGroupEntry';
export { CHAT_UNREAD_EVENT } from './state/useSocial';
export type { SocialClient, SocialRest, SocialRealtime, ChatOutbox, ConnState } from './client/types';
export { CallScreen } from './call/CallScreen';
export type { CallNative, CallSession } from './call/CallScreen';
export { IncomingCall } from './call/IncomingCall';
export { setAvatarLoader } from './avatar';
