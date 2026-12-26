# Trang quản trị quản lý được mọi tính năng app (25/12/2026)

Phiên: Claude, luồng "Bổ sung trang quản trị theo app". Nhánh: `claude/project-thread-3bpdli`.

- Thêm quy tắc vào `AGENTS.md` mục 2 (app có gì, trang quản trị quản lý được cái đó).
- Đang rà tính năng app so với trang quản trị (Codex, chỉ đọc). Chưa sửa code, chưa build/test.

## Đợt 1
- Đã viết: `GET /admin/v1/metrics` (chỉ chủ app, chỉ số đếm), trang "Số liệu", nút "Gỡ khóa chat" ở Tài khoản; test gateway và vitest đi kèm.
- Giao diện do agy (Gemini Helium high) làm, logic do Claude viết.
- Chưa chạy trên máy (worktree chưa cài gói, máy đang yếu): kiểm bằng CI của PR 392. Chưa chụp ảnh, chưa triển khai.
- Còn lại của đợt 1: nút "Ngừng dùng" bài.
