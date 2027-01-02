import { isTraceLetter, type ExerciseRef, type Lesson } from './schema.js';

/** Bản app 1.1.0 (1_001_000) đã phát hành trước khi hỗ trợ nét tô mới; bản >= 1.1.1 (1_001_001) mới hiện bài này. */
export const CUSTOM_TRACE_MIN_APP_BUILD = 1_001_001;

/**
 * Bản app tối thiểu để chạy từng dạng bài (giá trị = `versionToBuild` của bản app đầu tiên hỗ trợ dạng đó,
 * xem apps/host-shell/scripts/version.mjs). Mọi dạng hiện có chạy được ở mọi bản app: 0.
 * Thêm dạng bài mới ⇒ thêm đúng một dòng ở đây; trình biên dịch bắt buộc vì kiểu là Record đủ khóa.
 */
export const MIN_APP_BUILD_BY_TYPE: Record<ExerciseRef['type'], number> = {
  meaning: 0,
  listen: 0,
  fill: 0,
  build: 0,
  tone: 0,
  pronoun: 0,
  dialect: 0,
  speak: 0,
  situation: 0,
  story: 0,
  teach: 0,
  pickImage: 0,
  listenPick: 0,
  assemble: 0,
  // Đặt đúng bằng build của bản phát hành đầu tiên có tô chữ (kiểm lại ngay trước khi gộp).
  trace: 1_000_060,
};

/** Lớn nhất của bảng trên các dạng trong `refs`; dạng lạ thì ném lỗi để phát hành bị chặn. */
export function refsMinAppBuild(refs: readonly ExerciseRef[]): number {
  let max = 0;
  for (const ref of refs) {
    const build = ref.type === 'trace' && isTraceLetter(ref.glyph)
      ? CUSTOM_TRACE_MIN_APP_BUILD
      : (MIN_APP_BUILD_BY_TYPE as Record<string, number | undefined>)[ref.type];
    if (build === undefined) throw new Error(`Dạng bài chưa có trong bảng bản app tối thiểu: ${ref.type}`);
    if (build > max) max = build;
  }
  return max;
}

export function lessonMinAppBuild(lesson: Pick<Lesson, 'exercises'>): number {
  return refsMinAppBuild(lesson.exercises);
}
