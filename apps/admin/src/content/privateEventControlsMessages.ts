const vi = {
  management: 'Quản lý sự kiện',
  registered: 'Đã đăng ký', completed: 'Đã hoàn tất',
  rejectionReason: 'Lý do trả về bản nháp', edit: 'Sửa bản nháp', reject: 'Từ chối duyệt',
  deleteDraft: 'Xóa bản nháp', deleteDraftTitle: 'Xóa bản nháp sự kiện?',
  deleteDraftHint: 'Bản nháp sự kiện này sẽ bị xóa vĩnh viễn và không thể hoàn tác.',
  confirmDeleteDraft: 'Xóa bản nháp sự kiện', cancelDeleteDraft: 'Hủy',
  cancelEvent: 'Hủy sự kiện', confirmCancelEvent: 'Xác nhận hủy', cancelReason: 'Lý do hủy sự kiện',
  cancelledNotice: 'Đã hủy sự kiện',
  title: 'Tên sự kiện', starts: 'Bắt đầu', ends: 'Kết thúc',
  save: 'Lưu bản nháp', cancel: 'Đóng', reason: 'Lý do từ chối',
  confirmReject: 'Trả về bản nháp', invalidDraft: 'Kiểm tra lại tên và thời gian sự kiện.',
  invalidReason: 'Nhập lý do từ chối (tối đa 500 ký tự).',
  invalidCancelReason: 'Nhập lý do hủy sự kiện (tối đa 500 ký tự).',
  schedule: 'Giờ địa phương. Sự kiện dài tối đa 24 giờ và kết thúc trong 7 ngày tới.'
};

export const privateEventControlsMessages = {
  vi,
  en: {
    management: 'Manage events',
    registered: 'Registered', completed: 'Completed',
    rejectionReason: 'Reason returned to draft', edit: 'Edit draft', reject: 'Reject review',
    deleteDraft: 'Delete draft', deleteDraftTitle: 'Delete event draft?',
    deleteDraftHint: 'This draft event will be permanently deleted and cannot be undone.',
    confirmDeleteDraft: 'Delete event draft', cancelDeleteDraft: 'Cancel',
    cancelEvent: 'Cancel event', confirmCancelEvent: 'Confirm cancel', cancelReason: 'Reason for cancelling',
    cancelledNotice: 'Event cancelled',
    title: 'Event name', starts: 'Starts', ends: 'Ends',
    save: 'Save draft', cancel: 'Close', reason: 'Reason for rejection',
    confirmReject: 'Return to draft', invalidDraft: 'Check the event name and schedule.',
    invalidReason: 'Enter a reason for rejection (up to 500 characters).',
    invalidCancelReason: 'Enter a reason for cancelling (up to 500 characters).',
    schedule: 'Local time. The event can last up to 24 hours and must end within the next 7 days.'
  } satisfies Record<keyof typeof vi, string>
};
