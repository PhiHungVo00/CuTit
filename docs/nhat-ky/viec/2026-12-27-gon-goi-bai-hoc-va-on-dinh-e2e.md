# Gọn gói bài học và ổn định kiểm thử Chăm chỉ

- Phiên Codex `festive-roentgen-c5b807`, nhánh `claude/project-thread-ec265p`, issue #446, PR #443.
- `apps/mfe-path/src/session/lessonSession.ts`, `packages/exercises/src/build.ts` và `packages/exercises/src/index.ts`: chuyển phần cộng điểm lần đầu và đếm mục bỏ qua vào chunk dựng bài có sẵn. Cách tính điểm từ phiên đã lưu giữ nguyên.
- `packages/exercises/src/story/StoryExercise.tsx` và `packages/exercises/src/feedback.tsx`: dùng chung luồng nghe cả truyện và nghe từng câu, tái sử dụng kết quả chấm và lấy hàm chấm từ chunk phản hồi có sẵn. Giữ nguyên các lớp giao diện, điểm và cách dừng đọc.
- `apps/host-shell/e2e/verified-xp.spec.ts`: đợi route giả lập danh sách bạn bè xong trước khi tải lại trang hoặc đóng phiên trình duyệt. Sau khi tải lại, đợi danh sách hiện rồi kiểm tra thẻ Chăm chỉ. Giữ đủ các kiểm tra cũ. Đọc lại mã e2e theo yêu cầu.

## Kết quả đo gói

`VITE_GATEWAY_URL=https://api-thu.becutit.me corepack pnpm --filter @vietlearning/host-shell build` và `corepack pnpm --filter @vietlearning/host-shell size` đạt. Bản đo dùng DSN Sentry giả như CI và đạt đủ 59 mục. Giữ nguyên `.size-limit.cjs`.

| Gói | Trước (B) | Sau (B) | Trần (B) | Dư (B) |
| --- | ---: | ---: | ---: | ---: |
| GĐ1 Trình chạy bài + dạng bài dùng chung | 8.373 | 8.157 | 8.250 | 93 |
| GĐ2b Truyện ngắn nghe + câu hỏi hiểu | 2.038 | 1.959 | 2.000 | 41 |

- `corepack pnpm build` đạt 22/22 tác vụ. Đo lại sau build cho cùng kết quả.
- Vitest với `--maxWorkers=2` đạt 185/185 test của `@vietlearning/exercises` và 188/188 test của `@vietlearning/mfe-path`. `git diff --check` đạt.
