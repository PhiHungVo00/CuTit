# Phát hành bản React Native 1.1.0

Người làm: phiên Claude (máy chủ dự án). Chủ dự án duyệt phát hành ngày 2/1/2027.

- Release bất biến `rn-v1.1.0` từ ứng viên đã ký (commit `af4e08f0`), SHA-256 APK `e3939688…754ebd`, 73,7 MB.
- Thêm biên nhận `apps/landing/rn-release.json` và `apps/landing/legacy-apk-release.json` (APK 1.0.104 cho Android 6) để luồng `phat-hanh.yml` chuyển sang chế độ RN sau khi gộp.

## Đã kiểm
- Điện thoại thật: 1.0.102 → 1.0.104 → 1.1.0 cài đè, XP, phút học, chặng giữ nguyên; sau đăng nhập chat Cu Tít và danh sách bạn bè chạy.
- `release-plan.mjs mode` trên manifest đang chạy trả `rn`.

## Chưa kiểm
- Android 6, Google OAuth và thông báo đẩy trên bản 1.1.0.
- Trang tải và nút "Kiểm tra cập nhật" (chỉ kiểm được sau khi gộp và phát hành web).
