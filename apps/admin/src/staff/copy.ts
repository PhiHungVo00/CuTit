import type { Lang } from '../i18n.js';

const vi = {
  nav: 'Nhân viên',
  description: 'Quản lý tài khoản và quyền truy cập trang quản trị.',
  add: 'Thêm nhân viên',
  manage: 'Quản lý',
  username: 'Tên đăng nhập',
  email: 'Email nhận cảnh báo (không bắt buộc)',
  role: 'Vai trò',
  noRoles: 'Chưa có vai trò',
  owner: 'Chủ quản trị',
  editor: 'Biên tập viên',
  reviewer: 'Người duyệt',
  support: 'Hỗ trợ',
  active: 'Đang bật',
  disabled: 'Đã tắt',
  totpOn: 'Đã đăng ký TOTP',
  totpOff: 'Chưa đăng ký TOTP',
  self: 'Bạn',
  noStaff: 'Chưa có tài khoản nhân viên.',
  loading: 'Đang tải danh sách nhân viên…',
  retry: 'Tải lại',
  action: 'Thao tác',
  choose: 'Chọn thao tác',
  grant: 'Cấp vai trò',
  revoke: 'Thu vai trò',
  enable: 'Bật tài khoản',
  disable: 'Tắt tài khoản',
  unlock: 'Gỡ giới hạn đăng nhập',
  'reset-totp': 'Đặt lại TOTP',
  'set-password': 'Đổi mật khẩu',
  delete: 'Xóa',
  deleteTitle: 'Xóa tài khoản nhân viên?',
  deleteHint: 'Tài khoản này sẽ bị xóa vĩnh viễn cùng mọi phiên đăng nhập và quyền truy cập. Nhật ký quản trị cũ vẫn được giữ nguyên. Thao tác không thể hoàn tác.',
  deleteConfirm: 'Xóa tài khoản nhân viên',
  deleted: 'Đã xóa tài khoản nhân viên.',
  password: 'Mật khẩu mới',
  passwordHint: 'Ít nhất 12 ký tự và không chứa tên đăng nhập.',
  code: 'Mã TOTP 6 số của bạn',
  codeHint: 'Dùng mã mới trong ứng dụng xác thực. Nếu vừa dùng mã này để đăng nhập, hãy đợi mã kế tiếp.',
  save: 'Xác nhận',
  saving: 'Đang lưu…',
  cancel: 'Hủy',
  closeSecrets: 'Tôi đã lưu thông tin',
  credentials: 'Thông tin đăng ký',
  temporaryPassword: 'Mật khẩu tạm',
  invite: 'Mã mời TOTP',
  once: 'Thông tin này chỉ hiện tại đây. Gửi riêng cho nhân viên. Mã mời dùng một lần và hết hạn sau 24 giờ.',
  success: 'Đã lưu thay đổi.',
  noChange: 'Tài khoản đã ở trạng thái yêu cầu.',
  loadError: 'Không tải được danh sách nhân viên.',
  saveError: 'Không lưu được thay đổi.',
  invalidForm: 'Kiểm tra tên đăng nhập, email hoặc các trường bắt buộc.',
  staff_username_exists: 'Tên đăng nhập này đã có tài khoản.',
  staff_last_owner: 'Cần giữ ít nhất một chủ quản trị đang hoạt động.',
  staff_self_lock: 'Bạn không thể tự tắt tài khoản, thu quyền chủ quản trị hoặc đặt lại TOTP của mình.',
  staff_self_delete: 'Bạn không thể tự xóa tài khoản của chính mình.',
  staff_owner_cli_only: 'Đặt lại TOTP hoặc đổi mật khẩu của chủ quản trị khác chỉ thực hiện được bằng CLI trên máy chủ.',
  staff_not_found: 'Tài khoản này không còn trong danh sách.',
  staff_weak_password: 'Mật khẩu chưa đủ mạnh.',
  totp_invalid: 'Mã TOTP sai hoặc đã dùng. Hãy nhập mã mới.',
  rate_limited: 'Bạn đã thử quá nhiều lần. Hãy thử lại sau khi hết giới hạn 15 phút.',
  forbidden: 'Bạn cần vai trò chủ quản trị để thực hiện thao tác này.'
};

