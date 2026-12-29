# 29/12/2026 · App React Native: ba bài kiểm trên máy ảo còn đỏ

- **Phiên:** Claude (kênh đồ-án-mobile), chủ dự án giao "tiếp quản dev tiếp". Nhánh `claude/rn-hoan-thien-20261229`, tách từ #413 (`d802dd87`) và đã gộp `main` `71f08a29` (#499).
- **Vì sao:** ở `d802dd87` CI chính xanh, nhưng ba workflow riêng của RN đỏ. Đọc log từng lượt để tìm nguyên nhân, không nới điều kiện đạt.

| Bài kiểm | Nguyên nhân đọc từ log | Sửa |
|---|---|---|
| Cài đè giữ dữ liệu Android | `run-upgrade.mjs` bắt APK instrumentation phải có `versionCode`, Android Gradle để trống trường này nên dừng trước khi cài | Cho APK test để trống; app cũ và mới vẫn bắt buộc có và phải tăng |
| iOS: đăng ký, đăng nhập | Ô nhập báo đủ số lần đổi chữ nhưng nội dung cuối bị thiếu: ô `value` bị ghi lại chữ cũ khi JS vẽ chậm hơn tay gõ | `AuthTextInput`: trên iOS ô tự giữ chữ, chỉ dựng lại khi màn chủ động đặt hoặc xóa. Android giữ nguyên |
| Smoke Android: micro ảo | Emulator không mở cổng gRPC 8554 khi thiếu `-grpc` | Bật `-grpc 8554`, chặn trước mọi gói không đến từ loopback, vẫn đòi token và đúng tiến trình |

- **Đã kiểm trên máy:** hàm nhận cổng của `virtual-mic.py` với 5 trường hợp, cú pháp YAML. Phiên này không tải được thư viện npm nên Jest, kiểu và máy ảo chạy trên CI của PR.
- **Chưa kiểm:** điện thoại thật, iPhone thật, bản RN ký thật. Kết quả CI ghi bổ sung bên dưới.

## Kết quả CI

- `60b6e58b`, smoke Android (run 52449307772): emulator đã mở cổng gRPC, nhưng bước kiểm cổng báo `listener-not-loopback`. gRPC gắn 127.0.0.1 qua socket hai ngăn xếp nên `ss` in `[::ffff:127.0.0.1]`, và Python trước 3.13 không coi địa chỉ dạng này là loopback. Đã quy về IPv4 trước khi kiểm; địa chỉ ngoài máy vẫn bị từ chối (thử 7 dạng địa chỉ). Log giờ in loại địa chỉ đang nghe để lần sau đọc được ngay. Nguyên nhân này suy từ mã, chờ lượt CI sau xác nhận.
- `ded80d90`, cài đè (run 52451680262): app cũ cài, tạo dữ liệu và nâng cấp được, nhưng bản thử chết ngay lúc mở với `NoClassDefFoundError: androidx.tracing.Trace`. R8 của bản release cắt lớp mà AndroidX Test cần, vì APK instrumentation không mang theo thư viện đã có trong app. Đã thêm luật giữ lớp chỉ dùng khi `rnMigrationFixture=true`; bản phát hành không đổi.
- `b4fe1f34` và `810b9187`, iOS: bỏ `value` khỏi ô nhập thì ô mật khẩu ở màn đăng nhập đã giữ đủ chữ (2/2 lượt), nhưng ô mật khẩu mới ở màn đăng ký vẫn mất chữ, ô tên thỉnh thoảng mất ở lượt gõ đầu. Lượt sau: ô không nhận cập nhật thuộc tính nào khi đang gõ (viền chuyển ra khung ngoài), và log ghi thêm mỗi lần đổi là nối, bớt hay bị thay để biết chữ mất ở bước nào.
