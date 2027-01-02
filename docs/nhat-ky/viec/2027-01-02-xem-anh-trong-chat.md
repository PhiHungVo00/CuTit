# Xem ảnh toàn màn hình trong chat bạn bè và nhóm

- **Ngày:** 2027-01-02
- **Người / phiên agent:** Phiên Antigravity (Gemini Helium High)
- **Nhánh:** `claude/project-thread-ih1fly`

## Làm gì

Thêm trình xem ảnh toàn màn hình tối giản dùng chung hành vi giữa React Native và web khi chạm ảnh đã gửi hoặc đã nhận trong chat bạn bè/nhóm:

- Chạm ảnh mở lớp phủ toàn màn hình (RN: `Modal` trong suốt `statusBarTranslucent`/`navigationBarTranslucent`; web: `createPortal` + `role="dialog"` `aria-modal="true"`), nền tối `rgba(0, 0, 0, 0.92)`, ảnh căn vừa khung (`contain`).
- Có nút đóng rõ ràng kích thước tối thiểu 44×44 px, nhãn trợ năng `Đóng` / `Close` qua khóa i18n mới `media.close`.
- Đóng bằng nút Đóng, chạm nền tối, phím Back phần cứng Android (`onRequestClose`) và phím `Escape` trên web (web kèm trả focus về nút ảnh, khóa cuộn `body` và giữ focus nút Đóng khi nhấn `Tab`).
- Giữ nguyên hành vi hiện có của bong bóng chat / nút Thu hồi, tự làm mới URL ký (hộp xem nhận trực tiếp URL mới), và thử lại khi lỗi tải (hết lượt thử lại sẽ đóng hộp xem và hiện nút Thử lại). Không thêm thư viện mới, không pinch-zoom, không thêm lớp CSS/Tailwind mới.
- Mở rộng test cho cả React Native và web.

## Tệp đã sửa / thêm

- `apps/mfe-social/src/i18n.ts` (thêm khóa `media.close`: `'Đóng'` / `'Close'`)
- `apps/mfe-social/src/media/AttachmentView.tsx` (bọc `<img>` trong `<button>`, thêm `ImageViewer` portal `role="dialog"` dùng inline style để không tốn CSS tải đầu)
- `apps/mfe-social/src/media/media.test.tsx` (thêm 3 test: mở/đóng hộp xem + axe-core + focus/overflow, làm mới URL ký + tự đóng khi lỗi hết lượt, tiếng Anh `Close`)
- `apps/mobile/src/i18n/social.ts` (thêm khóa `media.close`: `'Đóng'` / `'Close'` trong `socialFullMessages`)
- `apps/mobile/src/friends/ChatAttachment.tsx` (bọc `<Image>` trong `<Pressable>`, thêm `ImageViewerModal` dùng `Modal` + `useSafeAreaInsets`)
- `apps/mobile/__tests__/ChatAttachment.test.tsx` (bổ sung mock `Modal` và `react-native-safe-area-context`, thêm 2 test: mở/đóng qua nút/nền/Back + safe area + 44px, làm mới URL ký + tự đóng khi lỗi hết lượt)
- `docs/nhat-ky/viec/2027-01-02-xem-anh-trong-chat.md` (tệp này)

## Đã kiểm / chưa kiểm

- **Chưa chạy được lệnh shell** trong phiên này do công cụ `run_command` bị chặn bởi rule deny của môi trường (`Permission denied for unsandboxed(...). Matches user-configured deny rule.`).
- Vì vậy **chưa chạy**: test `apps/mfe-social/src/media/media.test.tsx`, test `apps/mobile/__tests__/ChatAttachment.test.tsx`, `apps/mobile` `tsc --noEmit`, `apps/mfe-social` `tsc --noEmit`, `pnpm lint:boundaries`, và kiểm tra thủ công trên thiết bị/trình duyệt.
- **Đã tự rà tĩnh:** kiểm tra khớp tên khóa i18n vi/en, mock trong `ChatAttachment.test.tsx` (không dùng `StyleSheet.absoluteFill` vì mock không định nghĩa), giữ nguyên `alt={t('media.imageAlt')}` trên `<img>` để không phá test cũ, và không đụng `apps/host-shell/dist`.
- Không commit, không push.
