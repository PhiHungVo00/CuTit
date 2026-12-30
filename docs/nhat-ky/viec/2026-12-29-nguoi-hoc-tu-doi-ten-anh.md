# 29/12/2026 · Người học tự đổi ảnh, tên; quản trị chỉ nhắc

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/nguoi-hoc-tu-doi-ten-anh-20261229`, xếp chồng trên #537 (`claude/quan-tri-dong-bo-app-20261229`).
- **Chủ dự án dặn (29/12):** việc đổi tên, ảnh nên để người dùng chủ động, quản trị vẫn quản lý được nhưng để họ tự do.

## Cách làm
- Người học đổi ảnh, tên bất cứ lúc nào như cũ, không ai duyệt, không bị chặn gì khi có lời nhắc.
- Chủ app bấm "Nhắc đổi ảnh" hoặc "Nhắc đổi tên", chọn lý do có sẵn. Người học thấy chấm ở tab Hồ sơ và thẻ nhắc trong Hồ sơ, có nút tới màn đổi và nút "Để sau".
- Gỡ ảnh, đặt lại tên là phương án cuối. Người học được báo lý do và đặt lại được ngay.
- Quản trị thấy lời nhắc: chưa xem, đã xem, đã đổi.
- Bảng `profile_notices` (migration 0035), mỗi người mỗi mục giữ một dòng. API: `GET /v1/me/profile-notices`, `POST /v1/me/profile-notices/:id/dismiss`, `POST /admin/v1/users/:id/profile-notice`. Số chưa đóng đi kèm `GET /v1/feedback/mine/unread-count` (trường `profile`) nên lúc mở app không thêm yêu cầu nào.

## Tiến độ
- [x] Contracts, migration, Gateway, client API
- [x] Web: thẻ nhắc và chấm ở tab Hồ sơ
- [x] Quản trị: nút nhắc, lý do, trạng thái
- [x] Test Gateway, web, quản trị, e2e chụp ảnh
- [x] App React Native (nhánh `claude/rn-nhac-doi-ten-anh-20261229` vào `claude/rn-hoan-thien-20261229`)
- [ ] CI xanh (PR #551)
- [ ] Chủ dự án xem ảnh trước khi gộp

## Lưu ý
- Có tác dụng sau khi cập nhật Gateway (chạy migration).
- Số migration có thể trùng với #535 (gợi ý kết bạn): ai vào sau thì đổi số và `when` lớn hơn.
