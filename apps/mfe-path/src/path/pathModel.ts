/**
 * Mô hình hiển thị lộ trình (hàm thuần). Lộ trình là GỢI Ý, không khóa cứng (bài học từ phàn nàn về Duolingo 2022):
 * mọi bài đều mở; “Học tiếp” chỉ trỏ bài chưa xong đầu tiên; vượt unit (test-out) tính mọi bài của unit là xong.
 */
import { isIntroUnit, type Course, type Lesson, type ToneId, type Unit } from '@vietlearning/content';
import { defaultVisible, type LessonFilter } from './visibility';

export type LessonStatus = 'done' | 'next' | 'open';
type Done = Record<string, unknown>;

const isDone = (unit: Unit, lessonId: string, done: Done, testedOut: Record<string, string>) => Boolean(done[lessonId]) || Boolean(testedOut[unit.id]);

export function introSkipped(course: Course, done: Done, testedOut: Record<string, string>, skipIntro: boolean): boolean {
  return skipIntro || course.units.some((unit) =>
    !isIntroUnit(unit) && (Boolean(testedOut[unit.id]) || unit.lessons.some((lesson) => Boolean(done[lesson.id]))),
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
      if (!isDone(unit, lesson.id, done, testedOut)) return lesson;
      last = lesson;
    }
  }
  const shown = course.units.flatMap((unit) => unit.lessons).filter(visible);
  return last ?? shown[shown.length - 1];
}

export function lessonStatuses(course: Course, done: Done, testedOut: Record<string, string>, visible: LessonFilter = defaultVisible, skipIntro = false): Record<string, LessonStatus> {
  const next = nextLesson(course, done, testedOut, visible, skipIntro)?.id;
  const out: Record<string, LessonStatus> = {};
  for (const u of course.units) for (const l of u.lessons.filter(visible)) out[l.id] = isDone(u, l.id, done, testedOut) ? 'done' : l.id === next ? 'next' : 'open';
  return out;
}

/** Bỏ qua Nhập môn chỉ ảnh hưởng gợi ý Học tiếp; tiến độ từng unit dùng số bài đã hoàn thành thật. */
export function unitProgress(unit: Unit, done: Done, testedOut: Record<string, string>, visible: LessonFilter = defaultVisible, _skipIntro = false): { done: number; total: number } {
  const shown = unit.lessons.filter(visible);
  return { done: shown.filter((l) => isDone(unit, l.id, done, testedOut)).length, total: shown.length };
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
