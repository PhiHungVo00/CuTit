# Lưu lại được sau khi bản sửa bị trả về

Phiên Claude điều phối (Remote Control), mã do agy Gemini Helium viết. Issue #452.

## Làm gì
- Sửa lỗi lưu mục đã duyệt sau khi bản sửa bị trả về luôn báo 409.

## Tệp
`apps/gateway/src/services/content/workflow.ts`, `apps/gateway/test/content-save-after-reject.test.mjs`

## Đã kiểm
- Test mới đỏ trước, xanh sau; test quản trị nội dung và phát hành 50/50.

## Chưa kiểm
- PostgreSQL thật trên máy (CI chạy).
