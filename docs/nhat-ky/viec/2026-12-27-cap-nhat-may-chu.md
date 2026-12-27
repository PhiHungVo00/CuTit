# Cập nhật máy chủ thử lên main `09b80fb9` (27/12)

Phiên Claude trên máy chủ dự án, theo đồng ý của chủ dự án ngày 27/12. Không sửa mã ứng dụng.

## Đã làm

- Bản cũ: `thu-ha-tang-13` (main `1003b558`). Bản mới: `thu-ha-tang-14` (main `09b80fb9`, gói có ghép PR #119), đóng bằng workflow `dong-goi-gateway.yml`.
- CI của đúng commit này đạt. Job `performance` (Lighthouse, không chặn gộp) đỏ.
- Không có ai đang chạy cập nhật hay phát hành nội dung trên máy chủ lúc cài.
- Sao lưu trước khi cài:
  - `becutit-backup.service` (DB và kho tệp) lên kho ngoài máy chủ.
  - Một tệp `pg_dump` trên máy chủ, `pg_restore` đọc hết được.
  - Bản sao `gateway.env` (`gateway.env.truoc-thu14-…`).
  - Bản chạy cũ còn trong thư mục releases.
- Không có migration mới: DB có 33, mã có 33.
- Không thêm biến môi trường, không bật thêm cờ. Chỉ đổi `SENTRY_RELEASE`. `HOST` vẫn là loopback nên chưa cần `TRUST_PROXY_CIDRS`.
- Trước khi đổi bản, đã chạy thử `loadConfig` của gói mới với cấu hình thật.

## Đã kiểm sau khi cài

- `healthz`, `healthz/db`: 200. Dịch vụ không khởi động lại lần nào, log khởi động không có cảnh báo hay lỗi.
- Khách mới, làm mới token, đăng xuất: đạt. Token làm mới và token truy cập cũ bị từ chối (401).
- `/v1/sync` với một lô đủ các loại sự kiện: dữ liệu đọc lại khớp ở snapshot, `/v1/srs/due`, `/v1/preferences`; gửi lại cùng lô thì 13 sự kiện đều được nhận là trùng. Xuất dữ liệu (`/v1/me/export`) và xóa tài khoản: 200.
- Manifest nội dung bản 16, một gói bài, gói tiếng chung ba miền (mỗi miền một tệp WAV).
- Gia sư AI trả lời thật (JSON và SSE). STT chép một tệp của gói tiếng, khớp chữ mẫu (khác hoa thường và dấu câu).
- WebSocket: khách bị 4403, token sai bị 4401.
- CORS: `app.becutit.me` và `admin.becutit.me` được, nguồn lạ không. Hai trang mở được và gọi được API.
- Log từ lúc cài tới hết lượt kiểm: một lỗi duy nhất là 503 của TTS (xem Ghi chú), không có 500, dịch vụ không khởi động lại.
- Web và trang quản trị: workflow `Phát hành` của cùng commit đạt.

## Chưa kiểm

- Đăng nhập quản trị và các màn quản trị mới (cần mật khẩu và mã 2 bước của chủ app).
- Đăng nhập mật khẩu, Google, gửi thư OTP, FCM, cuộc gọi, Live, tải tệp chat, nhận diện ảnh.
- App trên máy thật.
- Khôi phục thử từ bản sao lưu.

## Ghi chú

- TTS theo yêu cầu (`/v1/speech/synthesize`) trả 503 `tts_provider_not_configured`: máy chủ không cấu hình nhà cung cấp TTS từ trước, app dùng giọng máy.
- Trang app và quản trị báo CSP chặn script thống kê của Cloudflare trong console.
- PR #364 đã có trong main, nên script phát hành nội dung nên chạy bằng mã đang triển khai. Thư mục tạm `/tmp/gw-364` trên máy chủ vẫn còn, phiên này không xóa.

- Lượt kiểm đầu để lại một tài khoản khách rỗng trong DB thử.

## Quay lại

1. Trả `gateway.env` từ bản `truoc-thu14`.
2. Chạy `update.sh thu-ha-tang-13` với `BECUTIT_RELEASE_BASE_URL` trỏ thư mục gói trên máy chủ.

Không cần khôi phục cơ sở dữ liệu.
