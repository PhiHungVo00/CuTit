/** Ghép cặp từ điển quản trị vi/en và kiểm tra hai bản có cùng khóa. */
function defineMessages<Vi extends Record<string, string>>(vi: Vi, en: Record<keyof Vi, string>) {
  return { vi, en };
}

export const moderationMessages = defineMessages({
  userHandleResetBtn: 'Đặt lại tên bạn bè',
  userHandleResetTitle: 'Đặt lại tên bạn bè?',
  userHandleResetBody: 'Tên bạn bè "{handle}" sẽ bị gỡ. Người học có thể đặt tên bạn bè mới ngay để dùng tính năng bạn bè và chat.',
  userHandleResetConfirm: 'Xác nhận đặt lại tên bạn bè',
  userHandleResetDone: 'Đã đặt lại tên bạn bè.',
  act_user_handle_reset: 'Đặt lại tên bạn bè của người học',
  metricsActiveChatGroups: 'Nhóm chat đang hoạt động',
  metricsChatBlocks: 'Lượt chặn hiện tại',
  metricsEventStates: 'Sự kiện nhóm theo trạng thái',
  metricsEvent_draft: 'Bản nháp',
  metricsEvent_pending: 'Chờ duyệt',
  metricsEvent_approved: 'Đã duyệt',
  metricsEvent_scheduled: 'Sắp diễn ra',
  metricsEvent_live: 'Đang diễn ra',
  metricsEvent_finalized: 'Đã kết thúc',
  metricsEvent_cancelled: 'Đã hủy'
}, {
  userHandleResetBtn: 'Reset friend handle',
  userHandleResetTitle: 'Reset friend handle?',
  userHandleResetBody: 'The friend handle "{handle}" will be removed. The learner can choose a new handle right away to use friends and chat.',
  userHandleResetConfirm: 'Confirm friend handle reset',
  userHandleResetDone: 'Friend handle reset.',
  act_user_handle_reset: 'Learner friend handle reset',
  metricsActiveChatGroups: 'Active chat groups',
  metricsChatBlocks: 'Current blocks',
  metricsEventStates: 'Group events by status',
  metricsEvent_draft: 'Draft',
  metricsEvent_pending: 'Pending review',
  metricsEvent_approved: 'Approved',
  metricsEvent_scheduled: 'Scheduled',
  metricsEvent_live: 'Live',
  metricsEvent_finalized: 'Ended',
  metricsEvent_cancelled: 'Cancelled'
});
