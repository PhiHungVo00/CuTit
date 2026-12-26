# Gọi thoại thử giữa web và Android

## Chuẩn bị

1. Dùng chung một Gateway và cơ sở dữ liệu cho web và app. Nếu cần chạy Gateway cục bộ, mở PowerShell ở gốc repo với cấu hình phát triển hiện có.

   ```powershell
   $env:PORT = '4030'
   $env:CHAT_ENABLED = 'true'
   pnpm --filter @vietlearning/gateway dev
   ```

2. Mở PowerShell khác ở gốc repo để chạy web. Dùng `http://localhost:3000` trong trình duyệt và giữ origin này trong cấu hình CORS của Gateway.

   ```powershell
   $env:VITE_GATEWAY_URL = 'http://localhost:4030'
   $env:VITE_CHAT_ENABLED = 'true'
   pnpm --filter @vietlearning/host-shell dev
   ```

3. Dùng hai hồ sơ trình duyệt riêng để đăng ký và đăng nhập hai tài khoản A và B. Mỗi tài khoản cần khai tuổi đủ 18 và tạo tên bạn bè trong mục **Bạn bè / Tin nhắn**. Từ A gửi lời mời theo tên bạn bè của B. Đăng nhập B để chấp nhận và kiểm tra hai tài khoản đã thấy nhau trong danh sách.
4. Giữ A trên web, mở cuộc trò chuyện riêng với B. Đóng tab web của B rồi đăng nhập B trong app Android `vn.edu.uit.becutit.rn`. Android Emulator dùng `http://10.0.2.2:4030` theo cấu hình mặc định. Với máy thật cùng mạng, dùng địa chỉ LAN của máy chạy Gateway và cổng 4030 trong cấu hình Gateway của app. Mở màn gọi thử và đợi danh sách bạn bè hiện A.

## Thử hai chiều

1. **Web → app.** Từ cuộc trò chuyện riêng trên web, chọn **Gọi thoại** rồi **Bắt đầu gọi**. Chọn nhận cuộc gọi trên app. Cấp quyền micrô ở mỗi phía khi hệ thống hỏi. Nói lần lượt ở cả hai đầu và xác nhận nghe được hai chiều.
2. **App → web.** Gác máy, chọn A từ danh sách bạn bè trên app rồi gọi. Trả lời và chọn **Vào cuộc gọi** trên web. Kiểm tra âm thanh, tắt/mở micrô trên app và thử gác máy từ mỗi đầu.
3. Thử từ chối cuộc gọi đến trên app. Trong cuộc gọi khác, rời màn gọi thử trên app và kiểm tra web nhận kết thúc, Android tắt chỉ báo micrô. Gọi lại để kiểm tra có thể mở cuộc gọi mới.
4. Trong lúc nói, xem log bằng `adb logcat -s ReactNativeJS` và tìm dòng chứa `CuTitCall`. Hai bộ đếm RTP `bytesSent` và `bytesReceived` cập nhật mỗi 2 giây và phải tăng khi âm thanh đi qua hai chiều.

Nếu cả hai đầu nhận lời mời nhưng âm thanh không kết nối, kiểm tra đường ICE giữa hai thiết bị. Mạng hạn chế UDP hoặc kết nối ngang hàng có thể cần TURN trong cấu hình phát triển của Gateway.
