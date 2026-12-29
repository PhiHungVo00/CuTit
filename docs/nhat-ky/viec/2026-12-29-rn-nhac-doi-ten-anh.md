# 29/12/2026 · App React Native: lời nhắc đổi ảnh, tên

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/rn-nhac-doi-ten-anh-20261229`, gộp vào `claude/rn-hoan-thien-20261229`. Bản web, quản trị, Gateway: #551.
- **Đã làm:** thẻ nhắn nhẹ ở đầu Hồ sơ, cùng câu chữ với web, nút tới màn đổi ảnh hoặc tên và nút "Để sau" / "Đã hiểu"; chấm ở tab Hồ sơ sáng khi có lời nhắc. Không chặn gì.
- **Không thêm yêu cầu mạng lúc mở app:** số lời nhắc đi kèm `GET /v1/feedback/mine/unread-count` (trường `profile`). Gateway cũ không gửi thì coi như không có.
- **Lưu ý:** ba tệp contracts (`profileNotice.ts`, `feedback.ts`, `index.ts`) lấy phần cần từ #551 để biên dịch được. Khi nhánh này gộp với main đã có #551 thì lấy bản của main.
- **Còn lại:** chạy thử trên máy ảo với Gateway đã có migration 0034.
