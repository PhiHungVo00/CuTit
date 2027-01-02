/** Chữ dễ hiểu cho dữ liệu kỹ thuật (mã hành động, id, JSON, khóa). Dữ liệu gốc vẫn được ghi nhật ký nguyên vẹn: chỉ giao diện ẩn đi. */
import type { T } from './i18n.js';
import { kindLabels } from './content/labels.js';

const ACTIONS = new Set([
  'auth_login', 'auth_logout', 'auth_signin', 'auth_register', 'auth_failed', 'auth_failure_burst', 'auth_rate_limited', 'auth_totp_enrolled',
  'auth_backup_code_rotated', 'auth_password_changed', 'auth_password_reset', 'auth_account_merged', 'auth_email_code_sent', 'auth_email_code_failed',
  'auth_guest_created', 'auth_identity_linked', 'auth_recover', 'auth_refresh_reuse', 'chat_lift', 'chat_report_resolve', 'chat_report_view',
  'chat_restrict', 'chat_user_blocked', 'chat_group_view', 'chat_group_rename', 'chat_group_delete', 'chat_message_delete',
  'feedback_status', 'feedback_view_file', 'feedback_delete', 'role_grant', 'role_revoke',
  'account_create', 'account_password', 'account_disable', 'account_enable', 'account_delete',
  'user_view', 'user_lock', 'user_unlock', 'user_avatar_view', 'user_avatar_remove', 'user_name_reset', 'user_profile_notice',
  'user_handle_reset', 'user_create', 'user_delete',
  'totp_reset', 'content_create', 'content_update', 'content_submit', 'content_approve', 'content_reject', 'content_deprecate', 'content_delete', 'content_restore',
  'content_audio_upload', 'content_audio_approve', 'content_audio_reject', 'content_audio_synthesize', 'content_audio_delete',
  // thao tác cũ còn trong nhật ký sau khi bỏ máy tạo âm thanh
  'content_audio_queue', 'content_station_create', 'content_station_revoke',
  'event_create', 'event_update', 'event_submit', 'event_approve', 'event_reject', 'event_publish', 'event_cancel', 'event_delete',
  'broadcast_create', 'broadcast_update', 'broadcast_preview', 'broadcast_send_now', 'broadcast_schedule', 'broadcast_cancel', 'broadcast_hide', 'broadcast_unhide', 'broadcast_delete',
  'content_publish', 'content_rollback', 'content_import_queue', 'content_import_retry', 'content_import_accept', 'content_job_cancel',
  'settings_update'
]);
const TARGETS = new Set(['private_event', 'push_broadcast', 'feedback', 'user', 'admin_account', 'chat_report', 'content_release', 'content_import', 'content_job', 'content_audio', 'runtime_settings']);
TARGETS.add('chat_group');
const ROLES = new Set(['owner', 'editor', 'reviewer', 'support']);
const STATUSES = new Set(['received', 'in_progress', 'done']);
const SCREENS = new Set(['luyen_tap', 'ban_be', 'ho_so', 'cai_dat', 'hoc']);

export const actionLabel = (t: T, action: string) => {
  const k = action.replace(/\./g, '_');
  return ACTIONS.has(k) ? t(`act_${k}` as never) : action;
};
// Thao tác trên mục nội dung ghi đích là loại mục (word, sentence...), nên dùng nhãn loại nội dung.
export const targetLabel = (t: T, type: string) =>
  TARGETS.has(type) ? t(`tgt_${type}` as never) : Object.prototype.hasOwnProperty.call(kindLabels, type) ? t(kindLabels[type as keyof typeof kindLabels]) : null;
export const roleLabel = (t: T, role: string) => (ROLES.has(role) ? t(`role_${role}` as never) : role);
const statusName = (t: T, s: unknown) => (typeof s === 'string' && STATUSES.has(s) ? t(`status_${s}` as never) : null);

/** Tóm tắt chi tiết thao tác bằng chữ; không nhận ra được thì ẩn (null), không bao giờ in JSON thô. */
export function metaSummary(t: T, meta: Record<string, unknown>): string | null {
  const from = statusName(t, meta.from);
  const to = statusName(t, meta.to);
  if (from && to) return t('metaStatus', { from, to });
  if (meta.media === 'image') return t('metaImage');
  if (meta.media === 'video') return t('metaVideo');
  if (typeof meta.role === 'string' && ROLES.has(meta.role)) return roleLabel(t, meta.role);
  return null;
}

export function platformLabel(t: T, platform: string, os: string) {
  const name = platform === 'android' ? t('platAndroid') : platform === 'ios' ? t('platIos') : platform === 'web' ? t('platWeb') : '';
  return [name, os && os !== 'unknown' ? os : ''].filter(Boolean).join(' · ') || null;
}
export const localeLabel = (t: T, locale: string) => (locale.startsWith('vi') ? t('langVi') : locale.startsWith('en') ? t('langEn') : null);
export function screenLabel(t: T, route: string) {
  const seg = route.split('?')[0]!.split('/').filter(Boolean)[0];
  if (!seg) return t('scr_home');
  const k = seg.replace(/-/g, '_');
  return SCREENS.has(k) ? t(`scr_${k}` as never) : null;
}
