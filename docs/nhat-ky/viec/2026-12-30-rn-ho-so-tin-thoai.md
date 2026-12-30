# Hồ sơ và ghi âm tin nhắn trên React Native

Phiên Codex, nhánh `claude/project-thread-3b1b7e-c-ui`.

| Web điện thoại | React Native |
| --- | --- |
| `AvatarEditor.tsx` có nút Xóa ảnh trong Sửa hồ sơ. | `ProfileScreen.tsx` xóa ảnh từ Sửa hồ sơ, về ảnh mặc định sau khi Gateway xác nhận. |
| `ProfileRoute.tsx` hiển thị xác nhận khi quay lại sau khi lưu. | `AvatarPage.tsx` và `DisplayNameScreen.tsx` chuyển xác nhận về Hồ sơ qua `profileChanges.ts`. Thông báo hiển thị một lần cho tài khoản vừa lưu. |
| `HoldToTalk.tsx` ghi khi giữ, thả để gửi, vuốt lên hơn 60 px rồi thả để hủy. | `SocialChat.tsx` xử lý cử chỉ riêng trên nút mic, hiện gợi ý tương ứng và giữ nút Hủy cho TalkBack. Danh sách tin nhắn vẫn dùng cuộn sẵn có. |
| `VoiceBubble.tsx` dùng thanh sóng để hiển thị tiến độ và giữ vị trí qua tạm dừng. Giao diện web hiện chưa có điều khiển tua. | Hoãn tua và tiếp tục từ vị trí tạm dừng. Bộ phát `CuTitPlayback` trên Android/iOS cần bổ sung khả năng điều khiển vị trí. Đợt này giữ nguyên mã native theo phạm vi được giao. |

Đã dò trùng việc. Công cụ báo các PR đối chiếu RN chạm cùng tệp, gồm #627, #621 và #620. Thực hiện các mục được giao trực tiếp trong worktree `CuTit-rn-c-ui`, tránh mã native ghi và phát âm thanh.

## Kiểm chứng

- `npm ci --no-audit --no-fund` và `npx tsc --noEmit -p .` đạt trong `apps/mobile`.
- `npx jest --maxWorkers=2` đạt 75/75 bộ, 809 ca đạt và 5 ca vốn được bỏ qua. Lượt đầu gặp `ENOSPC` khi Jest ghi bộ nhớ đệm trong thư mục tạm. Lượt chạy lại hoàn tất với cùng lệnh.
- `npx react-native bundle --platform android --dev false --entry-file index.js --bundle-output <đường dẫn trong %TEMP%> --assets-dest <đường dẫn trong %TEMP%>` đạt. Đã kiểm tệp kết quả `index.android.bundle` (3.879.055 byte).
- Bổ sung ca Jest cho xóa ảnh, xác nhận lưu một lần và thả tay sau khi vuốt lên hoặc kéo trở lại.
- Chưa kiểm cử chỉ, cuộn và TalkBack trên thiết bị. Phiên này chỉ chạy kiểm thử tự động và dựng bundle JavaScript Android.
