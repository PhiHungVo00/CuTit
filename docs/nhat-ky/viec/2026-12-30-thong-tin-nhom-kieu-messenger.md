# Thiết kế lại màn Thông tin nhóm kiểu Messenger (issue #596)

- Người làm: phiên Claude điều phối; agy (gemini-helium-high, chỉ sửa tệp) viết mã.
- Làm gì: đầu màn có ảnh + tên nhóm + số thành viên, hàng nút nhanh, bấm thành viên mới hiện thao tác, báo cáo và rời nhóm mở bảng riêng. Web và app React Native.
- Tệp: `apps/mfe-social/src/groups/`, `apps/mobile/src/friends/GroupInfoScreen.tsx`, `GroupSheet.tsx`, chuỗi và test đi kèm.
- Quản trị: không thêm năng lực mới nên không cần màn quản trị.
- Đã kiểm: tsc mfe-social và mobile; vitest mfe-social 279/279; jest mobile groupInfo, socialChat, w583.
- Chưa kiểm: thiết bị thật.
- Kiểm thêm (web): e2e `ban-be-nhom` đạt (bật CHAT_ENABLED), lint:boundaries đạt, size đạt, ảnh trước/sau cỡ Pixel 7.
- Ngân sách CSS: thêm dòng riêng cho `GroupInfo-*.css` (đo 1,46 kB, trần 1,8 kB), chủ dự án duyệt 30/12.
- `OpenDirectMessage.test.tsx` đỏ 2 lần khi máy nặng, chạy lại đạt 279/279 (không đụng tệp này).
- Đã đối chiếu app React Native trên máy ảo (workflow "So màn hình RN với web", ảnh 54–57) với web: khớp.
- Gói JS đầu vượt trần 1 B ở bản bật cờ: đổi mã băm chunk sang base36 (`vite.config.ts`), không nới trần.
