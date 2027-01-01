# Làm gọn trang quản trị (#644)

Phiên Claude điều phối, 01/01/2027.

- Đã làm: đọc mã các màn quản trị và luật phụ thuộc công tắc của Gateway; bổ sung đặc tả `docs/superpowers/specs/2027-01-01-quan-tri-gon-menu.md` (3 chỗ đổi, cây công tắc, bảng vai trò, thứ tự giao việc). Nhánh `claude/project-thread-rwy8z7`, tách từ `claude/project-thread-monz4p`.
- Chưa làm: chưa có dòng mã tính năng nào, chưa chạy test, chưa chụp ảnh.
- Đang vướng: chế độ tự động chặn chạy Codex không sandbox.

## Đã làm tiếp (02/01, agy viết mã, Claude chạy kiểm và rà)
- Thay dòng "chưa có mã tính năng" ở trên: đã làm đủ đặc tả. Codex không chạy được (chế độ tự động chặn), chủ dự án chọn agy chỉ sửa tệp.
- Menu 5 mục, Tổng quan, Tính năng & giới hạn theo nhóm cha con, Nhật ký có tên và lọc người làm, công tắc tạm đóng đăng ký (Gateway, web, React Native).
- Đã chạy: build cả dự án, test trang quản trị 215/215, e2e quản trị 29 qua 1 bỏ qua (sự kiện nhóm tắt cờ), lint:boundaries.
- Test Gateway `backup-azure` đỏ trên máy Windows (thiếu pg_dump), không đụng tệp liên quan.
- Rà bảo mật: đăng ký bị chặn ở máy chủ (chỉ `/v1/auth/register` tạo tài khoản mật khẩu); nhật ký chỉ chủ app đọc, không trả email.
- Cần cập nhật máy chủ: Gateway (nhật ký, công tắc đăng ký) và trang quản trị. Không cần migration.
- Mỗi lần mở trang quản trị gọi thêm tối đa 7 API đếm việc; e2e phải nâng trần 120/phút trong Gateway thử.
- Chưa làm: chưa thử trên máy Android thật phần báo đóng đăng ký.

## 02/01/2027: CI đỏ ở Jest React Native

- `android-smoke` đỏ vì mock phiên trong `LoginScreen.registration.test.tsx` chưa sẵn sàng lúc `session.ts` nạp (hoisting). agy sửa tệp test, giữ đủ 4 ca.
- Đã kiểm trên máy: `apps/mobile` typecheck đạt; Jest 88/88 bộ, 886 đạt, 5 bỏ qua sẵn có.
- Chưa kiểm: APK và smoke trên máy ảo Android (chờ CI).
