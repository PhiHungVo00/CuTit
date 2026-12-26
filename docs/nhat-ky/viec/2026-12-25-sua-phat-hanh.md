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

## Còn lại (cập nhật 26/12/2026 — phiên Antigravity)

- Đã gỡ 3 tệp xung đột khi gộp `origin/main` vào `fix/soan-bai-phat-hanh`, giữ đủ cả hai phía:
  - `apps/gateway/src/jobs/contentJobs.ts`: giữ `aiImportEnabled` của `main` và `importPending` của nhánh.
  - `apps/gateway/src/routes/admin/contentImport.ts`: giữ công tắc `settings.enabled('aiImport')` và kiểm hạn mức AI sớm của `main`, cùng giao dịch `lockContentStorage`, kiểm hạn mức lại trong khóa, `importQueueFull` và trần kho của nhánh.
  - `apps/gateway/src/services/content/publish.ts`: giữ `canPublishAppPages` / `AppPageOwnerRequiredError` của `main` (kiểm trước khi ghi gói trong `writeRelease` và ngay trong giao dịch `publish`), cùng khóa cấp số lấy trước khi đọc, gói bất biến từ DB (không còn `writeReleasePacks`), và dọn gói ghi dở của nhánh.
- Đã nối `apps/gateway/src/routes/audio.ts` và `apps/gateway/src/routes/media.ts` (truyền `db` từ `apps/gateway/src/app.ts`) với `releasedAudioPack` và `releasedMediaPack`:
  - Bỏ đường đọc gói ghi đè cũ trong kho (`content/audio/packs/*`, `content/media/packs/*`).
  - `undefined` (chưa có bản phát hành) ⇒ dùng tài nguyên mang sẵn trên đĩa; `null` (bản đã chốt thiếu gói hoặc phiên bản không tồn tại) ⇒ trả `404`; có `?v=` sai định dạng ⇒ trả `400`.
  - Test đỏ trước khi sửa (`node --test --test-name-pattern="HTTP /audio/packs" apps/gateway/test/content-publish.test.mjs`): trượt ở ca chưa phát hành do trả `{ stale: true }` từ kho cũ.
  - Cập nhật `apps/gateway/test/content-blob-isolation.test.mjs` theo quy ước mới: âm thanh/tranh lẻ vẫn ưu tiên BlobStore rồi rơi về đĩa; gói `audio/packs/u0a-north.json` và `media/packs/u0a.json` chưa phát hành phải bỏ qua gói cũ trong kho và đọc bản trên đĩa.
- **Chưa làm / chưa kiểm:**
  - Chưa thêm bước kiểm tham chiếu tệp WAV/tranh lẻ (`/audio/:file`, `/media/:file`) theo bản đã chốt, vì nhật ký yêu cầu làm song song với đường xem trước có xác thực của mục 02 (`apps/admin/src/content/ItemEditor.tsx` và `LessonPreview.tsx` hiện vẫn đọc thẳng `/media/${file}` cho mục chưa phát hành).
  - Chưa kiểm PostgreSQL và R2 thật, triển khai nhiều Gateway, đồng bộ ảnh chụp trong bộ nhớ giữa các tiến trình hoặc dọn riêng các tranh/WAV đã tách từ ZIP nếu nhận ZIP thất bại sau khi ghi tài nguyên. Lượt dọn mới kiểm tệp nguồn nhập và gói JSON bài.
  - Chưa chạy toàn bộ test monorepo ngoài 20 tệp nội dung/audio/media/blob dưới đây; không commit, push hay triển khai.

## Kết quả build & kiểm thử (26/12/2026)

- `git diff --check` và `corepack pnpm --filter "@vietlearning/gateway..." build` (sau khi gỡ 3 xung đột): thoát 0 (`packages/content`, `packages/prompts`, `packages/contracts`, `packages/shared`, `packages/audio-dsp`, `apps/gateway` đều `Done`).
- Build lại `corepack pnpm --filter "@vietlearning/gateway..." build` (sau khi nối `audio.ts`, `media.ts`, `app.ts`): thoát 0.
- Chạy tuần tự 20 tệp bằng `node --test apps/gateway/test/<tệp>`:
  - `content-publish.test.mjs`: 17/17 qua (gồm ca HTTP mới cho `/audio/packs` và `/media/packs`, `?v=`, rollback).
  - `content-import.test.mjs`: 7/7 qua.
  - `content-import-ai.test.mjs`: 13/13 qua.
  - `content-import-formats.test.mjs`: 5/5 qua.
  - `content-jobs-idle.test.mjs`: 12/12 qua.
  - `content-refs.test.mjs`: 4/4 qua.
  - `content-review-concurrency.test.mjs`: 3/3 qua.
  - `content-schema-migration.test.mjs`: 7/7 qua.
  - `content-seed.test.mjs`: 7/7 qua.
  - `content-ai-smoke.test.mjs`: 15/15 qua.
  - `admin-content.test.mjs`: 13/13 qua.
  - `admin-content-audio.test.mjs`: 1/1 qua.
  - `admin-content-audio-synthesize.test.mjs`: 6/6 qua.
  - `admin-content-media.test.mjs`: 1/1 qua.
  - `learner-content-publish.test.mjs`: 3/3 qua.
  - `blob-store.test.mjs`: 7/7 qua.
  - `r2-blob-store.test.mjs`: 2/2 qua.
  - `audio-upload.test.mjs`: 4/4 qua.
  - `media.test.mjs`: 2/2 qua.
  - `content-blob-isolation.test.mjs`: lần đầu 1/2 (trượt kỳ vọng cũ `audio/packs/u0a-north.json` đọc `{ origin: "blob" }` thay vì `{ origin: "local" }`); sau khi cập nhật kỳ vọng chạy lại `node --test apps/gateway/test/content-blob-isolation.test.mjs`: 2/2 qua.
