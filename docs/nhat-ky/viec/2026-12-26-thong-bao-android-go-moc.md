# Thông báo Android theo bảng màu gỗ mộc

Phiên Codex trong thư mục CuTit-thong-bao, ngày 26/12/2026.

- `IncomingCallMessagingService.java` dùng `NotificationMessage` để đưa tên người gửi lên tiêu đề khi thân tin khớp mẫu có tên. Dòng xem trước giữ nguyên nội dung đã gửi, mẫu lạ giữ thân tin gốc và tiêu đề app.
- `IncomingCallNotification.java` và `CallForegroundService.java` dùng bố cục Android chuẩn với huy hiệu vẽ bởi `NotificationBadge`. `NotificationInitial` lấy chữ đầu và giữ dấu tổ hợp. Tài nguyên Android thêm hai ảnh Cu Tít, màu huy hiệu và ba vector.
- `packages/native/src/reminders.ts` gửi ba trường biểu tượng trên từng mốc nhắc học theo cách plugin Capacitor 7 tra tài nguyên. Test cầu nối nằm ở `packages/native/test/reminders-android.test.mjs`.
- `node node_modules/typescript/bin/tsc -b packages/shared packages/native` thành công. `node --test 'packages/native/test/**/*.test.mjs'` qua 67/67 ca.
- Hai lớp test JUnit có tổng cộng 9 ca. Đã thực thi cả 9 ca bằng trình chạy Java tạm qua `javac --release 8 -encoding UTF-8` và `java`, do workspace thiếu bộ chạy JUnit/Android offline. Pillow kiểm tra hai WebP 256 × 256 còn kênh alpha, lần lượt 13.552 và 15.504 byte. Chữ kem trên ba nền đạt 5,86:1–7,30:1. Ba vector đọc được dưới dạng XML và có kích thước 24dp.
- Claude rà mã, dựng APK debug và chạy JUnit qua Gradle: 36/36 đạt. Huy hiệu vẽ theo cỡ ảnh lớn của máy thay vì cố định 128 px.
- Thử trên máy ảo Android 15 với FCM thật và Gateway trên máy: tin nhắn, cuộc gọi đến, đang gọi, nhắc học, ở nền sáng, nền tối và màn hình khóa. Bấm Trả lời rồi vào cuộc gọi được 2/2 lần. Ảnh trước và sau: `docs/qa/thong-bao-android/thiet-ke-*.png`. Nhắc học được đặt lịch thẳng qua plugin với đúng tham số của `reminders.ts`, chưa đi từ màn đặt mục tiêu.
- Lượt chụp đầu, khi máy tính 100% CPU, máy ảo treo app và ba tin nhắn không hiện; chụp lại khi máy đỡ tải thì hiện đủ 3/3. Bản cũ cũng gặp một lần khi vừa mở lại app rồi ra màn hình chính, chưa tìm nguyên nhân chắc chắn.
- Chưa kiểm trên điện thoại thật và máy Xiaomi. Khi Android gộp nhiều thông báo của app thì ảnh lớn bị ẩn, do hệ thống quyết định.
- Phiên Codex phóng chân dung Cu Tít lên khoảng 112 đơn vị trong `NotificationBadge.java`, cắt tròn mịn bằng `BitmapShader` và chuyển chữ đầu người gửi xuống góc dưới phải. `testApkDebugUnitTest` đạt 44/44, API đồ họa tương thích minSdk 23 theo dữ liệu SDK. Lint offline thiếu phụ thuộc AndroidX Test và lượt thử vẽ trên máy ảo bị hệ thống dừng.
- Claude dựng lại APK, JUnit qua Gradle đạt, chụp lại trên máy ảo Android 15 với huy hiệu mới: tin nhắn 3/3, cuộc gọi đến 3/3, trả lời và vào cuộc gọi 2/2. Ảnh nhắc học giữ từ lượt trước vì phần đó không đổi.
- Chủ dự án xem cả hai bản và chọn bản đầu (chữ cái lớn, Cu Tít nhỏ ở góc), nên `NotificationBadge.java` và ảnh được trả về bản đó. Duyệt gộp ngày 26/12.
