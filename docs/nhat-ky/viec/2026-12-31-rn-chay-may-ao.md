# Nhật ký: Chạy kiểm thử máy ảo & luồng demo RN (2026-12-31)

- **Người / phiên agent:** Antigravity (Gemini Helium High)
- **Nhánh:** `claude/project-thread-3b1b7e-gop` (`a93fe504`)
- **Mục tiêu:** Đảm bảo APK debug React Native không hỏng trước buổi demo 7:30 sáng mai (dựng APK debug, chạy gateway local PGlite RAM cô lập, chạy toàn bộ `apps/mobile/scripts/emulator-smoke.mjs`, bấm thử luồng demo + offline, chụp ảnh màn chính, kiểm logcat).

## 1. Môi trường & dựng bản thử

- **Gateway & deps:** Global `pnpm` trên máy là `9.15.4` (không đọc được lockfile pnpm v12). Dùng `npx --yes pnpm@12.9.1 install --frozen-lockfile --prefer-offline --filter @vietlearning/gateway...` và `npx --yes pnpm@12.9.1 --filter @vietlearning/gateway... build` → dựng xong `prompts`, `content`, `contracts`, `shared`, `audio-dsp`, `gateway` (không sửa `pnpm-lock.yaml`, không đọc `.env` thật hay `~/.becutit`).
- **APK debug:** Chạy `apps/mobile/android/gradlew.bat :app:assembleDebug -PgatewayUrl=http://10.0.2.2:4030` → **BUILD SUCCESSFUL** (42s). `BuildConfig.GATEWAY_URL = "http://10.0.2.2:4030"`, `APPLICATION_ID = "vn.edu.uit.becutit.rn"`.
- **Máy ảo `BeCuTit_Pixel_API35`:** Phiên emulator cũ (bật từ 19:18) bị treo (`qemu-system-x86_64` `Responding=False`), làm `adb install` treo ở lượt đầu. Đã dừng tiến trình treo và khởi động lại `BeCuTit_Pixel_API35` mới (`-port 5554 -no-snapshot-save -no-snapshot-load -no-boot-anim -no-window -gpu swiftshader_indirect`), boot xong trong 30 giây (Android API 35).

## 2. Kết quả `apps/mobile/scripts/emulator-smoke.mjs`

Chạy với gateway cô lập `apps/mobile/scripts/smoke-gateway.mjs` (PGlite `memory://`, cổng `127.0.0.1:4030`, provider fixture, không dùng `.env` thật).

- **PASS — Màn chính** (cài APK, `01-trang-chu`, `06-luyen-tap`, `07-ho-so`, `08-cu-tit`, `09-ban-be`)
- **PASS — Đăng nhập** (`register-submit`, `register-status`, `logout-form`, `login-submit`, `login-status`, `reopen-status`, `session-check`)
- **PASS — Bài tập nạp động** (`CuTitRemote: exercise/Exercise loaded`, chọn đáp án, hiện kết quả)
- **FAIL — Ghi âm** *(lỗi môi trường máy ảo, không phải lỗi app)*:
  - App ghi âm bình thường, đúng định dạng và thời lượng: `CuTitRecord: sampleRate=16000 channels=1 bits=16 durationMs=7536.0 bytes=241152 rms=0.000152 peak=0.000244`
  - Không đạt ngưỡng `rms >= 0.001` vì micro ảo của máy ảo headless trên Windows không có nguồn âm thanh đưa vào.
- **PASS — Màn con** (38/38 ảnh: `10-bai-hoc` đến `44d-goi-tong-ket`, gồm luyện tập, phương ngữ, xưng hô, văn hóa, toàn bộ Cài đặt & Chính sách/Xóa tài khoản, Trợ giúp/Góp ý/Điều khoản, Hồ sơ/Nhân vật/Tên hiển thị/Tiến độ, Vượt cấp, Tìm bạn/Mã mời, Nhập vai, Gọi Cu Tít)
- **PASS — Ảnh so sánh bổ sung** (31/31 ảnh: `45-hoc-them` đến `71-chat-menu`, gồm hộp thư, chat riêng/nhóm, thông tin nhóm, tập tô dấu thanh, thi đua bạn bè, XP chăm chỉ, sự kiện nhóm, thẻ gia sư + trả lời, chính tả + bỏ qua câu nghe, nội dung phát hành, toàn bộ màn tiếng Anh)
- Lưu ý log gateway: có 3 dòng `SMOKE_SOCIAL challenges result 409` lúc kiểm Cài đặt trước khi tài khoản thử đặt năm sinh (phản hồi age-gate dự kiến); sau khi `prepareFriends` đặt năm sinh đều trả `200`.

