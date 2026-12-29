import { defineMessages } from '@vietlearning/state';

/**
 * Chuỗi của màn Thêm bạn và Nhập mã mời: nằm trong chunk lười của hai màn đó, không làm nặng lần mở Tin nhắn đầu.
 * Tiêu đề (`find.title`, `invite.title`) ở `../i18n` vì vỏ chờ tải cũng dùng.
 */
export const { useT } = defineMessages(
  {
    'find.label': 'Tên bạn (handle)',
    'find.hint': 'Nhập đúng tên, không có khoảng trắng. Tên dùng để tìm bạn, không hiện email hay số điện thoại.',
    'find.submit': 'Gửi lời mời',
    'find.sending': 'Đang gửi…',
    'find.sent': 'Đã gửi lời mời. Khi bạn ấy chấp nhận, hai bạn nhắn tin được ngay.',
    'find.matched': 'Bạn ấy cũng vừa mời bạn. Hai bạn đã là bạn rồi!',
    'find.mine': 'Tên bạn bè của bạn là {handle}. Gửi tên này để bạn bè mời bạn.',
    'find.badHandle': 'Tên chưa hợp lệ: 3–24 ký tự gồm chữ thường, số, dấu chấm hoặc gạch dưới.',
    'find.err.handle_not_found': 'Không tìm thấy người này. Kiểm tra lại tên bạn.',
    'find.err.request_limit': 'Hôm nay bạn đã gửi khá nhiều lời mời. Hãy thử lại vào ngày mai.',
    'find.err.already_friends': 'Hai bạn đã là bạn rồi.',
    'find.err.other': 'Chưa gửi được lời mời, hãy thử lại.',
    'find.orCode': 'Có mã mời?',
    'find.enterCode': 'Nhập mã mời',
    'invite.label': 'Mã mời của bạn bè',
    'invite.hint': 'Mã gồm 8 ký tự, dùng một lần.',
    'invite.submit': 'Kết bạn',
    'invite.working': 'Đang kết bạn…',
    'invite.ok': 'Đã kết bạn với {name}!',
    'invite.err.invite_invalid': 'Mã không đúng, đã dùng hoặc đã hết hạn. Hãy xin bạn một mã mới.',
    'invite.err.self_invite': 'Đây là mã của chính bạn. Hãy gửi nó cho bạn bè.',
    'invite.err.already_friends': 'Hai bạn đã là bạn học rồi.',
    'invite.err.friend_limit': 'Một trong hai người đã đủ bạn học cho nhiệm vụ tuần.',
    'invite.err.display_name_required': 'Bạn chưa có tên hiển thị. Đặt tên ở đây rồi bấm Kết bạn lại nhé.',
    'invite.name': 'Tên hiển thị của bạn',
    'invite.nameHint': 'Bạn bè thấy tên này. 2–24 ký tự, không cần tên thật.',
    'invite.nameBad': 'Tên chưa hợp lệ. Dùng 2–24 ký tự gồm chữ, số và khoảng trắng.',
    'invite.toFriends': 'Về màn Bạn bè'
  },
  {
    'find.label': 'Their username (handle)',
    'find.hint': 'Type the exact name with no spaces. Names are used to find people; email and phone are never shown.',
    'find.submit': 'Send request',
    'find.sending': 'Sending…',
    'find.sent': 'Request sent. When they accept, you can chat right away.',
    'find.matched': 'They had just invited you too. You are now friends!',
    'find.mine': 'Your friend name is {handle}. Share it so friends can invite you.',
    'find.badHandle': 'Not a valid name: 3–24 characters, small letters, digits, dots or underscores.',
    'find.err.handle_not_found': 'We could not find this person. Check the name.',
    'find.err.request_limit': 'You have sent many requests today. Please try again tomorrow.',
    'find.err.already_friends': 'You are already friends.',
    'find.err.other': 'Could not send the request. Please try again.',
    'find.orCode': 'Have an invite code?',
    'find.enterCode': 'Enter invite code',
    'invite.label': 'Your friend’s invite code',
    'invite.hint': 'The code has 8 characters and works once.',
    'invite.submit': 'Add friend',
    'invite.working': 'Adding…',
    'invite.ok': 'You are now friends with {name}!',
    'invite.err.invite_invalid': 'The code is wrong, already used or expired. Ask your friend for a new one.',
    'invite.err.self_invite': 'This is your own code. Send it to a friend.',
    'invite.err.already_friends': 'You are already study buddies.',
    'invite.err.friend_limit': 'One of you already has enough buddies for the weekly quest.',
    'invite.err.display_name_required': 'You have no display name yet. Set one here, then try again.',
    'invite.name': 'Your display name',
    'invite.nameHint': 'Friends see this name. 2–24 characters, no real name needed.',
    'invite.nameBad': 'Not a valid name. Use 2–24 letters, digits and spaces.',
    'invite.toFriends': 'Go to Friends'
  }
);
