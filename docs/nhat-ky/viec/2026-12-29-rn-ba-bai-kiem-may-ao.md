# 29/12/2026 · App React Native: ba bài kiểm trên máy ảo còn đỏ

- **Phiên:** Claude (kênh đồ-án-mobile), chủ dự án giao "tiếp quản dev tiếp". Nhánh `claude/rn-hoan-thien-20261229`, tách từ #413 (`d802dd87`) và đã gộp `main` `71f08a29` (#499).
- **Vì sao:** ở `d802dd87` CI chính xanh, nhưng ba workflow riêng của RN đỏ. Đọc log từng lượt để tìm nguyên nhân, không nới điều kiện đạt.

| Bài kiểm | Nguyên nhân đọc từ log | Sửa |
|---|---|---|
| Cài đè giữ dữ liệu Android | `run-upgrade.mjs` bắt APK instrumentation phải có `versionCode`, Android Gradle để trống trường này nên dừng trước khi cài | Cho APK test để trống; app cũ và mới vẫn bắt buộc có và phải tăng |
| iOS: đăng ký, đăng nhập | Ô nhập báo đủ số lần đổi chữ nhưng nội dung cuối bị thiếu: ô `value` bị ghi lại chữ cũ khi JS vẽ chậm hơn tay gõ | `AuthTextInput`: trên iOS ô tự giữ chữ, chỉ dựng lại khi màn chủ động đặt hoặc xóa. Android giữ nguyên |
| Smoke Android: micro ảo | Bản ghi im lặng, audio HAL của máy ảo báo `pcmRead failure` liên tục khi đặt `QEMU_AUDIO_DRV`/`QEMU_PA_*` hoặc bơm mic qua gRPC | Bỏ cả hai: `-audio pa` với `PULSE_SOURCE=cutit.monitor` và `hostmicon`; gỡ `virtual-mic.py` |

- **Đã kiểm trên máy:** cú pháp YAML và shell. Phiên này không tải được thư viện npm nên Jest, kiểu và máy ảo chạy trên CI của PR.
- **Chưa kiểm:** điện thoại thật, iPhone thật, bản RN ký thật. Kết quả CI ghi bổ sung bên dưới.

## Kết quả CI

