# Chuẩn bị đường tải Android RN và bảo toàn bản cũ (chưa cutover)

- Chủ dự án chọn cập nhật cùng ID để giữ dữ liệu; RN yêu cầu Android 7 trở lên, còn APK Capacitor cuối hỗ trợ Android 6. Không tạo hai receipt production, không ký/đăng APK, không đổi timer/config, không thay link đang chạy.
- Chế độ RN chỉ mở khi cả hai receipt duyệt có mặt, đúng metadata production + Release GitHub bất biến; kiểm size/hash tải thực trước khi đăng. Web tự tăng riêng, APK và RN cùng build/version/link tải, không đổi minBuild; timer từ chối chuyển ngược sang APK Capacitor.
- Landing giữ giao diện cũ khi chưa bật; bản RN có CTA chính và bản cũ Android 6 riêng, không khuyến khích hạ versionCode/gỡ app; receipt mẫu chỉ dành cho test.
- Kiểm cục bộ: release-plan và timer 13/13; TypeScript landing đạt, Vitest 24/24; browser Chromium Pixel 7 mở build Vite thật với receipt mẫu cả hai ngôn ngữ, 1/1, không tràn ngang và không gửi mạng ra ngoài. YAML parse, bash -n cho các bước shell.
- Chỉ thực hiện cutover riêng sau khi bảo vệ/timer đã triển khai có kiểm chứng, fixture cài đè, native và thử APK production đã ký đạt, chủ duyệt công khai.
