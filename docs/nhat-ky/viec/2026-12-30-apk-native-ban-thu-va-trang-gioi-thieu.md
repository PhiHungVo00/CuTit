# Đăng APK Native bản thử và thêm nút trên trang giới thiệu (30/12)

Người làm: phiên Claude "Dựng APK demo cho đồ án SE405". Issue nhận việc: #619.

## Đã làm
- Chủ dự án yêu cầu đăng bản React Native ở link riêng và trên trang giới thiệu, ghi rõ Native và PWA; chọn đăng trước, sau này gỡ rồi cài lại.
- APK: https://github.com/PhiHungVo00/CuTit/releases/tag/rn-thu-20261230 (prerelease, không đánh dấu latest). Bản debug `vn.edu.uit.becutit.rn`, tên app "Bé Cu Tít Native", arm64-v8a + x86_64, từ main `ff4e9377`, máy chủ `api-thu.becutit.me`. SHA-256 `aa9a5dfd2d778894f5b7538658cb709ad68a42f9566455410e7b1f1d7c71c352`.
- `apps/mobile/android/app/build.gradle`: thuộc tính tùy chọn `-PrnAppLabel=` đặt tên app cho bản debug; không truyền thì như cũ.
- `apps/landing`: nút chính ghi "bản PWA (đang dùng)", thêm khối "Native (thử nghiệm)" dưới phần đầu trang và trên `/tai-apk`, kèm cảnh báo cài lại.

## Đã kiểm
- Trang giới thiệu: build, kiểm link, unit 24/24, e2e 50/50.
- Máy ảo Pixel API 35: cài APK, mở trang Học; một bản cùng mã (chỉ khác đuôi gói) gửi câu hỏi cho Cu Tít trên api-thu và nhận trả lời.

## Chưa kiểm
- Điện thoại thật, micro/chấm phát âm, gọi thoại/video, đăng nhập Google.
- Gateway của PR 611/615 chưa triển khai lên api-thu.

## Còn lại (làm sau)
- **Kiểm tra cập nhật trong app cho bản Native**: cần đuôi gói riêng, khóa ký riêng ổn định, kênh cập nhật quản trị được, thử cập nhật N → N+1. `apps/mobile/src/update/{scheduler,start}.ts` đang do PR 561 giữ.
- Kiểm lời mời cập nhật của bản PWA trên máy ảo (chưa xác nhận được).
- Quản trị: nút trên trang tĩnh trỏ tới một release GitHub, chưa có phần bật/tắt ở `apps/admin`; làm cùng việc cập nhật trong app.
