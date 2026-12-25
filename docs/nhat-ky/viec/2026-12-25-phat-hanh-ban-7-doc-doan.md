# Phát hành kho bài bản 7 và đọc đoạn cuối chương u0d–u0g

Phiên: Claude Code trên máy (nhận từ luồng dự án). Issue: #393.

## Phát hành bản 7 (25/12, 21:25)
- Chủ dự án nhắn "phát hành". Thêm 5 chương u0b, u0d–u0g và 732 câu tiếng; không cập nhật, không khởi động lại Gateway.
- Sao lưu bảng `content_*` ra tệp trước khi ghi.
- Đã kiểm: manifest bản 7; 11/11 gói bài khớp mã băm; 15 gói tiếng đủ 732 câu, tải thử 15 tệp khớp; app.becutit.me hiện 10 chương, mở bài u0dl1 tải tiếng 200.
- 114 câu dùng lại tiếng đã duyệt trước đó (khác tệp mới dựng). Trong đó có 4 từ đuôi c, t, ch: mặc, ngọt, nước, sách. Chưa nghe lại.

## Đọc đoạn (chờ chủ dự án duyệt chữ)
- OpenCode DeepSeek hết lượt miễn phí, agy Sonnet hết lượt (khoảng 3 ngày); Claude tự viết theo ngoại lệ tới 31/12 (không đổi giao diện).
- 4 truyện st4–st7, bài cuối `u0dl13`, `u0el15`, `u0fl12`, `u0gl7`; dùng dạng `story` có sẵn.
- Test mới `packages/content/test/doc-doan.test.mjs`: chỉ chữ và vần đã học, cả 3 miền.
- Gateway: bài nhập môn vẫn không tính XP kiểm chứng (một dòng trong `verifiedXpQuestions.ts`; có hiệu lực sau khi cập nhật Gateway).
- Đã chạy: content 74/74, mfe-path, exercises, contracts course-bundle, gateway verified-xp 13/13, lint:boundaries. Chưa chạy: e2e, size-limit (để CI), xem trên app (đã làm sau, xem dưới), trang quản trị (đã làm sau).
- Chưa dựng tiếng, chưa phát hành (cần duyệt riêng).
- Đổi câu hỏi đầu của cả 4 đoạn (tiêu đề lộ đáp án).
- Đã xem trên máy (Gateway bộ nhớ, khung 412×915), ảnh ở `docs/nhat-ky/anh/2026-12-25-doc-doan/`. Thấy nút "Trả lời câu hỏi" chữ tối trên nền xanh đậm, khó đọc (thành phần `StoryExercise` có sẵn, chưa sửa).
- Quản trị: trình soạn bài thêm được dạng `story` và trình soạn truyện dùng schema chung, không giới hạn chương (đọc mã, chưa bấm thử).

## Sửa sau khi chủ dự án xem ảnh (25/12, 22:04)
- Chủ dự án duyệt chữ 4 đoạn ("có thể gộp", nhớ sửa lỗi). Sửa trong `StoryExercise`: chữ nút trên nền xanh thành trắng (`.cu button{color:inherit}` không nằm trong layer nên đè lớp Tailwind, phải dùng `text-accent-ink!`); ẩn tên người đọc khi cả đoạn chỉ có một người. Thêm test.
- Chụp lại `release.json` (CI `core` đỏ vì `contentHash` cũ). Test contracts, content, exercises, mfe-path xanh.
- Ảnh trước/sau: `docs/nhat-ky/anh/2026-12-25-doc-doan/so-sanh-sua-loi.png` (ảnh `diCho`, `vanDe`, `veQue` là ảnh cũ trước khi sửa).
- **Chưa gộp:** ngân sách "GĐ1 Dữ liệu khóa A1 (lazy)" đo 23 kB, trần 21,8 kB (vượt 1,2 kB do 4 đoạn mới). Chủ dự án đã dặn không nâng; bỏ `reviewed`/`license`/`credit` khi build chỉ bớt khoảng 0,4 kB (đo thử, chưa làm). Đang hỏi.

## Gỡ vướng ngân sách gói (25/12, khuya)

- Chủ dự án trả lời "nâng": trần gói "GĐ1 Dữ liệu khóa A1" 21,8 → 23,2 kB (đo 23 kB, gói lười), chỉ gói này. Sửa `apps/host-shell/.size-limit.cjs`, gộp `origin/main` vào nhánh.
- Gộp vào `main` thì workflow Phát hành tự đăng web và APK. Kho bài trên máy chủ (nguồn bài khi có mạng) và Gateway chưa đổi; tiếng 3 miền chưa dựng.
