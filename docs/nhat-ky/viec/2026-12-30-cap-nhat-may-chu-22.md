# Cập nhật máy chủ thử lên main `693a2995` (30/12)

Phiên Claude trên máy chủ dự án, chủ dự án duyệt trong dự án CuTit ngày 30/12 ("Đồng ý cập nhật máy chủ thử"). Không sửa mã ứng dụng. Việc nhận ở #594.

## Trước khi làm

- Đang chạy `thu-ha-tang-21-ee8f587b`; không có tiến trình cập nhật hay phát hành nội dung nào khác.
- CI và "Phát hành" của `693a2995` đạt. Gồm PR #582, #576, #577, #583, #586, #568.
- Migration mới: `0036`. Thêm cột cho `chat_reports` và `push_broadcasts`, thêm ràng buộc, thay ràng buộc loại nội dung bằng bản rộng hơn (thêm `pitch_reference`). Không xóa bảng, cột hay dữ liệu.
- Không có biến môi trường mới; chỉ đổi `SENTRY_RELEASE`. `STT_CHAIN` và `STT_CHAIN_CONSENT4` giữ nguyên.

## Đã làm

- Gói `thu-ha-tang-22-693a2995` từ lượt "Đóng gói Gateway" `52712933166` (ghép PR #119 `a0f044cd` như bản trước), mã băm khớp.
- Sao lưu trước khi cài: `becutit-backup.service` (`becutit-20261230T083928Z`, DB và kho tệp, ngoài máy chủ), `pg_dump` `truoc-thu22-20261230T084001Z.dump` (`pg_restore` đọc hết được), bản sao `gateway.env.truoc-thu22-20261230T084001Z`.
- Thử `loadConfig` bằng cấu hình thật rồi mới cài (08:40 UTC). Script: `~/goi/thu-ha-tang-22/trien-khai-thu22.sh` trên máy chủ.
- Nạp nội dung người học (`seedLearnerContent`, script `~/goi/thu-ha-tang-22/seed-hoc.mjs`; chạy thử trong giao dịch rồi hoàn tác trước): thêm 8 dòng nháp, gồm 6 `pitch_reference` và 2 trang app `page-account-locked`, `page-delete-account` (có từ 27/12, chưa từng được nạp). Không sửa dòng cũ, không đụng dữ liệu người học. **Chưa duyệt, chưa phát hành nội dung**: bản đang phát vẫn là 17.

## Đã kiểm (cùng một bộ kiểm trước và sau khi cài)

- `healthz`, `healthz/db` 200; 37 migration; cột và ràng buộc mới có mặt; `NRestarts=0`.
- Khách mới, làm mới, đăng xuất, khôi phục; token cũ 401; sync ghi và gửi lại nhận là trùng; preferences, srs, analytics, export.
- Nội dung bản 17: đủ 11 gói bài (mã băm khớp); gói tiếng ba miền và một tệp mỗi miền; đặt, đọc, xóa ảnh đại diện.
- STT 200. Gia sư AI chập chờn: trước khi cài trả 503 `llm_busy`, sau khi cài một lượt 200 và một lượt 503.
- `GET /v1/announcements`: trước 404, sau 200 (danh sách rỗng), không token 401.
- Gửi báo cáo bằng tài khoản khách (4 loại đối tượng): 403 `guest`, không 5xx.
- Route quản trị không đăng nhập: 401. CORS app và admin được, nguồn lạ không.
- Tài khoản khách dùng để kiểm đã xóa.

## Có sẵn từ trước

- Đọc câu mới bằng TTS trả 503 `tts_provider_not_configured`, cả trước và sau khi cài. Tiếng dựng sẵn vẫn tải được.
- Gia sư AI 503 `llm_busy`: log ghi nguồn `gemini-3.5-flash-lite` quá 8 giây (`llm_timeout`) và chuỗi không còn nguồn nào khác được thử. Phiên này không đổi `LLM_CHAIN`.

## Chưa kiểm

- Gửi báo cáo thật giữa hai tài khoản đã đăng ký; ẩn bản tin; đăng nhập quản trị và các màn quản trị (gồm soạn đường cao độ mẫu).
- Đăng nhập mật khẩu/Google, thư OTP, FCM, cuộc gọi, Live, tệp chat, ảnh, WebSocket, app trên máy thật.
- Khôi phục thử từ bản sao lưu; lùi về bản 21.

## Quay lại

1. Trả `gateway.env` từ bản `truoc-thu22`.
2. Trỏ `/opt/becutit/current` về `releases/thu-ha-tang-21-ee8f587b`, khởi động lại `becutit-gateway`.

Không cần khôi phục cơ sở dữ liệu cho phần migration. Lưu ý: mã bản 21 không biết loại `pitch_reference`. Đọc mã (chưa chạy thử): người học không bị ảnh hưởng (chỉ mục đã duyệt được phát), nhưng ở trang quản trị, **danh sách nội dung** có trang chứa 6 dòng này và việc xóa mục chưa từng phát hành có thể báo lỗi 500. Nếu lùi lâu dài thì xóa 6 dòng nháp `pitch_reference` (cần chủ dự án đồng ý).
