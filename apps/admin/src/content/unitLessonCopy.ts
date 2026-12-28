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
