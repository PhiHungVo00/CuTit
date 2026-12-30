# Đặt tên kết bạn và tiêu đề sau đăng ký

Phiên Codex trên `claude/project-thread-7iubxg`, nhận việc tại issue #603.

- `mfe-social/src/privacy` đọc trạng thái tài khoản và tên hiển thị qua client hiện có. Form chỉ hiện ô còn thiếu, kiểm tra bằng schema chung và lưu tên hiển thị trước `@tên`. Khi `@tên` bị trùng, người học chỉ cần thử lại ô đó. Các màn Tin nhắn dùng chung cổng đặt tên.
- `mfe-learner/src/friends` dẫn nút đặt tên tới `/ban-be/tim`. `mfe-learner/src/account` đổi tiêu đề khung mã dự phòng sau đăng ký, có tiếng Việt và tiếng Anh.
- Cập nhật Vitest ở `mfe-social`, `mfe-learner` và Playwright ở `host-shell/e2e` theo luồng mới. Cổng tạo tài khoản vẫn áp dụng cho khách. Luồng mã mời cũ của khách qua Hồ sơ vẫn có ca kiểm tra riêng.

Đã qua `tsc --noEmit` ở `mfe-social`, `mfe-learner` và `host-shell`, `corepack pnpm lint:boundaries`, bản build web và 35 ca `AuthScreen.test.tsx`.

agy (Gemini Helium) làm nốt hai điểm sau khi Codex Business hết credit: khôi phục câu "đổi một lần mỗi 30 ngày", khai kiểu `displayName` cho `listFriends`. Kiểm lại: vitest mfe-social 280/280; e2e auth, friends, ban-be-chua-dat-ten, profile-display-name (kể cả khi bật VITE_CHAT_ENABLED) xanh; size-limit qua. Chưa thử trên điện thoại thật.

## CI đỏ: gói "Mở Tin nhắn lần đầu" vượt trần

Bản đầu nặng 67,4 kB, trần 67,3 kB (main 67,08 kB khi bật chat). Sửa: `Gate` nạp lười màn đặt tên (`privacy/HandleSetup`), luật handle cho ô tìm bạn tách sang `privacy/handle.ts`; không nới trần. Sau sửa 66,76 kB; mfe-social 280/280, ranh giới MFE sạch, e2e đặt tên 4/4 (bật chat).
