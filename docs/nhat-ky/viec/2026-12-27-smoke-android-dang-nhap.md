# Smoke Android cho đăng nhập, bài tập và mã mời

- Phiên Codex `rn-login-cx`, issue #412 / PR #413 đã được nhận trước.
- Android 35 trên AVD `BeCuTit_Pixel_API35`, APK debug x86_64 đóng sẵn bundle, JDK 21. Gateway trên cổng 4030 dùng PGlite bộ nhớ, trỏ `BECUTIT_ENV_FILE` đến tệp không tồn tại.

## Nguyên nhân

- Với APK dựng trực tiếp từ `d7e64d4b`, Gateway trả `200` khi đăng ký và đồng bộ. Hộp thoại lưu mật khẩu của Google Password Manager lấy tiêu điểm và che cây giao diện mà UI Automator dùng để tìm `login-status`. Sau khi tắt Autofill trên AVD, kịch bản đã đọc được trạng thái tài khoản sau đăng ký và sau khi khởi động lại app.
- Bundle APK debug được đóng gói ở chế độ production, nên `__DEV__` tắt cả dòng log dùng để xác nhận module bài tập đã nạp.
- Tái hiện lỗi ảnh 41 khi mở Thêm bạn bằng phiên khách. Cổng tài khoản hiện nút Tạo tài khoản, lúc này nút Nhập mã mời chưa xuất hiện.

## Thay đổi

- `apps/mobile/src/remote/RemoteExerciseHost.tsx` và `apps/mobile/src/remote/setupRemote.ts` bật log chẩn đoán theo cờ debug của APK qua `debugNetwork`.
- `apps/mobile/scripts/emulator-smoke.mjs` tắt Autofill trên AVD trong lúc smoke rồi khôi phục, kiểm lại phiên sau khi buộc dừng và mở lại app, xác nhận đã tới màn Kết bạn bằng mã mời trước khi chụp. Phiên tiếp tục dùng Android Keystore.

## Kiểm tra

- Dựng APK bằng `gradlew.bat assembleDebug -PreactNativeArchitectures=x86_64 --no-daemon`. Chạy các bước được yêu cầu bằng bản sao tạm của script, bỏ điều kiện runner Linux để chạy trên Windows. Gateway báo `/healthz/db` khỏe.
- Trên APK đã sửa, đăng ký, đăng xuất, đăng nhập lại, buộc dừng/mở lại và kiểm phiên qua Gateway đều đạt. Đọc được log nạp bài tập và kết quả sau khi chọn đáp án. Chụp thành công `41-ma-moi.png`.
- Ghi âm đạt PCM 16 kHz, mono, 16 bit, 7,744 giây, RMS 0,00117775 trên APK đã sửa. Lượt đối chứng trước đó có RMS 0,00026052, thấp hơn ngưỡng 0,001.
- `npx tsc --noEmit -p .`, `npx jest` (80/80), `node --check apps/mobile/scripts/emulator-smoke.mjs` và `git diff --check` đều đạt. Chưa chạy toàn bộ ảnh smoke hoặc workflow CI.
- Đã cài lại APK đã sửa, xác nhận cấu hình Autofill ban đầu đã được khôi phục, rồi tắt emulator PID 50168 (QEMU PID 54788, netsimd PID 33048) và Gateway PID 24632. ADB PID 31260 đã chạy sẵn và vẫn hoạt động.
