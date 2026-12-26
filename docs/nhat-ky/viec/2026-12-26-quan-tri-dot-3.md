# Trang quản trị đợt 3 (issue #434)

- Làm: công tắc và hạn mức lúc chạy còn thiếu, số liệu gộp (`/admin/v1/stats`), màn Nhân viên (chỉ owner, xác nhận TOTP), sửa/từ chối sự kiện nhóm.
- Ai làm: Codex CLI (gpt-6.2-sol), phiên Claude điều phối.
- Đã kiểm (Codex báo): tsc và lint:boundaries đạt; contracts 101/101, api-client 87/87, admin 76/76, gateway 408/410 (2 ca cần Postgres thật bị bỏ qua). CI là chỗ kiểm đủ.
- Chưa làm: hủy sự kiện đã lên lịch/đang chạy và thông báo đẩy hàng loạt (cần migration, làm ở PR sau); phần soạn bài (PR 428, 419 đang giữ); PrivateEventsPage.tsx (PR 218 đang giữ).
- Lùi Gateway: bản thu-ha-tang-11 đọc ghi đè theo schema strict, nếu đã lưu khóa mới thì xóa khóa đó trước khi lùi.
