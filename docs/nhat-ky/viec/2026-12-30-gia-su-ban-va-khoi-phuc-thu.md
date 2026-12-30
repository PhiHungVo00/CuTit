# Gia sư AI báo "đang bận" và khôi phục thử bản sao lưu (30/12)

Phiên Claude "Sửa gia sư AI hay báo bận", issue #604. Không sửa mã ứng dụng, không đổi gì trên máy chủ.

## Gia sư AI
- Nguyên nhân: bản thử đặt `LLM_CHAIN=gemini` (một nguồn); Gemini trả 503 hoặc quá 8 giây là hết đường.
- Số đo và cách sửa: `docs/van-hanh/AI-CHUOI-DU-PHONG.md`, mục cuối.
- Đã thử trên máy chủ bằng tiến trình riêng: ép nguồn Gemini lỗi (model không tồn tại) thì Groq trả lời (0,7 s và 1,3 s). Ca Gemini chậm đã có test sẵn trong `apps/gateway` (chuỗi chừa thời gian cho dự phòng).
- `VISION_CHAIN` cũng một nguồn; thử dự phòng ảnh bằng Groq: đạt. Lưu ý về nhập bài bằng AI: xem tài liệu chuỗi dự phòng.
- Chưa làm: đổi `LLM_CHAIN`, `VISION_CHAIN` trên máy chủ (chờ chủ dự án duyệt). Không tìm thấy ghi chép vì sao bản thử chỉ đặt Gemini.
- Lỡ tạo một monitor Sentry tên `placeholder` (đang tắt, không có lịch nhận check-in) trong dự án `becutit-gateway`; chưa xóa được vì công cụ không có lệnh xóa.
- Không sửa `chain.ts`/`registry.ts`: đang có PR #553.

## Sao lưu
- Khôi phục thử bản đêm 29/12 và bản 30/12 lấy từ Azure: đạt, bảng kết quả ở `docs/van-hanh/BACKUP.md` mục 4. Script: `deploy/azure/thu-khoi-phuc.mjs`. Thư mục tạm đã xóa; không xóa, không ghi đè bản sao lưu nào.
- Cảnh báo khi sao lưu hỏng: mã đã gọi `BACKUP_PING_URL` khi xong. Còn thiếu monitor Sentry Cron (tổ chức chưa có cái nào) và dòng `BACKUP_PING_URL` trong `/etc/becutit/backup.env`. Chờ duyệt.

## Chưa kiểm
- Khôi phục vào PostgreSQL 17 thật; đo RTO.
- Đường dự phòng qua API của bản đang chạy (chỉ làm được sau khi đổi cấu hình).

## Đã áp dụng sau khi chủ dự án duyệt (30/12, khoảng 16:11–16:17 giờ Việt Nam)
Thay cho các dòng "chưa làm" và "chờ duyệt" ở trên.
- `LLM_CHAIN` và `VISION_CHAIN` trên api-thu: thêm `groq:qwen/qwen3.8-27b`. Env cũ: `gateway.env.truoc-groq-20261230T091146Z`; lùi = trả tệp này rồi khởi động lại `becutit-gateway`. `healthz`, `healthz/db` 200.
- 4 lượt `/v1/chat/turn` bằng tài khoản khách (đã xóa): đều 200; một lượt Gemini lỗi và Groq trả lời thay.
- Sentry Cron `sao-luu-dem`; `BACKUP_PING_URL` trong `backup.env` (bản cũ `backup.env.truoc-ping-20261230T091633Z`). Chạy tay một lượt sao lưu (`becutit-20261230T091633Z`), Sentry nhận `ok`.
- Chưa kiểm: ảnh qua API đang chạy; email khi sao lưu hỏng.
