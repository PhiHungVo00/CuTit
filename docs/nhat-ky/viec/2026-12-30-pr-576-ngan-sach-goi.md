# Gọn gói chat và hướng dẫn trong PR #576

Phiên Codex tại `wt-y2/guide`, tiếp việc #574.

- Màn Hướng dẫn dùng lại các lớp tiện ích đã có trong CSS tải đầu. Màu, viền, cỡ tiêu đề và kiểu đánh số vẫn trong `learner-guide.css`. `CuFrame` chỉ dựng dòng nhãn nhỏ khi có nội dung. Ô tìm kiếm dùng cỡ chữ tối thiểu 16 px có sẵn ở Host Shell.
- Xóa ba khóa dịch Việt/Anh của phần tiêu đề chat cũ trong `apps/mfe-conversation/src/i18n.ts`. Gọn cách đọc cờ và đăng ký/hủy lắng nghe tín hiệu hủy trong `chatAvailability.ts`.
- Cập nhật locator cho đầu màn và ô soạn chat, kiểm vùng chạm và chiều ngang của chat/hướng dẫn. Spec tuyến cũ chỉ bỏ cảnh báo 404 từ manifest trên Gateway thử với cơ sở dữ liệu trống, vẫn kiểm các lỗi trình duyệt khác.
- `tsc --noEmit` qua ở mfe-conversation, host-shell, admin và ui. Vitest lần lượt qua 263, 517, 187 và 69 test.
- `pnpm --filter @vietlearning/host-shell build` và `size-limit --json` qua 58 mục ở cả hai cấu hình. Khi bật `VITE_CHAT_ENABLED` và `VITE_DILIGENCE_ENABLED`, CSS lười theo nhóm màn đo 15.165/15.200 B và JS hội thoại dùng chung đo 12.419/12.460 B. Khi bỏ cả hai cờ, số đo tương ứng là 15.165/15.200 B và 12.414/12.460 B. Tổng gói mở Tin nhắn khi bật cờ đo 67.293/67.300 B.
- Playwright qua 52 ca thuộc 8 spec trên Chrome Pixel 7 và khung Android 320 px, gồm chat, nhập vai, hướng dẫn, camera, tuyến cũ và vùng an toàn. Gateway thử dùng PGlite. Kết quả đo tại worktree Windows.
