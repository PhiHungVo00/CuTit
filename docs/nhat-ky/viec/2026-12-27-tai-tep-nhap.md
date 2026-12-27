# Nhận tệp nhập trước khi mở giao dịch

Phiên Claude điều phối (Remote Control), mã do agy Gemini Helium viết. Issue #451.

## Làm gì
- Nhận tệp vào thư mục tạm, sau đó mới mở giao dịch ngắn để ghi vào kho.

## Tệp
`apps/gateway/src/routes/admin/contentImport.ts`, `apps/gateway/test/content-import-slow-upload.test.mjs`

## Đã kiểm
- Test mới đỏ trước, xanh sau; các tệp `content-import*` 27/27.

## Chưa kiểm
- R2 và PostgreSQL thật trên máy.
