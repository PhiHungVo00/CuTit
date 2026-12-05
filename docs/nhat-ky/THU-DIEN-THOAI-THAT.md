# Thử trên điện thoại thật (05–06/12/2026)

**Môi trường:** điện thoại Xiaomi 2511FPC34G, Android 16, nối USB; APK debug flavor `play` build từ `origin/main` (`b1d72c7`); Gateway trên máy tính, cổng 4031, PGlite trong bộ nhớ, khóa lấy từ `~/.becutit/gateway.env`, `MAIL_PROVIDER=none`; điện thoại và máy ảo tới Gateway bằng `adb reverse`. Máy thứ hai là AVD `BeCuTit_Pixel_API35`. Chỉ tài khoản thử. **Chưa sửa lỗi nào.**

## Đạt
| Mục | Cách kiểm |
|---|---|
| Cài app (phải bật "Cài đặt qua USB") | `adb install` |
| Tạo tài khoản khách lần đầu | log `POST /v1/auth/guest` 200 |
| Đăng ký, đăng nhập, đăng xuất (điện thoại) | điều khiển WebView + log Gateway |
| Đặt lại mật khẩu bằng mã dự phòng, rồi đăng nhập mật khẩu mới | như trên |
| Khôi phục tài khoản khách bằng mã khôi phục (điện thoại → máy ảo) | giao diện báo đã khôi phục, phương ngữ đúng |
| Đồng bộ tùy chỉnh điện thoại → máy ảo | phương ngữ, giọng, nhân vật khớp |
| Giọng đọc "Nghe thử" | người dùng: nghe rõ tiếng Việt |
| Micro luyện phát âm | người dùng: có ghi và chấm |
| Camera từ vựng | người dùng: có hình, nhận ra đồ vật; `/v1/vision/label` 200 |
| Hội thoại bằng giọng nói | `/v1/speech/transcribe`, `/v1/chat/turn` 200 (xem hạn chế 1) |
| Kết bạn bằng tên | gửi, nhận, chấp nhận |
| Gọi video giữa điện thoại và máy ảo | người dùng: có thấy hình (không nói rõ bên nào) |
| Gọi thoại máy ảo → điện thoại | người dùng: lời mời hiện, nối được (không có tiếng chuông) |

## Lỗi và phản hồi tìm được
Nguyên nhân ghi "chưa rõ" nghĩa là chưa điều tra.

1. **Hội thoại bằng giọng:** nói xong phải bấm micro lần nữa mới ghi nhận (người dùng thấy chưa thông minh).
2. **Gọi Cu Tít (`/goi-thoai`) thoại không ổn định.** `gateway.env` hiện không cấu hình nhà cung cấp TTS nên `POST /v1/speech/synthesize` trả 503 (cấu hình thật trên máy dev cũng vậy); liên hệ với việc không ổn định thì chưa kiểm. Lần gọi đầu hỏng trùng lúc đường USB có thể đã rớt.
3. **Gọi Cu Tít video không dùng được:** người dùng báo "chưa nhận, thử lại". Trong lúc đó không có yêu cầu `transcribe` nào tới Gateway; logcat có `CameraDevice-JV-1: Device error received, code 3` (lúc 00:01:11, có thể chỉ là lúc đóng camera). Nguyên nhân chưa rõ.
4. **Không đổi được camera trước/sau** (đọc mã: không có nút đổi; Camera từ vựng chỉ xin `facingMode: environment`).
5. **Không có đường vào chat/gọi 1-1 với bạn mới kết:** danh sách Tin nhắn trống. `createDm` chỉ được gọi từ màn chọn bạn của nhóm (`mfe-social/src/groups/FriendPicker.tsx`). Phải tạo nhóm thì cuộc 1-1 mới xuất hiện.
6. **Đặt tên bạn bè ở Tin nhắn báo "Chưa lưu được, hãy thử lại"** khi chưa đặt tên hiển thị ở màn Bạn bè: Gateway trả 409 `display_name_required`, `HandleSetup.tsx` không xử lý mã này.
7. **Cuộc gọi đến không có tiếng chuông** (đọc mã: không thấy phát âm chuông khi app đang mở).
8. **Kẹt "Bạn đang trong một cuộc gọi khác":** từ 00:15 `POST /v1/calls` trả 409 liên tục; đóng hẳn app ở cả hai máy rồi mở lại vẫn vậy. Trước đó đường USB rớt và máy ảo đầu tiên biến mất khỏi `adb`. Trong log, hai cuộc trước đó (bắt đầu 00:07:38 và 00:08:03) đều có người vào (`join`) nhưng mỗi cuộc chỉ có một `/leave` (dữ kiện, chưa phải chẩn đoán: bên kia có thể rời qua WebSocket). Cuộc 00:15:51 được tạo rồi rời sau 2 giây. Nguyên nhân chưa rõ; mã chỉ tự dọn cuộc gọi đã có người vào sau 6 giờ (`staleCallHours`).
9. **Không gửi được ảnh trong chat** (người dùng). Không có yêu cầu tải ảnh nào tới Gateway. Logcat ngay sau khi chọn ảnh:
   ```
   00:18:25.455 E/ActivityThread: fail in deliverResultsIfNeeded java.lang.NullPointerException:
     Attempt to invoke virtual method 'java.lang.String android.os.Bundle.getString(java.lang.String)' on a null object reference
   00:18:25.456 D/Capacitor: Unable to find a Capacitor plugin to handle requestCode, trying Cordova plugins
   00:18:25.474 D/Capacitor: Handling local request: https://localhost/assets/prepareImage-*.js
   ```
   Chưa rõ dòng NPE có phải nguyên nhân hay chỉ là log của máy.
10. **Mất nhạc nền** (người dùng báo trong lúc thử gọi). Chưa rõ lúc nào mất.
11. **Thiết kế cuộc gọi:** người dùng thấy giống Google Meet, không giống cuộc gọi bình thường; khó chịu nhất ở **màn gọi đến** và **bố cục màn đang gọi**.
12. Nhận diện đồ vật: ảnh chỉ có bàn phím nhưng trả cả "bàn phím" và "laptop".

Logcat có thêm `Capacitor plugin "PushSupport" already registered` (cảnh báo, chưa xem).

## Chưa kiểm được
- Nghe hai chiều trong cuộc gọi giữa hai thiết bị (máy ảo đầu tắt tiếng; tới máy ảo có tiếng thì bị lỗi 8).
- Gọi qua TURN: không xác định cuộc gọi đi đường nào.
- Thông báo đẩy khi app đóng, Doze, tai nghe/Bluetooth, gọi qua mạng khác Wi-Fi.
- Máy khác có bị đăng xuất sau khi hết hạn access token khi đặt lại mật khẩu hay không (ngay sau đó vẫn đồng bộ được).

## Lưu ý khi thử lại
- Đường `adb reverse` mất mỗi khi cáp USB nối lại, app báo mất mạng: chạy lại `adb -s <serial> reverse tcp:<cổng> tcp:<cổng>`.
- Một APK dùng cho cả hai máy: build với `VITE_GATEWAY_URL=http://127.0.0.1:<cổng>` và `adb reverse` trên từng máy.
- Muốn thử tiếng: bỏ `-no-audio`, thêm `-allow-host-audio`.
