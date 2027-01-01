# A1 · Tình huống rẽ nhánh cuối unit trên React Native

Phiên Codex · worktree `CuTit-rn-tinhhuong`.

- Đối chiếu đầu trang, lời thoại tiếng Anh, phản hồi và vùng chạm với `apps/mfe-path/src/screens/LessonDialogue.tsx` và `packages/exercises/src/dialogue/DialogueRunner.tsx`. App đã có tên unit, tiêu đề bài, minh họa và câu dịch khi chọn tiếng Anh. Thêm nút nghe riêng cho từng lựa chọn, nhãn `storyLine`, vùng chạm 44×44 và cuộn tới phản hồi sau khi chọn.
- Đọc PR #565 bằng `git show`. Bản `origin/main` còn thiếu điều kiện thi vượt và bỏ Nhập môn khi chọn bài tiếp, còn dùng thao tác quay lại cho nút “Về lộ trình”. Bổ sung thủ công trong worktree, gồm bỏ bài đang ẩn và mở thẳng tab Học từ tổng kết. Dò nhận việc thấy các PR nháp từ lịch sử trước khi viết lại. #565 được dùng làm nguồn đối chiếu theo yêu cầu, còn thay đổi của #561 được đọc để tránh lấy kèm phần ngoài phạm vi.
- Tệp app gồm `LessonDialogue.tsx`, `LessonScreen.tsx` và `buildExercise.ts` trong `apps/mobile/src/lesson`. Tệp kiểm thử gồm `apps/mobile/__tests__/lessonDialogue.test.tsx` và `buildExercise.test.ts`.
- `npm ci`, `npx tsc --noEmit -p .` và `npx jest --maxWorkers=2` chạy thành công trong `apps/mobile`. Jest báo 79 bộ đạt, 840 ca đạt, 5 ca bỏ qua. Các ca A1 đi qua `end-ok`, `end-retry`, xưng hô sai, phát câu, câu dịch, vùng chạm, báo bố trí phản hồi và hai nút tổng kết. Chưa đo cuộn, bố cục hay nghe âm thanh trên thiết bị thật.
- Không cần phần quản trị vì app dùng dữ liệu bài, quy tắc chấm và quyền hiển thị nội dung hiện có. Công việc bổ sung thao tác nghe, cuộn và điều hướng trên app.

## Sửa thêm khi CI đỏ

- `apps/gateway/test/age.test.mjs`: ca "năm tương lai" lấy năm từ đồng hồ giả (2026), từ 01/01/2027 thành năm hợp lệ. Nay tính theo năm thật. Không đổi mã sản phẩm.
