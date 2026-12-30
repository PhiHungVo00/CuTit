# Sửa lỗi sau rà soát soạn bài (issue #445)

Phiên Claude điều phối; mã do agy (Gemini Helium high) viết, chỉ được đọc/sửa tệp; Claude chạy test.

## Đã làm
- Phát hành/hoàn tác: lỗi kho tệp khi dọn gói thừa chỉ ghi cảnh báo (`publish.ts`, test `content-release-cleanup.test.mjs`).
- `restore-smoke.mjs`: tranh mẫu nằm trong bản phát hành số 1.
- Màn soạn (`ItemEditor.tsx`): tắt Duyệt/Từ chối khi có sửa chưa lưu; tắt Lưu khi chưa sửa tranh (trừ tranh bị trả về). Ảnh: `anh/2026-12-27-man-soan-tranh.png` (dữ liệu giả). Chờ chủ dự án duyệt.
- Nhập ZIP đổi tệp tranh đã duyệt: tạo bản nháp chờ duyệt (`import/accept.ts`).
- Âm thanh công khai: tệp không có dòng quản trị, không thuộc bản phát hành hay gói mang sẵn thì chỉ phục vụ từ kho TTS.
- Đường tải tranh/âm thanh: nhớ danh sách tệp công khai trong bộ nhớ, không quét lại mỗi lần gọi.
- Hai đường tải gói: nhớ dữ liệu theo số bản phát hành; các yêu cầu đồng thời dùng chung một lần nạp.

## Đã kiểm
- Trọn test Gateway 1320 đạt, 2 hỏng (`backup-azure.test.mjs`, máy không có `pg_dump`), 16 bỏ qua; test trang quản trị 125/125; `tsc -b` admin; `pnpm lint:boundaries`.
- Phần nạp dữ liệu mới của `restore-smoke.mjs` chạy với PGlite: tranh và âm thanh trả 200, 1 bản phát hành.

## Chưa kiểm / còn lại
- Chưa chạy cả bài diễn tập khôi phục (máy không có PostgreSQL). Chưa kiểm R2 thật.
- Ba mục rà soát còn lại chờ PR #444, #401, #437, #379 đang giữ cùng tệp.
