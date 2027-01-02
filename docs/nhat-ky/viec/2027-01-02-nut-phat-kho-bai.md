# Nút bấm GitHub Actions phát kho bài đóng sẵn lên máy chủ thử (02/01/2027)

- **Issue:** #677
- **Người duyệt:** chủ dự án ("làm đi")
- **Người viết:** agy (Gemini Helium High)

## Đã làm

1. **`apps/gateway/src/services/content/publish.ts`:** cho phép truyền tùy chọn `audioMap` trong `ReleaseOptions` để `publish()` giữ nguyên bản đồ âm thanh cũ và chỉ thêm văn bản mới.
2. **`apps/gateway/src/services/content/seed.ts`:** tách hàm dùng chung `buildBundledLearnerEntries(reviewed)` để `seedLearnerContent` (mặc định `reviewed = false`) và công cụ phát kho bài (dùng `reviewed = true`) dựng cùng định dạng mục nội dung người học đóng sẵn.
3. **`apps/gateway/src/tools/phat-kho-bai.ts`:** tạo công cụ CLI (biên dịch ra `dist/tools/phat-kho-bai.js`, tự đi kèm gói Gateway):
   - Chế độ `thu` (mặc định, chạy thử: rollback transaction, `put`/`delete` của kho tệp là no-op) hoặc `ghi <baseVersion> <planHash>`.
   - Một transaction, khóa `content_releases` rồi `content_entries` ở chế độ `SHARE ROW EXCLUSIVE`.
   - Từ chối nếu chưa có bản phát hành hoặc DB đang khác bản phát hành mới nhất (`previewRelease` trước khi sửa có thay đổi/lỗi).
   - Chỉ thay mục khóa học (`CONTENT_KINDS`) khi bản mới nhất là `approved`, `origin = 'seed'` và không có bản nào cùng `id` có `editedBy` khác null; bỏ qua mục không phải `seed` (`non_seed_origin`), mục đã qua tay quản trị (`admin_edited`), có bản mới hơn, chưa có `approved`, hoặc `deprecated`. Không bao giờ tự thêm hay thay nội dung người học (`LEARNER_CONTENT_KINDS`, kể cả `app_page`); khác bản đóng sẵn hoặc thiếu trong DB thì ghi nhận bỏ qua với lý do `needs_review`. Thêm mục khóa học thiếu dạng `approved` + `origin = 'seed'` và cập nhật `content_id_seq`; không xóa/ngừng dùng; hủy nếu `previewRelease` sau khi ghép báo `deprecated` hoặc `errors`.
   - Giữ nguyên mọi khóa/giá trị cũ trong `audioMap`; văn bản mới ưu tiên dùng lại từ nhóm khác cùng miền trong `audioMap` cũ, rồi `content_audio` đã duyệt, rồi `TTS_AUDIO_DIR/packs/*.json` có tệp `.wav` (> 44 byte), và nhánh dự phòng `north` cho unit Nhập môn như `buildAudioMap`. Thiếu âm thanh thì hủy và liệt kê nhóm + văn bản.
   - `planHash` = 16 ký tự hex đầu của SHA-256 trên `stableStringify({ baseVersion, changes, addedAudio })`. `ghi` kiểm đúng `baseVersion` và `planHash`.
   - Dùng `publish()` từ `publish.ts`, ghi `admin_audit_log` (`actorKind: 'cli'`, `action: 'content.publish'`, `targetType: 'content_release'`). Lỗi DB qua `redactDbErrorText`; không in cấu hình/env.
   - Kiểm lại sau commit (phiên bản mới, nội dung đã đổi khớp bản đóng sẵn, khóa `audioMap` cũ giữ nguyên) và kiểm manifest qua `http://127.0.0.1:<PORT>/v1/content/manifest`; mọi lỗi từ bước kiểm sau commit trả mã thoát `3` (thay vì `1`).
