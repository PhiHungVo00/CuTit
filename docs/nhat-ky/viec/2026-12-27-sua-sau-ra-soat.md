# Sửa lỗi sau rà soát soạn bài (issue #445)

Phiên Claude điều phối; mã do agy (Gemini Helium high) viết, chỉ được đọc/sửa tệp; Claude chạy test.

## Đã làm
- Phát hành/hoàn tác: lỗi kho tệp khi dọn gói thừa chỉ ghi cảnh báo (`publish.ts`, test `content-release-cleanup.test.mjs`).
- `restore-smoke.mjs`: tranh mẫu nằm trong bản phát hành số 1.
- Màn soạn (`ItemEditor.tsx`): tắt Duyệt/Từ chối khi có sửa chưa lưu; tắt Lưu khi chưa sửa tranh (trừ tranh bị trả về). Ảnh: `anh/2026-12-27-man-soan-tranh.png` (dữ liệu giả). Chờ chủ dự án duyệt.

## Đã kiểm
- Test phát hành/soạn bài 32/32; test trang quản trị 125/125; `tsc -b` admin; `pnpm lint:boundaries`.
- Phần nạp dữ liệu mới của `restore-smoke.mjs` chạy với PGlite: tranh và âm thanh trả 200, 1 bản phát hành.

## Chưa kiểm / còn lại
- Chưa chạy cả bài diễn tập khôi phục (máy không có PostgreSQL). Chưa kiểm R2 thật.
- Các mục rà soát khác chờ PR đang giữ cùng tệp.
