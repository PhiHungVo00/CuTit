# Cập nhật máy chủ thử lên main `ee8f587b` (30/12)

Phiên Claude trên máy chủ dự án, chủ dự án duyệt trong dự án CuTit ngày 30/12 ("Đồng ý cập nhật máy chủ thử"). Không sửa mã ứng dụng. Việc nhận ở #578.

## Trước khi làm

- Đang chạy `thu-ha-tang-20-5634617f`; không có tiến trình cập nhật hay phát hành nội dung nào khác.
- Định cài `f9bc6e65`, nhưng CI của commit đó bị hủy vì `main` nhận thêm #556, #558 (chỉ tài liệu). Đổi sang `ee8f587b`: CI đạt, lượt "Phát hành" web/APK đạt.
- Migration mới: `0034`, `0035`, chỉ thêm (2 bảng mới, cột `social_profiles.suggestible` mặc định `true`), không xóa bảng, cột hay dữ liệu.
- Không có biến môi trường mới; chỉ đổi `SENTRY_RELEASE`.

## Đã làm

- Gói `thu-ha-tang-21-ee8f587b` từ lượt "Đóng gói Gateway" `52674035587`, mã băm khớp.
- Sao lưu: `becutit-backup.service` (`becutit-20261230T041812Z`, DB và kho tệp, ngoài máy chủ), `pg_dump` `truoc-thu21-20261230T041834Z.dump` (`pg_restore` đọc hết được), bản sao `gateway.env.truoc-thu21-20261230T041834Z`.
- Thử `loadConfig` bằng cấu hình thật rồi mới cài (04:18 UTC). Script: `~/goi/thu-ha-tang-21/trien-khai-thu21.sh` trên máy chủ.

## Đã kiểm (cùng bộ kiểm trước và sau khi cài)

- `healthz`, `healthz/db` 200; 36 migration; bảng và cột mới có mặt; `NRestarts=0`; log từ lúc cài không có cảnh báo, lỗi hay 5xx.
- Khách mới, làm mới, đăng xuất, token cũ 401; sync ghi và gửi lại nhận là trùng; preferences, srs, export.
- Đổi tên hồ sơ, đặt và xóa ảnh đại diện (tài khoản khách); `GET /v1/me/profile-notices` 200 (trước khi cài: 404).
- `GET /v1/friends` 200; lời mời và gợi ý trả 403 cho khách (đúng luật; trước khi cài gợi ý là 404).
- Nội dung bản 17, một gói bài, tiếng ba miền; gia sư AI, STT; CORS app và admin, nguồn lạ không được.
- Tài khoản khách dùng để kiểm đã xóa.

## Chưa kiểm

- Gợi ý kết bạn, gửi/nhận lời mời, lời nhắc thật giữa hai tài khoản đã đăng ký (khách không dùng được).
- Đăng nhập quản trị và các màn quản trị, đăng nhập mật khẩu/Google, thư OTP, FCM, cuộc gọi, Live, tệp chat, ảnh, WebSocket, app trên máy thật.
- Khôi phục thử từ bản sao lưu.

## Lưu ý

- Gợi ý kết bạn đang bật theo mặc định (vì chat đang bật); tắt ở trang quản trị, cài đặt `friendSuggestions`.

## Quay lại

1. Trả `gateway.env` từ bản `truoc-thu21`.
2. Trỏ `/opt/becutit/current` về `releases/thu-ha-tang-20-5634617f`, khởi động lại `becutit-gateway`.

Không cần khôi phục cơ sở dữ liệu (suy từ việc migration chỉ thêm; chưa chạy thử lùi).
