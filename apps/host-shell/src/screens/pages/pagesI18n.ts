import { defineMessages } from '@vietlearning/state';

/** Điều khoản sử dụng, tình trạng dịch vụ, tài khoản bị khóa. Nằm trong chunk lười của ba trang, không ở gói đầu. */
export const { useT } = defineMessages(
  {
    back: 'Quay lại',
    lockedTitle: 'Tài khoản đang bị khóa',
    eyebrow: 'HỘ CHIẾU',
    statusTitle: 'Tình trạng dịch vụ',
    statusWeb: 'Trang web',
    statusServer: 'Máy chủ',
    statusData: 'Dữ liệu',
    up: 'Hoạt động',
    down: 'Đang lỗi',
    unknown: 'Chưa rõ',
    checking: 'Đang kiểm…',
    allUp: 'Mọi thứ đang hoạt động',
    someDown: 'Đang có lỗi',
    partial: 'Chưa kiểm được đầy đủ',
    offline: 'Máy bạn đang mất mạng nên chưa kiểm được máy chủ. Bài đã tải vẫn học được.',
    checkedAt: 'Kiểm lúc {time}. Tình trạng dữ liệu có thể cũ tới 3 giờ.',
    recheck: 'Kiểm lại'
  },
  {
    back: 'Back',
    lockedTitle: 'Your account is locked',
    eyebrow: 'PASSPORT',
    statusTitle: 'Service status',
    statusWeb: 'Website',
    statusServer: 'Server',
    statusData: 'Data',
    up: 'Working',
    down: 'Having problems',
    unknown: 'Unknown',
    checking: 'Checking…',
    allUp: 'Everything is working',
    someDown: 'Something is down',
    partial: 'Not everything could be checked',
    offline: 'Your device is offline, so the server cannot be checked. Downloaded lessons still work.',
    checkedAt: 'Checked at {time}. The data status can be up to 3 hours old.',
    recheck: 'Check again'
  }
);
