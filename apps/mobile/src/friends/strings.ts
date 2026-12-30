/**
 * Chuỗi tiếng Việt của tab Bạn bè — sao chép nguyên văn từ:
 * - `apps/mfe-learner/src/settings/i18n.ts`
 * - `apps/mfe-learner/src/friends/i18n.ts`
 */
export const FRIENDS_TEXT = {
  // Khung màn (settings/i18n.ts)
  eyebrow: 'Bảng tin của xóm',
  title: 'Bạn bè',
  rowMessages: 'Tin nhắn',
  rowMessagesDot: 'Có tin nhắn chưa đọc',
  rowFindAndRequests: 'Tìm bạn và lời mời',

  // FriendsPanel (friends/i18n.ts)
  loading: 'Đang tải…',
  working: 'Đang gửi…',
  offline: 'Phần bạn học cần mạng. Hãy thử lại khi có mạng.',
  failed: 'Chưa tải được, hãy thử lại.',
  retry: 'Thử lại',
  youAre: (name: string) => `Bạn là: ${name}`,
  nameSetup: 'Đặt tên hiển thị trong Hồ sơ để mời bạn hoặc nhập mã mời.',
  nameSetupLink: 'Mở Hồ sơ để đặt tên',
  profileEyebrow: 'Hồ sơ bạn bè',
  friendEyebrow: 'Bạn học',
  inviteEyebrow: 'Thư mời',
  inviteTitle: 'Mời bạn học cùng',
  inviteCode: 'Mã mời của bạn',
  inviteExpires: (when: string) => `Hết hạn: ${when}`,
  inviteCreate: 'Tạo mã mời',
  inviteNew: 'Tạo mã mới',
  copy: 'Chép mã',
  copied: '✓ Đã chép',
  acceptLabel: 'Mã mời của bạn bè',
  acceptBtn: 'Kết bạn',
  acceptOk: (name: string) => `✓ Đã kết bạn với ${name}!`,
  full: (n: number) => `Bạn đã có đủ ${n} bạn học.`,
  err: {
    invite_invalid: 'Mã không đúng, đã dùng hoặc đã hết hạn. Hãy xin bạn một mã mới.',
    self_invite: 'Đây là mã của chính bạn — hãy gửi nó cho bạn bè.',
    already_friends: 'Hai bạn đã là bạn học rồi.',
    friend_limit: 'Một trong hai người đã đủ 5 bạn học.',
    display_name_required: 'Hãy đặt tên hiển thị trước.',
    rate: 'Bạn thử hơi nhiều lần. Đợi một phút rồi thử lại nhé.',
    other: 'Chưa làm được, hãy thử lại.',
  },
  empty: 'Chưa có bạn học. Mời một người bạn để cùng đặt mục tiêu tuần!',
  questTitle: (name: string) => `Bạn và ${name}`,
  messageFriend: (name: string) => `Nhắn tin với ${name}`,
  messageShort: 'Nhắn tin',
  questWe: (total: number, goal: number) => `Chúng ta: ${total}/${goal} phút tuần này`,
  questDone: '🎉 Chúng ta đã đạt mục tiêu tuần!',
  questLeft: (n: number) => `Còn ${n} phút nữa là cả hai cùng đạt.`,
  you: 'Bạn',
  mins: (n: number) => `${n} phút`,
  streak: (n: number) => `🔥 ${n} tuần liên tiếp cùng đạt`,
  goalLabel: 'Mục tiêu chung mỗi tuần',
  goalOpt: (n: number) => `${n} phút`,
  remove: 'Hủy kết bạn',
  removeConfirm: (name: string) =>
    `Hủy kết bạn với ${name}? Nhiệm vụ và chuỗi tuần chung sẽ mất.`,
  removeYes: 'Có, hủy kết bạn',
  cancel: 'Thôi',
} as const;

/** Mã lỗi Gateway => câu dễ hiểu (giống `errText` trong `FriendsPanel.tsx`). */
export function formatFriendsError(err: unknown): string {
  const x = err as { kind?: string; code?: string; status?: number } | null;
  if (x?.kind === 'offline' || x?.kind === 'timeout') return FRIENDS_TEXT.offline;
  if (x?.status === 429) return FRIENDS_TEXT.err.rate;
  switch (x?.code) {
    case 'invite_invalid':
      return FRIENDS_TEXT.err.invite_invalid;
    case 'self_invite':
      return FRIENDS_TEXT.err.self_invite;
    case 'already_friends':
      return FRIENDS_TEXT.err.already_friends;
    case 'friend_limit':
      return FRIENDS_TEXT.err.friend_limit;
    case 'display_name_required':
      return FRIENDS_TEXT.err.display_name_required;
    default:
      return FRIENDS_TEXT.err.other;
  }
}
