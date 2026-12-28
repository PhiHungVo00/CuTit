# Tính đúng tổng phút học trong Tiến độ

Nền kiểm tra là main `15e19ae8`. Màn Tiến độ cộng số giây của bảy ngày rồi làm tròn tổng một lần. Ví dụ, bảy ngày học 29 giây mỗi ngày cho tổng 203 giây và hiển thị 3 phút. Nếu có hoạt động nhưng tổng làm tròn còn 0 phút, màn vẫn hiện biểu đồ. Cách làm tròn của từng cột, bố cục và theme sáng được giữ nguyên.

- `apps/mfe-learner/src/progress/stats.ts` giữ cả giây gốc và phút đã làm tròn cho từng ngày.
- `apps/mfe-learner/src/progress/ProgressScreen.tsx` tính tổng phút và trạng thái không có hoạt động từ số giây.
- `stats.test.ts` và `ProgressScreen.test.tsx` kiểm giây gốc, tổng 203 giây, loại ngày thứ tám và ngày có học dưới 30 giây.

Cài pnpm 12.9.1 theo lockfile. Ba ca hồi quy mới thất bại trên mã cũ. Sau khi sửa, toàn bộ kiểm thử gói người học đạt 248/248, kiểm tra TypeScript và `git diff --check` đạt. Chưa chạy trên thiết bị hoặc môi trường triển khai.
