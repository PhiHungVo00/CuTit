# Thử thông báo cuộc gọi trên Android

**Bản thử độc lập, không thay thế app.** Cài APK debug `CuTit-ThuChuong.apk` do job “Thử chuông Android” tạo trên PR thử. Tên ứng dụng: **Cu Tít · Thử chuông**. Gỡ riêng khi thử xong. Không cài đè app học, không dùng tài khoản và không yêu cầu mạng, micro hay camera.

1. Mở ứng dụng, thử từ chối thông báo: hai nút gọi không hoạt động. Chọn **Cho phép thông báo**; nếu Android không hỏi lại, vào **Cài đặt thông báo** rồi bật quyền của ứng dụng thử.
2. Nhấn **Thử gọi thoại** hoặc **Thử gọi video**. Kéo thanh thông báo xuống, mở rộng mục “Mai · Bản thử”, chọn **Trả lời** hoặc **Từ chối**. Màn hình chỉ ghi nhận nút vừa chọn; không kết nối cuộc gọi. Có thể nhấn **Dừng chuông** hoặc chờ tự hết sau 45 giây.
3. **Thử lời mời đến sau khi hủy**: không có thông báo mới. Tắt kênh Cuộc gọi trong cài đặt hệ thống và quay lại: hai nút sẽ bị khóa. Bật lại kênh để thử tiếp.
4. Nếu không có tiếng, kiểm tra âm lượng chuông, chế độ im lặng/Không làm phiền và âm của kênh Cuộc gọi. Không cần đổi cài đặt của ứng dụng học.

**Đã dùng mã nào?** Gradle chép nguyên mã nhận dạng lời mời, nonce đóng/mở, dựng thông báo và tạo kênh của ứng dụng gốc trong đúng lần build, cùng hình và chuỗi thật. Chỉ dữ liệu mời/gác máy và màn hình nhận kết quả là riêng cho phòng thử. Bản này không thử FCM, kết nối WebRTC, định tuyến Capacitor, chuông trên máy khác hay chính sách riêng của từng hãng.

**Dựng lại:** từ gốc repo, JDK 21 và Android SDK 35:
```sh
apps/host-shell/android/gradlew -p tools/android-call-lab -PcallLab=true testDebugUnitTest assembleDebug
```
Không có biến thể release; module không được app thật tham chiếu. Không cung cấp thông tin ký, tệp Google Services hay khóa Firebase. Chỉ chạy `smoke.py` trên máy ảo dùng một lần do CI tạo: script từ chối phần cứng thật, thay đổi quyền thông báo của riêng ứng dụng thử trên máy ảo và ghi ảnh bằng chứng.
