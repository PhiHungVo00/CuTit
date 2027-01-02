# Cập nhật máy chủ thử lên main `da807c6a` (02/01/2027)

Phiên Claude trên máy chủ dự án, chủ dự án yêu cầu trong dự án CuTit ngày 02/01 ("cập nhật máy chủ thử"). Không sửa mã ứng dụng. Việc nhận ở #650.

## Trước khi làm

- Đang chạy `thu-ha-tang-22-693a2995`; không có tiến trình cập nhật hay phát hành nào khác.
- CI và "Phát hành" của `da807c6a` đạt. PR #643 còn mở nên không nằm trong bản này.
- Migration mới: `0037` (thêm cột `social_profiles.findable_by_name`, mặc định `false`). Không xóa hay sửa dữ liệu.
- Không có biến môi trường mới; chỉ đổi `SENTRY_RELEASE`. Chuỗi LLM/STT và cờ cài đặt không đổi.
- **Tính năng mới tự bật khi cài:** ô tìm bạn (`friendSearch`, bật theo `CHAT_ENABLED`; tắt được ở trang quản trị). Người lạ chỉ hiện nếu tự bật "tìm theo tên" (cả 9 hồ sơ đang tắt), hoặc đang bật gợi ý và có bạn chung hay cùng nhóm; bạn bè và người đang có lời mời cũng hiện (theo mã `services/social/search.ts`, chưa thử bằng hai tài khoản thật).

## Đóng gói (khác các lượt trước)

Lịch sử main được viết lại ngày 31/12 nên không còn gốc chung với PR #119: `git merge-tree` thường báo `refusing to merge unrelated histories`, và **workflow "Đóng gói Gateway" sẽ hỏng ở bước ghép** (suy từ lệnh, chưa bấm chạy). Lần này đóng gói bằng WSL:

- `git merge-tree --write-tree --merge-base=4da2da24 da807c6a a0f044cd` (cây `46d2a949`; chỉ xung đột ở `docs/cuoi-du-an-checklist.md`).
- Đối chiếu: phần chênh ngoài `docs/` do PR #119 mang vào trùng từng dòng với cách ghép của bản 22.
- Gói `thu-ha-tang-23-da807c6a`, sha256 `bf80ff204648042b7c0abde6b4aab0f89616f3c8a275e6e629de50777308f200`, 38 migration.

## Đã làm

- Sao lưu trước khi cài: `becutit-backup.service` (`becutit-20270102T035622Z`), `pg_dump` `truoc-thu23-20270102T035643Z.dump` (`pg_restore` đọc hết được), bản sao `gateway.env.truoc-thu23-20270102T035643Z`.
- Thử `loadConfig` bằng cấu hình thật rồi cài (03:57 UTC). Script: `~/goi/thu-ha-tang-23/trien-khai-thu23.sh`.
- `seedLearnerContent` chỉ chạy thử rồi hoàn tác: 0 dòng mới, nên không nạp. Bản nội dung đang phát vẫn là 17.

## Đã kiểm (cùng một bộ trước và sau)

- `healthz`, `healthz/db` 200; 38 migration; `NRestarts=0`.
- Khách mới, làm mới, đăng xuất, khôi phục; sync ghi và gửi lại nhận là trùng; preferences, srs, analytics, export, quota.
- Nội dung bản 17: 11/11 gói khớp mã băm; mỗi miền một gói tiếng và một tệp; đặt, đọc, xóa ảnh đại diện.
- Gia sư AI hai lượt 200 (trước và sau).
- STT: không khai đồng ý 200; khai đồng ý v4 và có bản ghi 200 (Google Transcribe). Khai v4 mà **chưa có** bản ghi: trước 200, nay 403 `voice_consent_required` (đúng ý của PR #553). App cũ đã khai v4 mà đồng ý chưa đồng bộ lên máy chủ cũng sẽ nhận 403; chưa thử trên app cũ thật.
- `GET /v1/auth/registration-options`: 404 thành 200 `passwordRegistrationOpen: true`.
- `GET /v1/friends/search-setting`: 200 `findableByName: false`; cả 9 hồ sơ hiện có đều đang tắt. Khách tìm bạn: 403. Khách xem danh sách chặn (`/v1/chat/blocks`): 403, chỉ kiểm riêng sau khi cài.
- Route quản trị không đăng nhập: 401. CORS app và admin được, nguồn lạ không.
- admin.becutit.me đã có các mục menu mới ("Cần xử lý", "Việc cần làm", "Tính năng & giới hạn", "Bảo trì & cập nhật").
- Tài khoản khách dùng để kiểm đã xóa. Script bộ kiểm: `~/goi/thu-ha-tang-23/smoke.mjs` trên máy chủ (chạy từ máy có Node: `node smoke.mjs`).

## Có sẵn từ trước

- Đọc câu mới bằng TTS: 503 `tts_provider_not_configured`, cả trước và sau.

## Chưa kiểm

- Đăng nhập quản trị, nên chưa xem được nhật ký quản trị có tên và bộ lọc trên dữ liệu thật.
- Tìm bạn, chặn/bỏ chặn giữa hai tài khoản đã đăng ký; đăng nhập mật khẩu/Google, thư, FCM, cuộc gọi, Live, tệp chat, WebSocket, app trên máy thật.
- Khôi phục thử từ bản sao lưu này; lùi về bản 22.

## Quay lại

1. Trả `gateway.env` từ bản `truoc-thu23`.
2. Trỏ `/opt/becutit/current` về `releases/thu-ha-tang-22-693a2995`, khởi động lại `becutit-gateway`.

Không cần khôi phục cơ sở dữ liệu. Mã bản 22 bỏ qua khóa cài đặt mới; nếu lúc đó đã tạm đóng đăng ký ở trang quản trị thì lùi sẽ mở lại đăng ký.
