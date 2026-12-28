# Câu báo đúng khi màn nhập phải chờ

Phiên Claude điều phối (Remote Control), mã do agy Gemini Helium viết. Issue #453.

## Làm gì
- Hàng chờ đầy hoặc hết lượt nhập AI hiện câu riêng thay cho câu của màn đăng nhập.

## Tệp
`apps/admin/src/content/import/ImportPage.tsx`, `copy.ts`, `ImportPage.busy.test.tsx`

## Đã kiểm
- Test quản trị 146/146, `tsc -b`, ảnh trước/sau với dữ liệu giả (`anh/2026-12-27-man-nhap-hang-cho.png`).

## Chưa kiểm
- Máy chủ thật, e2e quản trị trên máy.
