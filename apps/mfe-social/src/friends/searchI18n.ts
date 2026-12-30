import { defineMessages } from '@vietlearning/state';

/** Chuỗi của phần kết quả tìm bạn và công tắc tìm theo tên: nằm trong chunk lười Search. */
export const { useT } = defineMessages(
  {
    empty: 'Không thấy ai tên này. Người chưa quen chỉ hiện khi họ bật tìm theo tên. Bạn có thể gửi link mời.',
    add: 'Kết bạn',
    working: 'Đang gửi…',
    sent: 'Đã gửi lời mời',
    accepted: 'Đã là bạn',
    friend: 'Bạn bè',
    message: 'Nhắn tin',
    cancel: 'Hủy lời mời',
    accept: 'Chấp nhận',
    mutualOne: '1 bạn chung',
    mutual: '{n} bạn chung',
    mutualName: '{a} là bạn chung',
    mutualTwo: '{a} và {b} là bạn chung',
    mutualMore: '{a} và {n} bạn chung khác',
    group: 'Cùng nhóm {title}',
    'err.offline': 'Bạn đang ngoại tuyến. Hãy thử lại khi có mạng.',
    'err.request_limit': 'Hôm nay bạn đã gửi khá nhiều lời mời. Hãy thử lại vào ngày mai.',
    'err.gone': 'Mục này không còn nữa.',
    'err.other': 'Chưa làm được, hãy thử lại.',
    findable: 'Cho người khác tìm mình theo tên',
    findableHint: 'Ai cũng tìm được bạn bằng tên hiển thị. Dưới 18 tuổi thì nên để tắt.',
    findableFailed: 'Chưa lưu được, hãy thử lại.'
  },
  {
    empty: 'No one found with this name. People you don’t know only appear when they turn on search by name. You can send an invite link.',
    add: 'Add friend',
    working: 'Sending…',
    sent: 'Request sent',
    accepted: 'You are friends',
    friend: 'Friends',
    message: 'Message',
    cancel: 'Cancel request',
    accept: 'Accept',
    mutualOne: '1 mutual friend',
    mutual: '{n} mutual friends',
    mutualName: '{a} is a mutual friend',
    mutualTwo: '{a} and {b} are mutual friends',
    mutualMore: '{a} and {n} other mutual friends',
    group: 'In your group {title}',
    'err.offline': 'You are offline. Try again when you are back online.',
    'err.request_limit': 'You have sent many requests today. Please try again tomorrow.',
    'err.gone': 'This is no longer available.',
    'err.other': 'That did not work. Please try again.',
    findable: 'Let others find me by name',
    findableHint: 'Anyone can find you by your display name. Under 18? It is best to keep this off.',
    findableFailed: 'Could not save. Please try again.'
  }
);
