# Thử APK debug cho PR #437

- Phiên Codex ở worktree `affectionate-cohen-8bca5f`, commit `8ce4f4c0`. Làm theo skill `thu-tren-emulator`. [Workflow Android 35](https://github.com/PhiHungVo00/CuTit/actions/runs/51990202071) đạt.
- Dựng Play Debug bằng `scripts/build-apk.ps1`. Lượt dựng đầu chọn cấu hình ký chung và đã được dừng. APK dùng để thử được dựng lại với khóa Android Debug, xác nhận bằng `apksigner verify --print-certs`.
- Chạy trên `BeCuTit_Pixel_API35` với ảnh dữ liệu riêng của lần thử. APK trỏ về Gateway cục bộ cổng 4020, PGlite trong RAM, `PUSH_PROVIDER=none`. Không dùng khóa dịch vụ, FCM thật, máy chủ thử, production hay thiết bị thật.
- Trang Học mở được. Gateway trả 200 cho `POST /v1/auth/guest`, `POST /v1/sync` và `POST /v1/auth/register`. Đã thấy ô mã khôi phục khách và hoàn tất đăng ký qua UI. Không chụp mã.
- Tại Cài đặt → Quyền riêng tư → Tin tức từ Bé Cu Tít, nút Bật thông báo dẫn tới trạng thái “Chưa thể bật thông báo lúc này” và nút Thử lại. Bấm Thử lại cho cùng kết quả. Trạng thái vẫn tắt nên không có nút Tắt để thử. Chưa kiểm được luồng bật thành công, tắt sau khi đã bật hoặc nhận thông báo qua FCM.
- Khi tài khoản chưa đồng ý, gửi `becutit://app/luyen-tap-chung` bằng `adb shell am start`. Android mở MainActivity từ trạng thái tắt và WebView giữ trang Học. Khi app đang mở, Android chuyển intent cho MainActivity hiện tại, WebView giữ màn Hồ sơ và PID giữ nguyên. Đăng xuất trả 204, về trang Học và app tiếp tục chạy.
- Crash buffer của logcat trống, không thấy ANR của app. Có cảnh báo Firebase thiếu cấu hình và một lỗi Chromium `Seed missing signature`. Ảnh và log nằm ở `C:/Users/ADMIN/AppData/Local/Temp/claude/s/932716234938/scratchpad/emu`.
- Đã gỡ ADB forward và tắt Gateway, emulator của lượt thử. Hoàn nguyên hai tệp Gradle bị đổi định dạng dòng khi Capacitor sync. Chỉ thêm nhật ký, không commit hoặc push.
