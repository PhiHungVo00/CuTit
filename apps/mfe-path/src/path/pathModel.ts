/**
 * Mô hình hiển thị lộ trình (hàm thuần). Lộ trình là GỢI Ý, không khóa cứng (bài học từ phàn nàn về Duolingo 2022):
 * mọi bài đều mở; “Học tiếp” bỏ qua chủ đề đã vượt, nhưng bỏ qua khác với đã làm bài.
 */
import { isIntroUnit, type Course, type Lesson, type ToneId, type Unit } from '@vietlearning/content';
import { defaultVisible, isInactive, type LessonFilter } from './visibility';

export type LessonStatus = 'done' | 'skipped' | 'next' | 'open';
type Done = Record<string, unknown>;

const isCleared = (unit: Unit, lessonId: string, done: Done, testedOut: Record<string, string>) => Boolean(done[lessonId]) || Boolean(testedOut[unit.id]);

export function introSkipped(course: Course, done: Done, testedOut: Record<string, string>, skipIntro: boolean): boolean {
  return skipIntro || course.units.some((unit) =>
    !isIntroUnit(unit) && !isInactive(unit)
      && (Boolean(testedOut[unit.id]) || unit.lessons.some((lesson) => !isInactive(lesson) && Boolean(done[lesson.id]))),
  );
}

/** `visible`: bài tình huống chưa duyệt bị ẩn khỏi lộ trình (không khóa, không tính vào tiến độ) */
export function nextLesson(course: Course, done: Done, testedOut: Record<string, string>, visible: LessonFilter = defaultVisible, skipIntro = false): Lesson {
  const eligibleUnits = introSkipped(course, done, testedOut, skipIntro)
    ? course.units.filter((unit) => !isIntroUnit(unit))
    : course.units;
  let last: Lesson | undefined;
  for (const unit of eligibleUnits) {
    for (const lesson of unit.lessons.filter(visible)) {
      if (!isCleared(unit, lesson.id, done, testedOut)) return lesson;
      last = lesson;
    }
  }
  const shown = course.units.flatMap((unit) => unit.lessons).filter(visible);
  return last ?? shown[shown.length - 1];
}

export function lessonStatuses(course: Course, done: Done, testedOut: Record<string, string>, visible: LessonFilter = defaultVisible, skipIntro = false): Record<string, LessonStatus> {
  const next = nextLesson(course, done, testedOut, visible, skipIntro)?.id;
  const out: Record<string, LessonStatus> = {};
  for (const u of course.units) for (const l of u.lessons.filter(visible)) out[l.id] = done[l.id] ? 'done' : testedOut[u.id] ? 'skipped' : l.id === next ? 'next' : 'open';
  return out;
}

/** Chỉ đếm bài đã làm. Vượt cấp ảnh hưởng Học tiếp chứ không làm thay các bài trong chủ đề. */
export function unitProgress(unit: Unit, done: Done, visible: LessonFilter = defaultVisible): { done: number; total: number } {
  const shown = unit.lessons.filter(visible);
  return { done: shown.filter((l) => Boolean(done[l.id])).length, total: shown.length };
}

/** Thanh có điểm trung bình thấp nhất (cần ít nhất 1 lượt); chưa luyện thanh nào => null */
export function weakestTone(stats: Record<string, { n: number; sum: number }>): ToneId | null {
  let best: { id: string; avg: number } | null = null;
  for (const [id, s] of Object.entries(stats)) {
    if (!(s.n > 0)) continue;
    const avg = s.sum / s.n;
    if (!best || avg < best.avg) best = { id, avg };
  }
  return (best?.id as ToneId) ?? null;
}

/** Ngưỡng đạt của bài kiểm tra vượt unit */
export const TEST_OUT_PASS = 0.8;

/** Kiểm tra vượt cấp: `expected` là số câu đã hiện (bỏ câu thuộc loại bài đã tắt trong Cài đặt); phải trả lời đủ và đúng ≥ 80%. */
export function testOutResult(expected: number, outcome: { total: number; firstTryCorrect: number }) {
  const complete = expected > 0 && outcome.total === expected;
  const accuracy = expected > 0 ? outcome.firstTryCorrect / expected : 0;
  return { complete, passed: complete && accuracy >= TEST_OUT_PASS, pct: Math.round(accuracy * 100) };
}
