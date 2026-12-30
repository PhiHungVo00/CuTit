# 30/12/2026 — Khóa main, đỏ thì tự sửa (issue #585)

Phiên: Claude project-thread "CI kiểm thử tự động".

## Làm gì
- Bật bảo vệ nhánh `main` trên GitHub theo yêu cầu chủ dự án: bắt buộc `verify` xanh, áp dụng cả cho tài khoản quản trị, không bắt nhánh phải mới nhất, không bắt duyệt. Tắt: Settings → Branches trên repo.
- CI main đỏ sau PR 576/577: `AppPageFields.test.tsx` chạy 5,7 giây trên CI (vượt 5 giây). Nâng `testTimeout` test đơn vị trang quản trị lên 20 giây (không phải ngân sách hiệu năng).
- `AGENTS.md`: thêm quy tắc xanh mới gộp, đỏ thì tự sửa.

## Đã kiểm
- `vitest run` trang quản trị trên máy; CI của PR.
