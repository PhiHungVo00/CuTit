# 29/12/2026 · Trang quản trị theo kịp web và app React Native

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/quan-tri-dong-bo-app-20261229`, từ main `c7cffa6b`.
- **Yêu cầu:** chủ dự án dặn 29/12: web, app và trang quản trị phải đồng bộ.

## Đã so
Quản trị đã đủ: 27 công tắc tính năng, hạn mức, trần AI, bảo trì, ép cập nhật và ghi chú cho bốn kênh (web, Google Play, APK, React Native), nội dung, sự kiện, thông báo hàng loạt, góp ý, báo cáo chat, khóa tài khoản, nhân sự, nhật ký.

## Thiếu và đã làm
1. **Không biết người học dùng app nào, bản nào**, nên không biết ép cập nhật sẽ ảnh hưởng bao nhiêu máy (nhất là lúc chuyển từ app Capacitor sang React Native). Nay `refresh_tokens` có `app_channel`, `app_build` (migration 0033), ghi theo header `x-app-channel`, `x-app-build` lúc cấp và làm mới phiên. Trang Số liệu có bảng "Người học đang dùng app nào" (phiên có dùng trong 30 ngày), chi tiết tài khoản có dòng "App đang dùng".
2. **Ảnh đại diện và tên hiển thị xấu** chỉ xử lý được bằng khóa cả tài khoản. Nay chủ app xem ảnh (địa chỉ ký 5 phút), gỡ ảnh, đặt lại tên. Mỗi thao tác ghi nhật ký, không chép tên cũ. Vai trò Hỗ trợ chỉ biết có ảnh hay không.
3. **Góp ý gửi từ iPhone bị từ chối** vì `platform` chỉ nhận `android`, `web`. Nay nhận thêm `ios`, và góp ý ghi kèm app đã gửi (`feedback_reports.app_channel`) để phân biệt React Native với Capacitor.
4. Trang Số liệu hiện mã kỹ thuật của năm công tắc mới. Nay có tên, và kiểu dữ liệu bắt phải đủ tên cho mọi công tắc.

## Lưu ý
- **Phải cập nhật Gateway** (chạy migration 0033) thì các mục 1, 2, 3 mới có tác dụng. Trang quản trị mới gọi Gateway cũ thì tự ẩn các phần này.
- Phiên có từ trước hiện là "Chưa rõ" tới lần làm mới kế tiếp (token truy cập hết hạn là làm mới).
- Header do máy khách tự khai, chỉ dùng để thống kê, không dùng để phân quyền.
- Tải dữ liệu cá nhân có thêm hai cột này.

## Còn lại
- Người học báo cáo ảnh, tên, nhóm hoặc cuộc gọi: hôm nay chỉ báo cáo được từ tin nhắn. Cần màn mới ở cả web và app, chờ chủ dự án duyệt thiết kế.
- Công tắc cho gợi ý kết bạn do nhánh `claude/goi-y-ket-ban-20261229` tự thêm.

**Cách kiểm:** test Gateway `admin-users`, `feedback`; test trang `UsersPage`, `MetricsPage`; e2e "chủ app thấy người học dùng app nào". Kết quả xem CI của PR.

**Khi gộp:** nhánh `claude/goi-y-ket-ban-20261229` cũng có migration số 0033 (`when` nhỏ hơn). Nhánh kia vào trước thì đổi của nhánh này thành 0034. Nhánh này vào trước thì nhánh kia phải đổi thành 0034 với `when` lớn hơn, nếu không drizzle bỏ qua.
