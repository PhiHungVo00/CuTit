# Đối chiếu màn demo web và React Native

- Phiên Codex `claude/project-thread-3b1b7e-c-nhin`, nhận việc đối chiếu theo #520.
- Web và APK debug dựng từ cùng nhánh. Gateway thử trên loopback dùng PGlite RAM và nhà cung cấp giả lập, với cùng cờ chat, XP chăm chỉ, thi đua và sự kiện nhóm. Android chạy trên cấu hình `BeCuTit_Pixel_API35` với vùng dữ liệu tạm riêng.
- Ảnh web dùng khung 411 × 839 px. Ảnh Android bỏ vùng thanh trạng thái 136 px và thanh hệ thống 63 px trước khi đặt cạnh web. `web-shots.mjs` nhận chiều cao vùng hiển thị để đối chiếu AVD cục bộ.

## Điều chỉnh

- Học và thanh tab dùng cỡ chữ, khoảng cách, chiều cao và cách đặt biểu tượng gần với web. Nhãn lặp trong bản đồ và hình quyển sổ trang Luyện tập ẩn trên khổ điện thoại.
- Bài học dùng đúng chiều cao ô dạy chữ và đường viền nút nghe. Cu Tít chỉnh khoảng cách giữa lời chào và câu gợi ý.
- Bạn bè, Ôn tập, Phòng thanh điệu và Cài đặt chỉnh đầu trang, khoảng cách nhóm, chữ phụ và dấu điều hướng. Ảnh Hồ sơ dùng để đối chiếu, theo phạm vi đã giao cho phiên khác.
- Kiểm thử Luyện tập vẫn kiểm nhãn sổ ôn ở màn rộng và kiểm thêm hành vi trên khổ 411 px.

## Kiểm tra

- `npm ci` trong `apps/mobile` cài 1.121 gói.
- `npx tsc --noEmit -p .` đạt.
- `npx jest --maxWorkers=2` đạt 75 bộ kiểm thử, 805 ca qua và 5 ca bỏ qua từ trước.
- `gradlew.bat :app:assembleDebug -PgatewayUrl=http://10.0.2.2:4030 -PreactNativeArchitectures=x86_64 --no-daemon` dựng APK debug thành công.
