const vi = {
  userCreate: 'Tạo tài khoản người học',
  userNewPassword: 'Mật khẩu ban đầu',
  userCreated: 'Đã tạo tài khoản.',
  userNewBackup: 'Mã dự phòng',
  userBackupHint: 'Chuyển mã này cho người học qua kênh riêng. Mã chỉ hiển thị ở đây một lần.',
  userDelete: 'Xóa tài khoản người học',
  userDeleteTitle: 'Xóa tài khoản người học?',
  userDeleteConfirm: 'Xóa tài khoản vĩnh viễn',
  usersNoAccounts: 'Chưa có tài khoản người học.',
  usersResetFilters: 'Xóa bộ lọc',
  userDeleteBody: 'Tài khoản {name} và dữ liệu liên quan sẽ bị xóa vĩnh viễn.',
  userDeleted: 'Đã xóa tài khoản người học.',
  userDeleteTotp: 'Mã 6 số từ ứng dụng xác thực',
  userUsernameTaken: 'Tên đăng nhập đã được sử dụng hoặc đang được giữ chỗ.',
  userWeakPassword: 'Mật khẩu quá dễ đoán. Hãy chọn mật khẩu khác.',
  act_user_create: 'Tạo tài khoản người học',
  act_user_delete: 'Xóa tài khoản người học'
};
const en: Record<keyof typeof vi, string> = {
  userCreate: 'Create learner account',
  userNewPassword: 'Initial password',
  userCreated: 'Account created.',
  userNewBackup: 'Backup code',
  userBackupHint: 'Share this code privately with the learner. It appears here only once.',
  userDelete: 'Delete learner account',
  userDeleteTitle: 'Delete learner account?',
  userDeleteConfirm: 'Permanently delete account',
  usersNoAccounts: 'There are no learner accounts yet.',
  usersResetFilters: 'Clear filters',
  userDeleteBody: 'The account for {name} and its associated data will be permanently deleted.',
  userDeleted: 'Learner account deleted.',
  userDeleteTotp: '6-digit code from your authenticator app',
  userUsernameTaken: 'This username is already in use or reserved.',
  userWeakPassword: 'This password is too easy to guess. Choose a different password.',
  act_user_create: 'Created learner account',
  act_user_delete: 'Deleted learner account'
};

export const learnerLifecycleMessages = { vi, en };
