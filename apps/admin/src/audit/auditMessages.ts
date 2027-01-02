import type { Lang } from '../i18n.js';

export const auditMessagesVi = {
  filterActor: 'Người làm',
  filterActorPlaceholder: 'Tên đăng nhập…',
  emptyNoFilterTitle: 'Chưa có dòng nhật ký nào.',
  emptyNoFilterHint:
    'Các thao tác quản trị như đăng nhập, đổi cài đặt, khóa tài khoản hoặc phát hành bài học sẽ tự động hiện ở đây.',
  emptyFilteredTitle: 'Không có dòng nhật ký khớp bộ lọc.',
  emptyFilteredHint:
    'Hãy thử đổi người làm, chọn lại loại thao tác, mở rộng khoảng ngày hoặc bấm "Xóa bộ lọc" để xem toàn bộ nhật ký.',
};

type AuditMessageKey = keyof typeof auditMessagesVi;

export const auditMessagesEn: Record<AuditMessageKey, string> = {
  filterActor: 'Actor',
  filterActorPlaceholder: 'Username…',
  emptyNoFilterTitle: 'No audit entries yet.',
  emptyNoFilterHint:
    'Admin actions such as signing in, changing settings, locking accounts, or publishing lessons will appear here automatically.',
  emptyFilteredTitle: 'No audit entries match these filters.',
  emptyFilteredHint:
    'Try a different actor, change the action type, widen the date range, or click "Clear filters" to view all entries.',
};

const AUDIT_DICTS: Record<Lang, Record<AuditMessageKey, string>> = {
  vi: auditMessagesVi,
  en: auditMessagesEn,
};

export function auditText(lang: Lang, key: AuditMessageKey): string {
  return AUDIT_DICTS[lang][key];
}
