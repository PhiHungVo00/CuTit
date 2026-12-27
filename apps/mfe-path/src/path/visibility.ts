import { dialogueForUnit, findLesson, isIntroUnit, lessonSupported, testOutSupported, type ExerciseRef, type Lesson, type Unit } from '@vietlearning/content';

// Như SessionRunner: thẻ dạy không có đáp án, kể cả khi nằm trong bộ kiểm tra.
export const questionCount = (refs: readonly ExerciseRef[]): number => refs.filter((ref) => ref.type !== 'teach' && ref.type !== 'trace').length;
export const canTestOut = (unit: Unit): boolean => questionCount(unit.testOut) > 0 && testOutSupported(unit.id);

/** Khóa localStorage để xem tình huống nháp ở bản phát hành (e2e, ảnh chụp, người duyệt nội dung); không có UI bật */
export const DRAFT_DIALOGUES_KEY = 'becutit.draftDialogues';

/** Bản dev luôn thấy tình huống nháp (reviewed:false); bản phát hành chỉ khi bật khóa trên */
export function draftsEnabled(): boolean {
  if (import.meta.env.DEV) return true;
  try {
    return localStorage.getItem(DRAFT_DIALOGUES_KEY) === '1';
  } catch {
    return false;
  }
}

/**
 * Bài có hiện trên lộ trình không. Bài tình huống cuối unit (có `roleplay`) chỉ hiện khi unit có kịch bản đã duyệt
 * (hoặc nháp khi `includeUnreviewed`); không thì bỏ hẳn bước này và KHÔNG khóa tiến độ unit (Review Focus 4).
 */
export function lessonVisible(lesson: Lesson, includeUnreviewed: boolean): boolean {
  // bài dùng dạng bài mới hơn bản app đang chạy (`minAppBuild` > build): ẩn, không khóa tiến độ, hiện dòng "cập nhật app"
  if (!lessonSupported(lesson.id)) return false;
  if (!lesson.roleplay) return true;
  const unitId = findLesson(lesson.id)?.unit.id;
  return Boolean(unitId && dialogueForUnit(unitId, { includeUnreviewed }));
}

export type LessonFilter = (lesson: Lesson) => boolean;

/** Bộ lọc mặc định theo môi trường chạy (đọc lúc gọi để đổi được khóa nháp mà không tải lại mô-đun) */
export const defaultVisible: LessonFilter = (l) => lessonVisible(l, draftsEnabled());

/** Unit chỉ ẩn vì build khi MỌI bài của nó cần bản app mới hơn. */
const unitSupported = (unit: Unit): boolean => unit.lessons.length === 0 || unit.lessons.some((l) => lessonSupported(l.id));

export function unitVisible(unit: Unit, includeUnreviewed = draftsEnabled()): boolean {
  return (!isIntroUnit(unit) || unit.reviewed || includeUnreviewed) && unitSupported(unit);
}

/** Có bài nào trong khóa học bị ẩn vì cần bản app mới hơn không (để hiện dòng `updateForLessons`). */
export function hasUnsupportedLessons(units: readonly Unit[]): boolean {
  return units.some((u) => u.lessons.some((l) => !lessonSupported(l.id)));
}
