# Sửa phát hiện rà soát React Native

- Ngày 27/12/2026. Phiên Codex. Việc #412 / PR #413.
- Đối chiếu báo cáo rà soát (giữ ngoài repo) với mã hiện tại. Nhật ký ở đây theo phạm vi chỉ sửa `apps/mobile`.

| Phát hiện | Thay đổi |
| --- | --- |
| B1 | Kho phiên dùng Android Keystore và iOS Keychain. Đọc bản cũ từ AsyncStorage, ghi thành công vào kho bảo mật rồi mới xóa bản cũ. Những thao tác đọc, ghi và đăng xuất chạy tuần tự. |
| B2, B3 | Android nhận `-PgatewayUrl=...`, `GATEWAY_URL` hoặc `VITE_GATEWAY_URL`. Debug mặc định dùng `http://10.0.2.2:4030`. Release yêu cầu HTTPS và bật R8. iOS đọc build setting `GATEWAY_URL` qua Info.plist, với mặc định localhost cho Debug. Việc ký release nằm ngoài phạm vi. |
| B4, B5, B6, B9 | Hộp đồng ý video dùng nội dung theo web. Ứng dụng kiểm tra quyền camera, URL phát âm thanh và WebSocket Live. Chi tiết lỗi remote chỉ xuất hiện lúc phát triển. |
| B7, B8 | Sao chép mã qua clipboard nhạy cảm với thời hạn 60 giây. Android chỉ xóa theo hẹn khi hệ điều hành cho ứng dụng kiểm tra nội dung đang có. Bỏ quyền Bluetooth không dùng ở ứng dụng, cập nhật mô tả quyền iOS. |
| L1, L2, L6, L7, R3, R5 | Quản lý media và WebSocket theo vòng đời cuộc gọi. Dọn phiên và thiết bị khi mất kết nối. Theo dõi lần mở camera, giải phóng Surface, chống mở hai mic đồng thời và kiểm tra trạng thái AudioTrack. Tránh thu hồi bitmap đang vẽ. |
| L3, L4, L5, R7 | Giữ dữ liệu cũ khi đọc lỗi, lưu theo thứ tự, báo lỗi lưu và thử lại. Đồng bộ dừng lượt gửi khi máy chủ không xác nhận sự kiện nào; dừng khởi động muộn sau khi đã hủy. |
| L8, R1, R2, R4, R6, R8, R9 | Dọn mic chat, tệp tạm và timer; xử lý giới hạn ghi âm; sửa phân trang và thống kê lượt luyện; chặn WAV quá ngắn; dùng audio focus khi thu; thêm ABI ARM64. Nhãn tài khoản hiện đã hiển thị “Tài khoản”. Xuất JSON lớn và trang hướng dẫn xóa tài khoản chưa xử lý trong đợt này. |
| NT7 | Dùng bản transport hiện tại trong mobile để bỏ import trực tiếp từ MFE khác theo giới hạn chỉ sửa mobile. |

Kiểm thử trên Windows với JDK 21 và Android SDK. `npx tsc --noEmit -p .`, `npx jest` (68 ca) và `.\gradlew.bat :app:compileDebugKotlin` đều qua. Gradle từ chối URL HTTP cho release và tác vụ :app:minifyReleaseWithR8 qua với URL HTTPS mẫu. Info.plist qua kiểm tra cú pháp. Chưa chạy trên thiết bị/emulator hoặc build iOS.

Tài liệu tham khảo [Android Keystore](https://developer.android.com/privacy-and-security/keystore) và [Apple Keychain](https://developer.apple.com/documentation/security/keychain_services).