## 3. Kết quả luồng demo & ảnh chụp

Chạy bằng script tạm ngoài repo (`scratch/run-demo-flow.mjs`) với gateway PGlite RAM cô lập có hook log metadata an toàn trên `POST /v1/chat/turn` (không log nội dung, token hay header). Đã gỡ và cài mới APK trước khi chạy.

| Bước | Kết quả | Ghi chú |
| --- | --- | --- |
| Cài mới → màn chào → trang chủ | PASS | Đã chụp `01-man-chao.png`, `02-trang-chu.png` |
| Mở bài học & trả lời câu | PASS (chưa đi hết tới tổng kết) | Đã qua thẻ dạy chữ (`03-bai-hoc-day.png`), trả lời câu 1–3 (`03-bai-hoc.png`), dừng ở câu đọc to `3/6` do script tự bấm dừng sau 35 vòng |
| Chat Cu Tít gửi 1 câu | PASS | Gateway log xác nhận `CHAT_TURN hasTargetDialect=true targetDialect=north hasLearnerLevel=true learnerLevel=1 mode=chat` → HTTP `200`. Đã chụp `05-chat-cu-tit.png` (có sửa dấu, phản hồi, thẻ văn hóa, gợi ý trả lời) |
| Luyện tập & Phòng thanh điệu | PASS | Đã chụp `06-luyen-tap.png`, `07-luyen-thanh-dieu.png` |
| Tắt mạng máy ảo → học & ôn offline → bật lại | PASS | `airplane_mode_on=1`, `svc wifi/data disable`. Hiện banner `"Đang ngoại tuyến · Nội dung đã tải vẫn dùng được"`; mở tiếp bài học `3/6` (`08-hoc-offline.png`) và Ôn tập (`09-on-tap-offline.png`, lưu đủ `Lỗi gần đây (3)`). Đã bật lại mạng sau kiểm |
| Bạn bè / Hồ sơ / Cài đặt | PASS | Đã chụp `10-ban-be.png` (lúc vừa bật mạng nên banner ngoại tuyến còn hiện vài giây rồi tự ẩn ở màn sau), `11-ho-so.png`, `12-cai-dat.png` |
| Kiểm logcat crash / màn đỏ | PASS | `LOGCAT_BAD_COUNT=0`; toàn bộ log `ReactNativeJS` chỉ có `I/ReactNativeJS: Running "BeCuTit"` |

Ảnh demo đã lưu tại `C:\Users\ADMIN\AppData\Local\Temp\claude\s\182432126098\scratchpad\demo\`:
- `01-man-chao.png`
- `02-trang-chu.png`
- `03-bai-hoc-day.png`
- `03-bai-hoc.png`
- `05-chat-cu-tit.png`
- `06-luyen-tap.png`
- `07-luyen-thanh-dieu.png`
- `08-hoc-offline.png`
- `09-on-tap-offline.png`
- `10-ban-be.png`
- `11-ho-so.png`
- `12-cai-dat.png`

Đã mở xem kiểm tra trực quan toàn bộ 12 ảnh: không có màn đỏ, màn trắng, lỗi vỡ bố cục hay chồng lấp bất thường.

## 4. Tệp đã sửa / Chưa kiểm được

- **Sửa code `apps/mobile`:** Không cần sửa gì (0 lỗi app phát hiện trong toàn bộ smoke + luồng demo).
- **Tệp thêm mới:** `docs/nhat-ky/viec/2026-12-31-rn-chay-may-ao.md`.
- **Dọn tiến trình:** Đã dừng gateway (SIGTERM/finally) và `adb -s emulator-5554 emu kill`.
- **Chưa kiểm được:**
  - Tín hiệu âm thanh micro thật (RMS ≥ 0.001) trên máy ảo headless Windows.
  - Đi hết bài học đầu `a và o` từ câu 3/6 tới màn tổng kết (do script demo chỉ lặp 35 bước).
  - Provider LLM/STT/TTS/Vision thật ngoài internet (lượt chạy dùng PGlite RAM + fixture AI cô lập).
