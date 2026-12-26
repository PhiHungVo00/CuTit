# Thông báo Android theo bảng màu gỗ mộc

Phiên Codex trong thư mục CuTit-thong-bao, ngày 26/12/2026.

- `IncomingCallMessagingService.java` dùng `NotificationMessage` để đưa tên người gửi lên tiêu đề khi thân tin khớp mẫu có tên. Dòng xem trước giữ nguyên nội dung đã gửi, mẫu lạ giữ thân tin gốc và tiêu đề app.
- `IncomingCallNotification.java` và `CallForegroundService.java` dùng bố cục Android chuẩn với huy hiệu vẽ bởi `NotificationBadge`. `NotificationInitial` lấy chữ đầu và giữ dấu tổ hợp. Tài nguyên Android thêm hai ảnh Cu Tít, màu huy hiệu và ba vector.
- `packages/native/src/reminders.ts` gửi ba trường biểu tượng trên từng mốc nhắc học theo cách plugin Capacitor 7 tra tài nguyên. Test cầu nối nằm ở `packages/native/test/reminders-android.test.mjs`.
- `node node_modules/typescript/bin/tsc -b packages/shared packages/native` thành công. `node --test 'packages/native/test/**/*.test.mjs'` qua 67/67 ca.
- Hai lớp test JUnit có tổng cộng 9 ca. Đã thực thi cả 9 ca bằng trình chạy Java tạm qua `javac --release 8 -encoding UTF-8` và `java`, do workspace thiếu bộ chạy JUnit/Android offline. Pillow kiểm tra hai WebP 256 × 256 còn kênh alpha, lần lượt 13.552 và 15.504 byte. Chữ kem trên ba nền đạt 5,86:1–7,30:1. Ba vector đọc được dưới dạng XML và có kích thước 24dp.
- Chưa dựng APK, chạy JUnit qua Gradle hoặc xem khay sáng, khay tối và màn khóa trên thiết bị. Phần thay đổi native Android còn cần rà kiến trúc trước khi gộp.
