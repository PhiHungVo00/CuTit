# 29/12/2026 · Nguồn giọng đọc miễn phí VieNeu cho nút Tạo âm thanh (tiếp nối #379)

- **Phiên:** Claude (kênh đồ-án-mobile). Nhánh `claude/tts-mien-phi-20261229` = nhánh của #379 + `main` `71f08a29`. #379 dừng từ 25/12 vì xung đột ở phần import của `apps/gateway/test/tts.test.mjs`; giữ đủ ca của cả hai bên.
- **Có gì:** `CONTENT_TTS_PROVIDER=local` (và `TTS_PROVIDER=local`) gọi VieNeu-TTS chạy trên máy qua `tools/tts-local/server.py`, không cần khóa. Bật cho người soạn không bật cho người học.
- **Đổi so với #379:** không tự bật `local` khi thiếu khóa Gemini. VieNeu không chạy cùng Gateway, nên tự bật sẽ khiến máy chủ báo có dịch vụ đọc trong khi không có. Câu lỗi ở trang soạn bỏ đường dẫn tệp mã.
- **Giao diện:** chỉ đổi một câu báo lỗi ở ô Âm thanh.
- **Đã kiểm:** xem CI của PR.
- **Chưa kiểm:** chạy thật với VieNeu và nghe ba giọng. Chưa ai nghe duyệt chất lượng.
