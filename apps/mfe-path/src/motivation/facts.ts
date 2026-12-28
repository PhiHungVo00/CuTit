import { isIntroUnit, PitchReferenceFlyweight, type Course } from '@vietlearning/content';
import type { BadgeFacts } from '@vietlearning/state/progress';
import { defaultVisible, isInactive, type LessonFilter } from '../path/visibility';

/** Dữ liệu khóa học mà luật huy hiệu cần (package state không phụ thuộc content) */
/** Bỏ qua chương/bài ngừng dùng, bài bị ẩn và chương rỗng để không đòi bài ẩn hay tự trao huy hiệu unit rỗng. */
export function badgeFacts(course: Course, visible: LessonFilter = defaultVisible): BadgeFacts {
  return {
    tones: PitchReferenceFlyweight.all().map((t) => t.id),
    units: course.units
      .filter((unit) => !isIntroUnit(unit) && !isInactive(unit))
      .map((u) => {
        const activeLessons = u.lessons.filter((l) => !isInactive(l) && visible(l));
        return {
          id: u.id,
          lessonIds: activeLessons.map((l) => l.id),
          roleplayIds: activeLessons.filter((l) => l.roleplay).map((l) => l.id),
        };
      })
      .filter((u) => u.lessonIds.length > 0),
  };
}
