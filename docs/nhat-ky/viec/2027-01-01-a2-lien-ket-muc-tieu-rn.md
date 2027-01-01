# A2 · Mở hộp mục tiêu tuần bằng đường dẫn trên React Native

Phiên Codex · worktree `CuTit-rn-tinhhuong`.

- `apps/mobile/App.tsx` tách fragment trước khi so khớp route. `src/shell/deepLink.ts`, `src/shell/studyGoalLink.ts` và `src/push/pushLogic.ts` nhận ba đích `#ct-week-sum`, `#ct-goal`, `#ct-reminder`. `src/screens/HomeScreen.tsx` mở hộp mục tiêu ngay cả khi đang ở tab Học. Đóng hộp xong có thể mở lại bằng đúng đường dẫn cũ. Màn chào và hướng dẫn không che hộp đang mở bằng hash.
- `npm ci`, `npx tsc --noEmit -p .` và `npx jest --maxWorkers=2` chạy thành công trong `apps/mobile`. Jest báo 79 bộ đạt, 840 ca đạt, 5 ca bỏ qua. Các ca trong `apps/mobile/__tests__/studyGoalNavigation.test.tsx`, `homeParity.test.tsx` bao phủ URL mở app, gọi `openRoute`, chuyển tab và mở lại cùng hash. Chưa chạy trên máy thật.
- Không cần màn quản trị mới cho thao tác mở hộp mục tiêu của người học. Thông báo đẩy chưa nhắm được tới ba đích chứa hash (web cũng không).
- Đối chiếu A3 với commit `5aeeeb88`. `src/friends/SocialRoutes.tsx` đã hỏi tên hiển thị và `@handle` trên một màn, được kiểm qua `friendNameSetup.test.tsx`. `src/screens/LoginScreen.tsx` đã dùng tiêu đề “Đã tạo tài khoản” ở màn mã khôi phục sau đăng ký. A3 chỉ xác minh, không cần sửa code hay thêm quản trị.
