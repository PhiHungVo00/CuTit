# Sửa điểm đoạn đọc, bỏ qua tô chữ và dừng phát truyện

Phiên Codex trên nhánh `claude/project-thread-ec265p`.

- `packages/exercises/src/story/`, `packages/exercises/src/types.ts` và `apps/mfe-path/src/session/lessonSession.ts` giữ ngưỡng đạt 2/3 để quyết định làm lại. Tổng kết tính từng câu. Kết quả đạt mà còn câu sai đi qua luồng ghi lỗi và tạo thẻ ôn hiện có. Phiên dở đã lưu kết quả dạng boolean vẫn đọc được.
- `apps/gateway/src/services/social/verifiedXp*.ts` chấm XP bài học theo từng câu đọc với dữ liệu đáp án hiện có. Kết quả vượt unit vẫn tính mỗi truyện là một mục.
- `lessonSession.ts` báo lượt bỏ qua khi bỏ tất cả thẻ tô. Bài có tô thật hoặc chỉ có thẻ dạy vẫn hoàn thành theo luồng cũ.
- `StoryExercise.tsx` và `coursePlayer.ts` hủy lượt đọc khi mở câu hỏi hoặc rời đoạn đọc, kể cả khi tệp âm thanh đang chờ lấy từ bộ nhớ đệm.
- Đã thấy test đỏ cho ba lỗi và cho đường tính XP xác thực. Kiểm tra cục bộ phát hiện worktree khác đang sửa `SessionRunner.tsx`. Bản sửa dùng luồng xử lý kết quả hiện có của tệp đó. Kiểm tra issue và PR trực tuyến được bỏ qua theo yêu cầu làm offline.
- `corepack pnpm --filter @vietlearning/exercises test` qua 178/178 và `corepack pnpm --filter @vietlearning/mfe-path test` qua 188/188. Hai tệp test XP Gateway qua 5/5 với PGlite và STT giả lập. `corepack pnpm build` thành công 22/22 tác vụ.
- `size-limit` đo gói `LessonRoute` 3.209 byte gzip, vượt trần 3.200 byte. Không sửa `LessonScreen` hay cấu hình ngân sách. Âm thanh mới kiểm bằng test tự động, chưa thử trên thiết bị thật.

## Tô chữ bám nét (01:35)
- `packages/exercises/src/trace/checkStroke.ts`: nét phải bắt đầu gần đầu nét, bám và phủ từ 75%, đúng chiều; nét chấm phải chạm gần chấm. agy Helium viết, đã kiểm: test mọi nét trong strokes.json (run tay ±12) đều đạt, `pnpm build` 22/22. Chưa thử tay trên điện thoại thật.