- `60b6e58b`, smoke Android (run 52449307772): emulator đã mở cổng gRPC, nhưng bước kiểm cổng báo `listener-not-loopback`. gRPC gắn 127.0.0.1 qua socket hai ngăn xếp nên `ss` in `[::ffff:127.0.0.1]`, và Python trước 3.13 không coi địa chỉ dạng này là loopback. Đã quy về IPv4 trước khi kiểm; địa chỉ ngoài máy vẫn bị từ chối (thử 7 dạng địa chỉ). Log giờ in loại địa chỉ đang nghe để lần sau đọc được ngay. Nguyên nhân này suy từ mã, chờ lượt CI sau xác nhận.
- `ded80d90`, cài đè (run 52451680262): app cũ cài, tạo dữ liệu và nâng cấp được, nhưng bản thử chết ngay lúc mở với `NoClassDefFoundError: androidx.tracing.Trace`. R8 của bản release cắt lớp mà AndroidX Test cần, vì APK instrumentation không mang theo thư viện đã có trong app. Đã thêm luật giữ lớp chỉ dùng khi `rnMigrationFixture=true`; bản phát hành không đổi.
- `b4fe1f34` và `810b9187`, iOS: bỏ `value` khỏi ô nhập thì ô mật khẩu ở màn đăng nhập đã giữ đủ chữ (2/2 lượt), nhưng ô mật khẩu mới ở màn đăng ký vẫn mất chữ, ô tên thỉnh thoảng mất ở lượt gõ đầu. Lượt sau: ô không nhận cập nhật thuộc tính nào khi đang gõ (viền chuyển ra khung ngoài), và log ghi thêm mỗi lần đổi là nối, bớt hay bị thay để biết chữ mất ở bước nào.
- Smoke Android, sau khi qua được bước gRPC (`b4fe1f34`, `0f83a7b7`): bản ghi vẫn im lặng, HAL lỗi đọc 75 đến 84 lần mỗi lượt, y như phần lớn các lượt trước. Thử riêng trên nhánh tạm `claude/thu-mic-may-ao-20261229` (không gộp) với chính APK và bài preflight: 7 máy ảo không có biến `QEMU_*` ghi được tiếng 21/21 lượt; 2 máy có biến đó hỏng 2/6 lượt với đúng lỗi HAL cũ. Số nhân CPU, khởi động lại HAL hay chờ máy rảnh không tạo khác biệt.
- `a7ccb8d2`, cài đè (run 52455782988): hết chết tiến trình, bài kiểm chạy thật nhưng dấu hoàn tất chuyển dữ liệu không xuất hiện sau 90 giây. Chưa biết nguyên nhân; lượt sau in mã lý do app giữ lại (`CUTIT_LEGACY_UPGRADE blocked <mã>`) và log của React Native.
- `a7ccb8d2`, iOS (run 52455783808): log từng lần đổi chữ cho thấy ô mật khẩu đăng nhập nối đủ 43/43, còn ô mật khẩu mới có 42/43 lần bị thay cả nội dung. Khác biệt duy nhất giữa hai ô là `newPassword`, nên nghi gợi ý mật khẩu mạnh của iOS trên Simulator, không phải mã app. Lượt sau tắt AutoFill của riêng Simulator để xác nhận. Ô tên vẫn mất vài ký tự ở lượt gõ đầu, lượt hai đủ.
- **Chưa kiểm được ở đây:** gõ mật khẩu tự chọn trên iPhone thật khi iOS đang hiện gợi ý mật khẩu mạnh.
- `d89096aa` và `31d97213`, cài đè: app giữ lại bản nâng cấp với mã `legacy-origin-unavailable`, chi tiết `page-origin`. Đây là **lỗi thật của app mới**, không phải của bài kiểm: trình đọc dữ liệu cũ chặn mọi yêu cầu của WebView, kể cả trang trống do chính nó nạp (Android đưa trang đó qua `shouldInterceptRequest` dưới dạng `data:`), nên người cài đè từ app cũ sẽ luôn kẹt ở màn "Tạm dừng nâng cấp". Đã cho riêng trang đó đi qua ở cả hai trình đọc, mọi thứ khác vẫn chặn. Nguyên nhân suy từ mã và mã lỗi, chờ lượt sau xác nhận.
- `1502a210`, iOS: tắt gợi ý mật khẩu mạnh của Simulator thì ô mật khẩu đăng ký nhận đủ từng ký tự (toàn `append`, trước đó 42/43 lần bị thay). Đăng ký, tắt mở app, đọc phiên từ Keychain đều đạt lần đầu. Còn đỏ ở nút Đăng xuất, xem `2026-12-29-rn-khach-dang-nhap.md`. Trên iPhone thật, tự gõ mật khẩu khi iOS đang gợi ý mật khẩu mạnh vẫn cần thử tay.
- `d89096aa`, Android (run 52457824793): **lần đầu chạy hết toàn bộ bài kiểm màn hình**. Micro ghi được tiếng thật (rms 0,657), đăng ký, đăng xuất, đăng nhập, giữ phiên, bài tập nạp động, 57 trên 59 màn đạt. Hai màn đỏ (`60-to-chu`, `65-chinh-ta`) vì bài kiểm vuốt trước khi bảng chọn chương hiện, làm trôi các chương đầu; đã cho bài kiểm đợi bảng hiện rồi mới tìm.
- `d0f743bb`, cài đè (run 52461523126): **đạt cả 9 tình huống**, xác nhận nguyên nhân trang `data:` bị chặn. Người dùng app cũ cài đè lên bản React Native giữ được dữ liệu.
- `1502a210`, Android (run 52458846808): mọi màn đạt, kể cả hai màn đỏ ở lượt trước. Lượt này bị hủy sau phần đó vì có bản mới đẩy lên.
- `5ee2918e`, iOS (run 52463356644): **đạt lần đầu**, gồm đăng ký, tắt mở app vẫn còn phiên, đăng xuất, đăng nhập lại, nhập mật khẩu trực tiếp, ảnh và tin thoại. Xác nhận nút Đăng xuất kẹt là do lỗi chủ dữ liệu đã sửa.
- `1d6b08b0` (#525, bản ghép đủ mọi phần): bài thử mã, kiểm kiểu và cài đè đạt.

### Lượt ghép đủ mọi phần (`1d6b08b0`, #525)

- Jest 710/710, kiểm kiểu, cài đè, gọi thoại đều đạt. Màn máy ảo: chỉ `53-chat-nhom` hỏng vì hộp thư không
  tải xong trong 12 giây; `51` và `52` mở cùng hộp thư đó ngay trước thì đạt, các lượt trước `53` cũng đạt.
- Log không cho biết app đang hiện gì lúc đó, nên **chưa rõ nguyên nhân** (chưa kết luận là chập chờn).
  Kịch bản máy ảo nay in chữ đang hiện khi một màn hỏng, để lần sau đọc log là biết.
- iPhone giả lập trên `1d6b08b0` đạt. Bản `c4e481fd` (#545, cùng phần hộp thư) đạt cả Android, cả `53-chat-nhom`, lẫn iPhone.
- **`dcec49cd` (#525, gom đủ mọi phần và main tới #515): mọi kiểm thử đạt**, gồm Android, iPhone, cài đè, E2E web.
