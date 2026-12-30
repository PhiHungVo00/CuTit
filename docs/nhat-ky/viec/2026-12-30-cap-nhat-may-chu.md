# Cập nhật máy chủ thử lên main `5634617f` (30/12)

Phiên Claude trên máy chủ dự án, theo yêu cầu "việc nào xong chưa phát hành thì phát hành" của chủ dự án ngày 30/12. Không sửa mã ứng dụng. Việc nhận ở #569.

## Trạng thái trước khi làm

- Đang chạy `thu-ha-tang-18-90aacc7f` (không phải bản 27/12 như nhật ký cũ ghi).
- Ngày 29/12 (10:29 UTC) `thu-ha-tang-20-5634617f` đã được cài rồi trả về bản 18 sau khoảng 15 giây, không có ghi chép. Log Gateway của lượt đó không có lỗi hay 5xx; **lý do trả về chưa xác định được**. Script kiểm trên máy chủ kết thúc bình thường, các request của nó trả 200 (đường quản trị không đăng nhập trả 401 như dự kiến), và từ 10:29:41 tới lúc đổi về bản 18 không còn request nào. Suy luận (chưa chắc): nguyên nhân nằm ở phía script người chạy, không phải Gateway trả lỗi.
- Kế hoạch `2026-12-29-cap-nhat-may-chu.md` trên nhánh `claude/cap-nhat-may-chu-20261229` (cài `debb4b11`) đã lỗi thời; **đừng chạy**, vì sẽ hạ máy chủ về bản cũ hơn.
- Lượt đó đã áp migration `0033`, nên cơ sở dữ liệu có sẵn 34 migration. Bản 18 vẫn chạy bình thường với các cột mới.

## Đã làm

- Bản mới: `thu-ha-tang-20-5634617f` (main `5634617f`, có ghép PR #119), lấy từ lượt "Đóng gói Gateway" `52496834334`, mã băm khớp. CI và "Phát hành" của đúng commit này đạt.
- Đợt phát hành nội dung bản 17 của phiên khác đã xong trước khi cài.
- Sao lưu trước khi cài:
  - `becutit-backup.service` (DB và kho tệp) lên kho ngoài máy chủ.
  - Một tệp `pg_dump` trên máy chủ (`/var/lib/becutit/sao-luu/truoc-thu20-20261230T025132Z.dump`), `pg_restore` đọc hết được, có 71 bảng dữ liệu.
  - Bản sao `gateway.env` (`gateway.env.truoc-thu20-20261230T025132Z`).
- Migration mới so với bản 18: `0033`, chỉ thêm ba cột cho phép trống. Biến môi trường mới: không bắt buộc; chỉ đổi `SENTRY_RELEASE`, không bật thêm cờ.
- Đã chạy thử `loadConfig` của gói mới với cấu hình thật trước khi đổi bản.

## Đã kiểm (cùng một bộ kiểm chạy trước và sau khi cài)

- `healthz`, `healthz/db`: 200.
- Khách mới, làm mới token, đăng xuất; token cũ bị từ chối (401).
- `/v1/sync`: ghi, đọc lại, gửi lại thì nhận là trùng; `/v1/srs/due`, `/v1/preferences`, `/v1/me/export`.
- Manifest nội dung bản 17 (10 chương), một gói bài, gói tiếng chung ba miền và mỗi miền một tệp WAV.
- Gia sư AI trả lời thật; STT chép đúng một tệp của gói tiếng.
- CORS: `app.becutit.me` và `admin.becutit.me` được, nguồn lạ không.
- `/v1/live/words` khi chưa đồng ý bị từ chối đúng theo #505 (403).
- Phiên khách ghi đúng kênh và số bản app (#537).
- Log từ lúc cài: không có cảnh báo, lỗi hay 5xx; `NRestarts=0`.
- Tài khoản khách dùng để kiểm đã xóa.

## Chưa kiểm

- Đăng nhập quản trị và các màn quản trị (cần mật khẩu và mã 2 bước của chủ app), gồm 12 dòng dịch vụ (#507) và bảng "Người học đang dùng app nào".
- Đăng nhập mật khẩu, Google, gửi thư OTP, FCM, cuộc gọi, Live, tải tệp chat, nhận diện ảnh, WebSocket.
- Đường luyện tập (#529) và app trên máy thật.
- Khôi phục thử từ bản sao lưu.

## Quay lại

1. Trả `gateway.env` từ bản `truoc-thu20`.
2. Trỏ `/opt/becutit/current` về `releases/thu-ha-tang-18-90aacc7f` rồi khởi động lại `becutit-gateway`.

Không cần khôi phục cơ sở dữ liệu.

## Còn lại trên máy chủ

Thư mục tạm của lượt 29/12 (`package20.*`, `staging-*`, `gateway20-backup.*`) còn nguyên, phiên này không xóa.
