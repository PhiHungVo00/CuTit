# Gọn đầu màn chat React Native

- Phiên Codex `wip/header-fix` chỉnh `apps/mobile/src/friends/SocialChat.tsx` theo yêu cầu sửa cục bộ trên app.
- Ở 360dp, với ba nút hành động, phần tên tăng từ 84 lên 116dp. Nút vẫn có vùng chạm 44×44dp. Tên dùng chữ 18sp và tự co tới 12sp nếu tên tối đa 16 ký tự cần thêm chỗ. Tên dài hiện dấu ba chấm khi vượt bề rộng.
- Đo với phông Baloo 2 ExtraBold đi kèm app. “Thu May Tinh” rộng khoảng 113dp ở cỡ 18. “Nguyễn Thành Tâm” gồm 16 ký tự, rộng khoảng 112dp ở cỡ 12. Chưa kiểm tra hiển thị trên thiết bị hoặc giả lập.
- Từ `apps/mobile`, `npx tsc --noEmit` đạt và `npx jest` đạt 97 bộ, 979 ca qua, 5 ca bỏ qua. Kèm đổi hai nút nhắn tin ở màn Bạn bè sang icon bong bóng nét (trước là hình phong bì).
