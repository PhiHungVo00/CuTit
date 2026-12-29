# Cập nhật máy chủ thử lên main `debb4b11` (29/12)

Chủ dự án đồng ý ngày 29/12 lúc 15:04: cập nhật máy chủ cho các phần đã gộp (#515, #523, #527, #529, #537). Phần kết bạn (#533, #535) cập nhật lượt sau, khi đã gộp. Không gồm #551, #554, #555, #557.

## Trạng thái: chưa cài

Phiên đám mây không có khóa SSH của `becutit-kr` (khóa nằm trên máy tính chủ dự án, cổng 22 chỉ mở cho IP nhà). Bước cài phải chạy từ máy đó.

## Đã chuẩn bị

- Đối chiếu mã: máy chủ đang chạy gói mới nhất đã đóng trước đó là `thu-ha-tang-18-90aacc7f` (suy từ lượt đóng gói gần nhất, **kiểm lại bằng `readlink -f /opt/becutit/current`**).
- Gói mới: `thu-ha-tang-19-debb4b11`, lượt đóng gói `52479001651`, artifact `gateway-thu-ha-tang-19-debb4b11`. Ghép #119 không xung đột mã.
- Cơ sở dữ liệu đang có 33 migration, mã mới có 34. Migration `0033` chỉ thêm ba cột cho phép trống (`refresh_tokens.app_channel`, `refresh_tokens.app_build`, `feedback_reports.app_channel`), nên bản cũ vẫn chạy được sau khi migration đã áp: quay lui không cần khôi phục dữ liệu.
- Không cần biến môi trường mới. `local` là giá trị thêm cho `TTS_PROVIDER` và `CONTENT_TTS_PROVIDER`, không đặt.
- Web, app và trang quản trị bản cũ lẫn mới đều chạy được với máy chủ cũ và mới; trường mới đều không bắt buộc.
- Neon đã đủ 10 nhánh nên có thể không tạo thêm nhánh sao lưu được. Không xóa nhánh cũ. Dùng `becutit-backup.service` và `pg_dump` như lượt 27/12, hoặc một snapshot Neon của nhánh `thu-ha-tang`.

## Chỉ cài khi

1. CI của `debb4b11` xanh (lượt `52477197166`) và "Phát hành" của cùng commit xong.
2. Lượt đóng gói `52479001651` xanh, `sha256sum -c` đạt.
3. Không ai đang cập nhật hay phát hành nội dung trên máy chủ.

## Các bước trên máy chủ

1. Ghi lại bản đang chạy: `readlink -f /opt/becutit/current`.
2. Sao lưu: `sudo systemctl start becutit-backup.service` rồi xem nhật ký báo đạt; thêm một tệp `pg_dump` và chạy `pg_restore --list` đọc hết được; chép `/etc/becutit/gateway.env` thành `gateway.env.truoc-thu19-<giờ UTC>`. Không in nội dung tệp này.
3. Tải gói (`gh run download 52479001651 -n gateway-thu-ha-tang-19-debb4b11`), chép lên và cài bằng `update.sh` theo `2026-12-25-may-ao-dong-goi.md`.
4. Đổi `SENTRY_RELEASE` như lượt trước. Không bật thêm cờ.

## Kiểm sau khi cài

- `/healthz`, `/healthz/db` 200; `drizzle.__drizzle_migrations` có 34 dòng; dịch vụ không khởi động lại, nhật ký không có lỗi mới.
- Khách mới, làm mới token, đồng bộ, xuất và xóa tài khoản như lượt 27/12, dùng tài khoản thử rồi xóa.
- Trang quản trị: đủ 12 dòng dịch vụ, bảng "Người học đang dùng app nào" (cần chủ app đăng nhập).
- Ba bản sửa của Dots ở máy chủ (#501, #505, #509) có tác dụng, theo `2026-12-29-gop-5-ban-sua-dots.md`.

## Quay lại

Chạy `update.sh` với đúng gói cũ ở bước 1, trả `gateway.env` từ bản sao. Không cần khôi phục cơ sở dữ liệu.