const en: typeof vi = {
  nav: 'Staff',
  description: 'Manage staff accounts and access to the admin workspace.',
  add: 'Add staff member',
  manage: 'Manage',
  username: 'Username',
  email: 'Alert email (optional)',
  role: 'Role',
  noRoles: 'No roles assigned',
  owner: 'Owner',
  editor: 'Editor',
  reviewer: 'Reviewer',
  support: 'Support',
  active: 'Enabled',
  disabled: 'Disabled',
  totpOn: 'TOTP enrolled',
  totpOff: 'TOTP not enrolled',
  self: 'You',
  noStaff: 'There are no staff accounts.',
  loading: 'Loading staff accounts…',
  retry: 'Try again',
  action: 'Action',
  choose: 'Choose an action',
  grant: 'Grant role',
  revoke: 'Revoke role',
  enable: 'Enable account',
  disable: 'Disable account',
  unlock: 'Clear sign-in lock',
  'reset-totp': 'Reset TOTP',
  'set-password': 'Change password',
  delete: 'Delete',
  deleteTitle: 'Delete staff account?',
  deleteHint: 'This account, its roles, and all active sessions will be permanently deleted. Existing audit log entries are preserved. This cannot be undone.',
  deleteConfirm: 'Delete staff account',
  deleted: 'Staff account deleted.',
  password: 'New password',
  passwordHint: 'Use at least 12 characters and leave out the username.',
  code: 'Your six-digit TOTP code',
  codeHint: 'Use a new code from your authenticator. If you just signed in with this code, wait for the next one.',
  save: 'Confirm',
  saving: 'Saving…',
  cancel: 'Cancel',
  closeSecrets: 'I saved the credentials',
  credentials: 'Enrollment credentials',
  temporaryPassword: 'Temporary password',
  invite: 'TOTP invitation code',
  once: 'These credentials are shown once. Share them privately with the staff member. The invitation can be used once and expires after 24 hours.',
  success: 'Changes saved.',
  noChange: 'The account was already in the requested state.',
  loadError: 'Could not load staff accounts.',
  saveError: 'Could not save the changes.',
  invalidForm: 'Check the username, email, or required fields.',
  staff_username_exists: 'An account already uses this username.',
  staff_last_owner: 'Keep at least one enabled owner.',
  staff_self_lock: 'You cannot disable your account, revoke your owner role, or reset your own TOTP.',
  staff_self_delete: 'You cannot delete your own account.',
  staff_owner_cli_only: 'Resetting TOTP or changing the password of another owner can only be done with the server CLI.',
  staff_not_found: 'This staff account is no longer listed.',
  staff_weak_password: 'The password is too weak.',
  totp_invalid: 'This TOTP code is invalid or has already been used. Enter a new code.',
  rate_limited: 'Too many attempts. Try again after the 15-minute limit expires.',
  forbidden: 'This action requires the owner role.'
};

export const staffCopy = (lang: Lang) => lang === 'vi' ? vi : en;

export function staffError(copy: typeof vi, error: unknown, fallback: 'loadError' | 'saveError'): string {
  const code = typeof error === 'object' && error && 'code' in error ? error.code : undefined;
  switch (code) {
    case 'staff_username_exists':
    case 'staff_last_owner':
    case 'staff_self_lock':
    case 'staff_self_delete':
    case 'staff_owner_cli_only':
    case 'staff_not_found':
    case 'staff_weak_password':
    case 'totp_invalid':
    case 'rate_limited':
    case 'forbidden':
      return copy[code];
    case 'invalid_request':
      return copy.invalidForm;
    default:
      return copy[fallback];
  }
}
