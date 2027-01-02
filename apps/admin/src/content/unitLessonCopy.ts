import { AdminRequestError } from '@vietlearning/api-client/admin';
import type { T } from '../i18n';
import { contentError } from './api';

export const unitLessonCopy = {
  vi: {
    unsupported: 'Máy chủ chưa hỗ trợ.',
    unitActive: 'Đưa chương vào lộ trình',
    unitInactive: 'Đưa chương ra khỏi lộ trình',
    unitUnlisted: 'Chương chưa có trong thứ tự lộ trình',
    unitAdd: 'Thêm vào thứ tự',
    lessonActive: 'Bật lại bài',
    lessonInactive: 'Ngừng dùng bài',
    lessonDelete: 'Xóa hẳn bài',
    lessonDiscardNew: 'Bỏ bài mới',
    lessonDeleteTitle: (title: string) => `Xóa hẳn bài “${title}”?`,
    lessonDeleteHint: 'Chỉ xóa hẳn được bài chưa từng phát hành. Bài sẽ bị bỏ khỏi mọi phiên bản của chương; các thay đổi chưa lưu khác trong chương vẫn được giữ nguyên.',
    lessonDeleteConfirm: 'Xác nhận xóa hẳn',
    lessonDeleted: 'Đã xóa hẳn bài chưa phát hành.',
    lessonDeletedReloadFailed: 'Đã xóa bài trên máy chủ, nhưng chưa tải lại được bản mới nhất của chương. Hãy tải lại trang trước khi lưu tiếp.',
    lessonDiscardedNew: 'Đã bỏ bài mới chưa lưu.',
    lessonDeletePublished: 'Bài này đã từng phát hành (hoặc là bài gốc của khóa học) nên không thể xóa hẳn. Bạn chỉ có thể bấm “Ngừng dùng bài”.',
    lessonDeleteNotFound: 'Không tìm thấy bài học hoặc chương trên máy chủ. Hãy tải lại trang.',
    traceBundledGroup: 'Nét mẫu có sẵn',
    traceCustomGroup: 'Nét mẫu mới (Chữ cái)',
    traceCustomLoading: 'Đang tải nét mẫu mới…',
    traceCustomError: 'Chưa tải được nét mẫu mới; vẫn chọn được nét có sẵn.',
    inactive: 'Đã ngừng dùng',
    roleplay: 'kịch bản nhập vai',
    roleplayHint: 'Bài nhập vai hiện trên lộ trình khi chương có hội thoại đã duyệt khớp với kịch bản này.',
  },
  en: {
    unsupported: 'The server does not support this yet.',
    unitActive: 'Add unit to the learning path',
    unitInactive: 'Remove unit from the learning path',
    unitUnlisted: 'Units outside the path order',
    unitAdd: 'Add to order',
    lessonActive: 'Reactivate lesson',
    lessonInactive: 'Deactivate lesson',
    lessonDelete: 'Delete lesson',
    lessonDiscardNew: 'Remove draft lesson',
    lessonDeleteTitle: (title: string) => `Permanently delete “${title}”?`,
    lessonDeleteHint: 'Only unpublished lessons can be permanently deleted. The lesson will be removed from every revision of this unit; other unsaved edits in the unit will be kept.',
    lessonDeleteConfirm: 'Confirm delete',
    lessonDeleted: 'Permanently deleted the unpublished lesson.',
    lessonDeletedReloadFailed: 'The lesson was deleted on the server, but the latest unit revision could not be reloaded. Reload the page before saving.',
    lessonDiscardedNew: 'Removed the unsaved new lesson.',
    lessonDeletePublished: 'This lesson has already been published (or belongs to the bundled course), so it cannot be permanently deleted. You can only deactivate it.',
    lessonDeleteNotFound: 'The lesson or unit could not be found on the server. Please reload the page.',
    traceBundledGroup: 'Built-in strokes',
    traceCustomGroup: 'Custom strokes (Letters)',
    traceCustomLoading: 'Loading custom strokes…',
    traceCustomError: 'Could not load custom strokes; built-in strokes are still available.',
    inactive: 'Inactive',
    roleplay: 'role-play scenario',
    roleplayHint: 'The lesson appears on the learning path when the unit has an approved dialogue for this scenario.',
  },
};

export function unitLessonError(t: T, lang: keyof typeof unitLessonCopy, error: unknown): string {
  return error instanceof AdminRequestError && error.status === 404
    ? unitLessonCopy[lang].unsupported
    : contentError(t, error);
}
