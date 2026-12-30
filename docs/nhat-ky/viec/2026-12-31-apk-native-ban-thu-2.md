# 2026-12-31: dựng lại APK Native bản thử cho buổi báo cáo

**Người làm:** phiên Claude "Dựng lại APK Native cho báo cáo". Issue nhận việc: #636. Không đổi mã app.

## Đã làm
- Dựng APK debug React Native từ `main` `8c3b5f72` (arm64-v8a + x86_64, Gateway `https://api-thu.becutit.me`, gói `vn.edu.uit.becutit.rn`) trên GitHub Actions, run 52854615167. Workflow dùng một lần, đã gỡ khỏi nhánh.
- Đăng prerelease `rn-thu-20261231`, SHA-256 `0eac1a5504762d76b43f1cd711af64e210b3bf871f41389cace17d13028c413d`.
- Giữ nguyên release `rn-thu-20261230` và nút trên trang giới thiệu (chủ dự án chọn không đổi).

## Đã kiểm
- Cùng chứng chỉ ký với bản 30/12, có JS bundle, đúng tên app và địa chỉ máy chủ.
- Máy ảo Android 35: cài bản 30/12, cài đè bản mới, mở app tới màn chào, không có FATAL trong logcat.

## Chưa kiểm
- Điện thoại thật, giữ dữ liệu khi cài đè, micro/chấm phát âm, chat, gọi thoại/video.
- Đăng nhập Google: bản này không cấu hình.