4. **`deploy/azure/cap-nhat-tu-github.sh`:** mở rộng forced command (cùng khóa SSH, sudoers, `flock`, `pgrep`), giữ nguyên byte-for-byte nhánh cập nhật gói. Nhận thêm đúng `kho-bai thu` hoặc `kho-bai ghi <1-9 chữ số> <16 hex thường>`. Chạy `node /opt/becutit/current/apps/gateway/dist/tools/phat-kho-bai.js ...` bằng `systemd-run` dưới user `becutit` với `ProtectSystem=strict` (`ReadWritePaths` chỉ cấp khi `ghi` và `BLOB_PROVIDER=fs`), `ProtectHome`, `PrivateTmp`, `NoNewPrivileges`. Với `ghi`, chạy `becutit-backup.service` trước và khởi động lại `becutit-gateway` sau khi ghi để nạp bản mới vào bộ nhớ RAM (`loadLatestIntoProcess`); nếu công cụ thoát mã `3` ở chế độ `ghi`, script vẫn khởi động lại `becutit-gateway` và kiểm `/healthz`, rồi thoát `1` kèm cảnh báo nội dung ĐÃ được ghi.
5. **`.github/workflows/phat-kho-bai.yml`:** workflow chỉ chạy tay (`workflow_dispatch`) trên `main`, các tham số `mode` (`thu`/`ghi`, mặc định `thu`), `base_version`, `plan_hash` truyền qua `env:` (không nội suy vào `run:`), một job trong `environment: may-chu-thu`, `concurrency: cap-nhat-may-chu-thu` (`cancel-in-progress: false`), dùng cùng SHA action/cloudflared/cờ SSH và secret `MAY_CHU_THU_SSH_KEY`, xuất kết quả vào `GITHUB_STEP_SUMMARY`, kiểm manifest công khai `https://api-thu.becutit.me/v1/content/manifest` sau khi `ghi`.
6. **`apps/gateway/test/phat-kho-bai.test.mjs`:** thêm bộ test PGlite (`thu` không ghi, `ghi` cập nhật `seed`/bỏ qua `manual`/bỏ qua `admin_edited` qua luồng workflow thật và bản cũ có `editedBy`/bỏ qua có nháp mới/bỏ qua nội dung người học với `needs_review`/thêm mục khóa học thiếu/giữ `audioMap`/ghi audit/mã thoát `3` khi kiểm sau commit lỗi, từ chối sai base/hash và DB lệch, từ chối thiếu âm thanh và dùng lại âm thanh), kiểm tĩnh workflow và kiểm forced command gồm cả nhánh mã `3` (chỉ Linux).
7. **Tài liệu:** cập nhật `deploy/azure/README.md` và thêm 1 dòng vào bảng Actions trong `AGENTS.md`.

## Tệp đã tạo / sửa

- Tạo mới: `apps/gateway/src/tools/phat-kho-bai.ts`
- Tạo mới: `.github/workflows/phat-kho-bai.yml`
- Tạo mới: `apps/gateway/test/phat-kho-bai.test.mjs`
- Tạo mới: `docs/nhat-ky/viec/2027-01-02-nut-phat-kho-bai.md`
- Sửa: `apps/gateway/src/services/content/publish.ts`
- Sửa: `apps/gateway/src/services/content/seed.ts`
- Sửa: `deploy/azure/cap-nhat-tu-github.sh`
- Sửa: `deploy/azure/README.md`
- Sửa: `AGENTS.md`

## Đã kiểm / chưa kiểm

- **Chưa chạy lệnh cục bộ** vì môi trường worktree hiện tại chỉ cho phép sửa tệp (chặn chạy lệnh shell).
- Đã rà soát tay TypeScript strict (`NodeNext`, `isolatedModules`, `declaration`), regex bash, cú pháp workflow, không lộ bí mật/IP/dữ liệu cá nhân, và khớp quy ước test hiện có.
- Cần chạy build + test trên CI (hoặc máy có quyền chạy shell) trước khi gộp PR:
  - `pnpm --filter @vietlearning/gateway build`
  - `node --test apps/gateway/test/phat-kho-bai.test.mjs apps/gateway/test/azure-github-update.test.mjs apps/gateway/test/content-publish.test.mjs`
- Cần cài lại `cap-nhat-tu-github.sh` trên máy chủ thử một lần trước khi bấm nút lần đầu.

## Kiểm sau khi agy viết (phiên Claude)
- Sửa thêm: lỗi đọc cấu hình không in chi tiết ra log công khai; mục người học mới (chưa có trong DB) không tự thêm, phải duyệt ở trang quản trị.
- `pnpm build` 22/22; `phat-kho-bai.test.mjs` và test triển khai Azure đạt trên Windows (test bash chỉ chạy trên Linux CI).
- Chưa chạy trên máy chủ thử: cần cài lại forced command một lần (chủ dự án duyệt).
