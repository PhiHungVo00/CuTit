import { defineMessages } from '@vietlearning/state';

/** Chuỗi của màn tô chữ: ở cùng chunk lười với TraceExercise, không nặng thêm bộ chạy bài. */
export const { useT } = defineMessages(
  {
    traceReplay: 'Xem lại nét viết',
    traceClear: 'Xóa',
    traceSkip: 'Bỏ qua',
    traceProgress: 'Nét {i}/{n}',
    traceStrokeDone: 'Xong nét {i}/{n}. Tô nét {next}.',
    traceAllDone: 'Đã tô xong {n} nét. Bấm Tiếp tục để đi tiếp.',
    traceCleared: 'Đã xóa. Bắt đầu lại từ nét 1.',
    traceReplaying: 'Đang xem lại thứ tự nét viết.',
    traceLabel: 'Khung tô {glyph}, nét {i} trên {n}',
    traceLabelDone: 'Khung tô {glyph}, đã xong {n} nét',
    traceMissing: 'Chưa có nét mẫu cho “{glyph}”. Bấm Tiếp tục để đi tiếp.',
  },
  {
    traceReplay: 'Replay strokes',
    traceClear: 'Clear',
    traceSkip: 'Skip',
    traceProgress: 'Stroke {i}/{n}',
    traceStrokeDone: 'Stroke {i}/{n} done. Trace stroke {next}.',
    traceAllDone: 'All {n} strokes done. Tap Continue to go on.',
    traceCleared: 'Cleared. Start again from stroke 1.',
    traceReplaying: 'Replaying stroke order.',
    traceLabel: 'Tracing pad for {glyph}, stroke {i} of {n}',
    traceLabelDone: 'Tracing pad for {glyph}, all {n} strokes done',
    traceMissing: 'No stroke guide for “{glyph}” yet. Tap Continue to go on.',
  }
);
