import type { AdminAppClient } from '@vietlearning/contracts/api';
import type { T } from './i18n.js';

export const appClientsVi = {
  channel_unknown: 'Chưa rõ',
  appClientsTitle: 'Người học đang dùng app nào',
  appClientsHint: 'Đếm phiên đăng nhập có dùng trong 30 ngày qua. Xem bảng này trước khi đặt bản tối thiểu, để biết bao nhiêu máy sẽ bị buộc cập nhật.',
  appClientsUnknownHint: '"Chưa rõ" là phiên có từ trước khi máy chủ biết ghi phiên bản. Số này giảm dần khi người học mở lại app.',
  appClientsEmpty: 'Chưa có phiên nào trong 30 ngày qua.',
  appClientsChannel: 'Ứng dụng',
  appClientsVersion: 'Phiên bản',
  appClientsBuild: 'Build',
  appClientsSessions: 'Số phiên',
  userFieldApps: 'App đang dùng',
  userAppLine: '{app}, {version} (lần cuối {at})',
  userAppLineNoVersion: '{app} (lần cuối {at})',
  userNoApps: 'Không có phiên nào',
  userFieldAvatar: 'Ảnh đại diện',
  userAvatarYes: 'Có',
  userAvatarNo: 'Không có',
  userAvatarView: 'Xem ảnh',
  userAvatarAlt: 'Ảnh đại diện của {name}',
  userAvatarRemoveBtn: 'Gỡ ảnh đại diện',
  userAvatarRemoveTitle: 'Gỡ ảnh đại diện?',
  userAvatarRemoveBody: 'Ảnh của {name} bị xóa hẳn, bạn bè sẽ thấy ảnh mặc định. Người học vẫn tải ảnh khác lên được.',
  userAvatarRemoveConfirm: 'Gỡ ảnh',
  userAvatarRemovedDone: 'Đã gỡ ảnh đại diện.',
  userNameResetBtn: 'Đặt lại tên hiển thị',
  userNameResetTitle: 'Đặt lại tên hiển thị?',
  userNameResetBody: 'Tên "{name}" sẽ đổi thành tên bạn bè của họ, hoặc "Người học" nếu chưa có. Người học vẫn tự đổi tên lại được.',
  userNameResetConfirm: 'Đặt lại tên',
  userNameResetDone: 'Đã đặt lại tên hiển thị.',
  act_user_avatar_view: 'Xem ảnh đại diện người học',
  act_user_avatar_remove: 'Gỡ ảnh đại diện người học',
  act_user_name_reset: 'Đặt lại tên hiển thị người học'
};

export const appClientsEn: Record<keyof typeof appClientsVi, string> = {
  channel_unknown: 'Unknown',
  appClientsTitle: 'Apps learners are using',
  appClientsHint: 'Counts sign-in sessions used in the last 30 days. Check this before setting a minimum build, to see how many devices would be forced to update.',
  appClientsUnknownHint: '"Unknown" means sessions from before the server recorded versions. It shrinks as learners reopen the app.',
  appClientsEmpty: 'No sessions in the last 30 days.',
  appClientsChannel: 'App',
  appClientsVersion: 'Version',
  appClientsBuild: 'Build',
  appClientsSessions: 'Sessions',
  userFieldApps: 'Apps in use',
  userAppLine: '{app}, {version} (last used {at})',
  userAppLineNoVersion: '{app} (last used {at})',
  userNoApps: 'No sessions',
  userFieldAvatar: 'Avatar',
  userAvatarYes: 'Yes',
  userAvatarNo: 'None',
  userAvatarView: 'View avatar',
  userAvatarAlt: 'Avatar of {name}',
  userAvatarRemoveBtn: 'Remove avatar',
  userAvatarRemoveTitle: 'Remove avatar?',
  userAvatarRemoveBody: "{name}'s picture is deleted for good and friends will see the default one. The learner can still upload another.",
  userAvatarRemoveConfirm: 'Remove picture',
  userAvatarRemovedDone: 'Avatar removed.',
  userNameResetBtn: 'Reset display name',
  userNameResetTitle: 'Reset display name?',
  userNameResetBody: 'The name "{name}" changes to their friend handle, or to "Người học" if they have none. The learner can still rename themselves.',
  userNameResetConfirm: 'Reset name',
  userNameResetDone: 'Display name reset.',
  act_user_avatar_view: 'Learner avatar viewed',
  act_user_avatar_remove: 'Learner avatar removed',
  act_user_name_reset: 'Learner display name reset'
};

const CHANNEL = { web: 'channel_web', play: 'channel_play', apk: 'channel_apk', rn: 'channel_rn', unknown: 'channel_unknown' } as const;

export const appChannelLabel = (t: T, channel: AdminAppClient['channel']) => t(CHANNEL[channel]);

/** Ngược của `versionToBuild` (apps/host-shell/scripts/version.mjs). Build không theo công thức thì không đoán. */
export function versionOfBuild(build: number | null): string | null {
  if (build === null || build < 1_000_000) return null;
  return `${Math.floor(build / 1_000_000)}.${Math.floor(build / 1000) % 1000}.${build % 1000}`;
}
