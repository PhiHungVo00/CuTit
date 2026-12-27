# 27/12/2026 · Đồng bộ bản phát hành nội dung trên React Native

- Phiên Codex, issue #412 / PR #413. Phạm vi tệp nằm trong `apps/mobile`.
- `src/content` tải manifest theo ETag, kiểm schema và SHA-256, lưu từng gói, rồi ghi manifest. Chỉ đổi nguồn lúc app rảnh. Khi mất mạng hoặc dữ liệu lỗi, app dùng bản hợp lệ đang có hoặc bản đóng gói.
- Lộ trình, bài tập, bài kiểm tra và nhập vai đọc từ nguồn nội dung dùng chung. Áp build tối thiểu, bỏ mục đã ngừng dùng và kiểm phiên bản khi mở lại bản nháp bài học. `src/audio/playSample.ts` dùng phiên bản đang áp dụng cho gói âm thanh.
- Kiểm tra bằng TypeScript, Jest và bundle Android Re.Pack. Dùng Gateway cục bộ với PGlite để thử tải bản v3, đọc lại ngoại tuyến và xác nhận âm thanh rollback v3 khớp v1. Chưa chạy trên thiết bị.
