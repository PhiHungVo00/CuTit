# Sửa phát hành và nhận tệp nhập

Phiên Codex · worktree `fix-phat-hanh` · 25/12/2026

## Đã thực hiện

- **04.** `publish.ts` và `audioPacks.ts` dựng gói tranh/âm thanh theo số bản từ `snapshot` và `audioMap` đã chốt trong DB. Phát hành và quay lại ngừng ghi các gói dùng tên cố định. `routes/contentRelease.ts` chỉ trả gói bài theo mã băm có trong manifest đã chốt, kể cả bản cũ. Kho FS/R2 hỗ trợ liệt kê để dọn gói bài không được bản nào tham chiếu sau lỗi và trước lần phát hành tiếp theo.
- **05.** `publish.ts` lấy khóa cấp số trước khi `repo.ts` đọc các mục và bản phát hành gốc. Giao dịch giữ nội dung đã duyệt nhất quán trong lúc chuẩn bị và chỉ nạp ảnh chụp vào tiến trình sau COMMIT.
- **06.** `contentImport.ts`, `limits.ts` và `contentJobs.ts` kiểm trần kho `CONTENT_BLOB_CAP_MB` theo dung lượng hiện tại của `content/`. Giới hạn tính cả việc đang chạy và đang chờ, 5 việc mỗi tài khoản và 25 việc toàn hệ thống. Khóa DB bao trùm kiểm trần, ghi nguồn và tạo việc. Nhận ZIP và tải tranh/WAV trực tiếp dùng cùng khóa ở `import/accept.ts`, `routes/admin/content.ts` và `audio.ts`. Worker đối chiếu và dọn tệp nguồn nhập mồ côi trong lượt dọn định kỳ.
- Giữ phạm vi do chủ dự án phân sẵn. Phiên này không dùng Git hoặc công cụ dò nhận việc có gọi Git, không cài gói, không thay giao diện hoặc migration.

## Kiểm thử

- Đỏ trên mã ban đầu, chạy `node --import ./.codex-gateway-source.mjs --test --test-name-pattern=...` lần lượt cho `content-publish.test.mjs` và `content-import.test.mjs`. Ba ca phát hành đỏ vì có gói tranh tên cố định, gói bài chưa chốt trả 200 và lỗi ghi để lại 3.082 byte. Ca nhập ZIP đỏ vì tệp vượt trần được nhận 202. Bộ nạp tạm đã được dọn.
- Chuẩn bị gói workspace bằng `node node_modules/typescript/bin/tsc -b packages/contracts packages/content packages/audio-dsp packages/shared packages/prompts`. Lệnh báo TS2307 ở audio-dsp do shared chưa sinh kiểu lúc được biên dịch. Các đầu ra workspace cần dùng đã có khi build Gateway.
- `node node_modules/typescript/bin/tsc -b apps/gateway` chạy một lần, thoát 0.
- `node --test apps/gateway/test/content-publish.test.mjs` qua 16/16.
- `node --test apps/gateway/test/content-import.test.mjs` qua 6/6, gồm trần kho, hai trần hàng chờ và hạn mức AI đồng thời.
- `node --test apps/gateway/test/content-jobs-idle.test.mjs` qua 12/12, gồm kiểm dọn tệp nguồn mồ côi và giữ ZIP còn hạn.
- `node --test apps/gateway/test/blob-store.test.mjs` qua 7/7. `node --test apps/gateway/test/r2-blob-store.test.mjs` qua 2/2 với S3 giả.

## Còn lại

- Worktree OpenCode cần nối `routes/audio.ts` và `routes/media.ts` với `releasedAudioPack` và `releasedMediaPack`. Hai hàm trả `undefined` khi chưa có bản phát hành, để route dùng tài nguyên mang sẵn; trả `null` khi phiên bản được yêu cầu thiếu gói. Route cần bỏ đường đọc gói kho ghi đè cũ và kiểm tham chiếu của tệp WAV/tranh theo bản đã chốt, song song với xử lý xem trước ở mục 02. Nếu triển khai trước khi nối, hai route cũ chỉ đọc được gói cũ còn trong kho hoặc gói mang sẵn.
- Chưa kiểm PostgreSQL và R2 thật, triển khai nhiều Gateway, đồng bộ ảnh chụp trong bộ nhớ giữa các tiến trình hoặc khả năng dọn riêng các tranh/WAV đã tách từ ZIP nếu thao tác nhận ZIP thất bại sau khi ghi tài nguyên. Lượt dọn mới kiểm tệp nguồn nhập và gói JSON bài.
