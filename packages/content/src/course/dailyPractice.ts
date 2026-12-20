import type { Course, ExerciseRef } from './course.js';
import { isIntroUnit } from './intro.js';

const regular = (course: Course, supports: (id: string) => boolean) => course.units
  .filter(unit => unit.reviewed && !isIntroUnit(unit))
  .flatMap(unit => unit.lessons.filter(lesson => !lesson.roleplay && supports(lesson.id)).map(lesson => ({ unit, lesson })));

export function finishedRegularPath(course: Course, supports: (id: string) => boolean,
  done: Record<string, unknown>, testedOut: Record<string, unknown>) {
  const active = regular(course, supports);
  return active.length > 0 && active.every(({ unit, lesson }) => done[lesson.id] || testedOut[unit.id]);
}

/** Thực hành từ bài phát hành, không giả lập hàng chờ thẻ đến hạn. */
export function dailyPractice(course: Course, supports: (id: string) => boolean): ExerciseRef[] {
  const result: ExerciseRef[] = [];
  const keys = new Set<string>();
  for (const { lesson } of regular(course, supports)) for (const item of lesson.exercises) {
    if (item.type !== 'meaning' && item.type !== 'fill' && item.type !== 'pronoun') continue;
    const key = JSON.stringify(item);
    if (keys.has(key)) continue;
    keys.add(key);
    result.push(item);
    if (result.length === 3) return result;
  }
  return [];
}
