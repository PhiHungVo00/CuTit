import { defineMessages } from '@vietlearning/state';

/**
 * Chuỗi giao diện bạn học (GĐ4c) — tách khỏi src/i18n.ts để nằm trong chunk lười của FriendsPanel,
 * không làm nặng màn Tiến độ. Song ngữ vi + en.
 */
export const { useT } = defineMessages(
  {
    loading: 'Đang tải…',
    offline: 'Phần bạn học cần mạng. Hãy thử lại khi có mạng.',
    failed: 'Chưa tải được, hãy thử lại.',
    retry: 'Thử lại',
    nameSetup: 'Đặt tên hiển thị trong Hồ sơ để mời bạn hoặc nhập mã mời.',
    nameSetupLink: 'Mở Hồ sơ để đặt tên',
    'err.rate': 'Bạn thử hơi nhiều lần. Đợi một phút rồi thử lại nhé.',
    'err.other': 'Chưa làm được, hãy thử lại.',
    friends: 'Bạn bè · {n}',
    filter: 'Tìm trong bạn bè',
    filterNone: 'Không có bạn nào tên như vậy.',
    all: 'Xem tất cả ({n})',
    options: 'Tùy chọn với {name}',
    empty: 'Chưa có bạn học. Rủ một người học cùng cho vui nhé!',
    acceptOk: '✓ Đã kết bạn với {name}!',
    questTitle: 'Bạn và {name}',
    messageFriend: 'Nhắn tin với {name}',
    questWe: 'Chúng ta: {total}/{goal} phút tuần này'
  },
  {
    loading: 'Loading…',
    offline: 'Study buddies need the internet. Please try again when you are online.',
    failed: 'Couldn’t load, please try again.',
    retry: 'Try again',
    nameSetup: 'Set your display name in Profile to invite friends or enter an invite code.',
    nameSetupLink: 'Open Profile to set a name',
    'err.rate': 'Too many tries. Wait a minute and try again.',
    'err.other': 'That didn’t work, please try again.',
    friends: 'Friends · {n}',
    filter: 'Search your friends',
    filterNone: 'No friend with that name.',
    all: 'See all ({n})',
    options: 'Options for {name}',
    empty: 'No study buddies yet. Learning is more fun together!',
    acceptOk: '✓ You and {name} are now study buddies!',
    questTitle: 'You and {name}',
    messageFriend: 'Message {name}',
    questWe: 'Together: {total}/{goal} minutes this week'
  }
);
