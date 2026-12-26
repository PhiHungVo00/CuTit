# Trang quản trị đợt 3 (issue #434)

- Làm: công tắc và hạn mức lúc chạy còn thiếu, số liệu gộp (`/admin/v1/stats`), màn Nhân viên (chỉ owner, xác nhận TOTP), sửa/từ chối sự kiện nhóm.
- Ai làm: Codex CLI (gpt-6.2-sol), phiên Claude điều phối.
- Đã kiểm (Codex báo): tsc và lint:boundaries đạt; contracts 101/101, api-client 87/87, admin 76/76, gateway 408/410 (2 ca cần Postgres thật bị bỏ qua). CI là chỗ kiểm đủ.
- Làm tiếp trong cùng PR: hủy sự kiện và thông báo đẩy hàng loạt (migration 0032, xem nhật ký thong-bao-hang-loat); quyền của owner khác chỉ đổi qua CLI.
- Chưa làm: phần soạn bài và nghe duyệt âm thanh; PrivateEventsPage.tsx (PR 218 đang giữ).
- Lùi Gateway: bản thu-ha-tang-11 đọc ghi đè theo schema strict, nếu đã lưu khóa mới thì xóa khóa đó trước khi lùi.
