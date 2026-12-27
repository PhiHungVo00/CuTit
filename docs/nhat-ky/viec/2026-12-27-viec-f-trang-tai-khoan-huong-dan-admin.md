# Việc F · Chữ trang tài khoản và hướng dẫn quản trị

Phiên Codex trên nhánh `claude/project-thread-3bpdli`. [Issue #457](https://github.com/PhiHungVo00/CuTit/issues/457).

- Thêm hai mã trong `packages/contracts/src/course/learner-content.ts`, chữ mẫu vi/en ở `packages/content/src/data/app-pages.json` và kiểm dấu vết bản đóng gói cho trang xóa ở `packages/content/src/pages/appPages.ts`.
- `PagesRoute.tsx` đọc tiêu đề trang khóa từ nội dung đã phát hành. `DeleteAccountInfoRoute.tsx` dùng nội dung phát hành cho tiêu đề và lời dẫn, giữ nguyên phần chỉ dẫn xóa, dữ liệu lưu giữ và địa chỉ liên hệ. Cả hai dùng chữ đóng gói khi chưa có bản phát hành phù hợp.
- `labels.ts`, `ItemFields.tsx` và `i18n.tsx` dùng biểu mẫu và quy trình duyệt `app_page` sẵn có. Sau khi cập nhật Gateway, lệnh `content:seed:learner` nạp hai mục nháp để chủ app soạn.
- `AdminGuide.tsx` và một dòng nối trong `App.tsx` bổ sung Tiếng đọc vào hướng dẫn theo quyền. Nội dung hướng dẫn còn chỉ cách đưa chương vào lộ trình, ngừng bài, chọn kịch bản nhập vai đã duyệt và bật câu ở Ghép câu. Lượt nối tiếp đã chỉnh lại mô tả mục `audio` trong `AdminGuide.tsx` cho khớp giao diện thật (`AudioPage.tsx` chưa có bộ lọc ở `Chờ nghe duyệt`, nút thao tác là `Duyệt`/`Approve`).

## Kiểm tra

- Vitest admin đạt 12 ca: `AdminGuide.test.tsx` + `AppPageFields.test.tsx` (4/4), `learnerContent.test.tsx -t "app_page"` (8/8, 11 skipped).
- Vitest host-shell đạt 8/8 ca trên `AccountPages.test.tsx`, `DeleteAccountInfoRoute.test.tsx` và `useAppPageText.test.tsx`.
- TypeScript `packages/contracts` và `packages/content` qua (`tsc --noEmit` exit 0). (Không chạy `tsc` cả gói admin/host-shell vì lượt trước đã ghi lỗi nền ngoài phạm vi: `AdminClient.healthProbe`, `AdminClient.retryContentJob`, `BrowserRouter.useTransitions`.)
- Đã cập nhật `e2e/guide.spec.ts` cho bước Tiếng đọc. Chưa chạy E2E hoặc đo size-limit vì lượt này chỉ kiểm tra kiểu và test nhắm đích.

App cũ bỏ trường `appPages` của gói khi gặp mã mới, dùng lại chữ đóng gói cho cả bốn trang cũ và tiếp tục đọc các trường nội dung còn lại. Giữ cả chữ tùy chỉnh của bốn trang đó trên app cũ sẽ cần tách phần gửi hai trang mới ở luồng phát hành. Chưa nạp dữ liệu máy chủ hoặc chạy phát hành thực tế.
