# Soạn bài, quản lý chương và tham chiếu nội dung

- Phiên Codex, việc A của issue #454, nhánh `claude/project-thread-3bpdli`.
- `ExerciseForm`, `ReferenceInput` và `LessonPreview` lấy cặp xưng hô, mục phương ngữ từ bản đã duyệt. Khi kho có bản nháp mới, bài xem trước vẫn dùng bản duyệt. Phương ngữ chỉ hiện mục có biến thể khác miền Bắc ở vùng đã chọn.
- `UnitLessonPage` thêm chương vào thứ tự hiện có, đặt hoặc gỡ cờ `inactive` của chương và bài qua luồng lưu, duyệt, phát hành sẵn có. Mã chương và bài được giữ nguyên. Trang cũng lưu mã kịch bản đã duyệt vào `lesson.roleplay`. `mfe-path` ẩn nội dung đã ngừng và tìm hội thoại theo mã kịch bản của bài.
- Schema cũ đọc được payload có cờ tùy chọn và giữ nguyên mã chương, bài. App cũ bỏ qua cờ này. App mới cần hội thoại đã duyệt cùng chương và cùng mã kịch bản để hiện bài nhập vai.
- Khi kiểm tra luồng phát hành, `collectRefs` cũng được dùng để chia gói. Thêm ba loại tham chiếu vào đó có thể chuyển mục từ gói chung sang gói riêng của chương, trong khi app đọc các loại này từ gói chung. Phần kiểm tra liên kết mới ở Gateway cần đi cùng thay đổi cách chia gói.
- Kiểm tra kiểu theo tệp đạt ở contracts, admin và mfe-path. Vitest đạt 11/11 ở `UnitLessonPage.test.tsx` và `LessonPreview.test.tsx`, 38/38 ở `visibility.test.ts`, `pathModel.test.ts`, `LessonDialogue.test.tsx` và `updateGate.test.tsx`. Thử tương thích schema bằng payload chương/bài có cờ mới. Chưa kiểm bằng APK đã phát hành hoặc phát hành thử qua Gateway.
