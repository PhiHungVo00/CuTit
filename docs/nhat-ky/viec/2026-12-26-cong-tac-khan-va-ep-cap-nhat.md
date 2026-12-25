# 2026-12-26 — Công tắc tắt khẩn & ép cập nhật app trong trang quản trị

## Mục tiêu
Bổ sung vào cơ chế `admin_runtime_settings` sẵn có (chỉ owner, env/tệp là trần, ghi `admin_audit_log` cùng transaction, **không** cần migration 0031, **không** sửa 0028–0030 và **không** sửa `apps/gateway/config/app-versions.json`):
1. 6 công tắc tắt khẩn: `tutor` (`/v1/chat/turn`, `/v1/chat/summarize`), `stt` (`/v1/speech/transcribe`, `/v1/speech/assess`), `tts` (`/v1/speech/synthesize`, `/admin/v1/content/audio/synthesize`), `vision` (`/v1/vision/label`, lượt ảnh `/v1/chat/turn`), `aiImport` (`/admin/v1/content/import` định dạng AI và worker `runNextImport`), `privateEventSharing` (6 route chia sẻ bảng điểm sự kiện). **Không** có công tắc tắt thư OTP/mail.
2. Ghi đè ép cập nhật app theo từng kênh (`web`/`play`/`apk`): `minBuild` (kẹp trong `[file.minBuild, file.latestBuild]`, ép ngay bỏ thời gian ân hạn khi nâng vượt `file.minBuild`) và `notes` (`vi`/`en`).

## Tệp đã sửa
- `packages/contracts/src/api/appVersion.ts`: export `AppVersionNotesSchema`.
- `packages/contracts/src/api/admin.ts`: mở rộng `AdminFeatureKeySchema` (+6 khóa), thêm `AppVersionsOverridesSchema`, `AppVersionsAdminSchema`, `AppVersionsUpdateSchema`, gắn `appVersions` vào `AdminSettingsSchema` và `AdminSettingsUpdateSchema`.
- `apps/gateway/src/services/appVersion/store.ts`: thêm `EMPTY_APP_VERSIONS`, `applyAppVersionOverrides`, `buildAppVersionsAdmin`.
- `apps/gateway/src/services/appVersion/updateGate.ts`: nhận thêm `settings` tùy chọn để làm mới cache runtime trước khi kiểm 426.
- `apps/gateway/src/routes/appVersion.ts`: nhận thêm `settings` tùy chọn để làm mới cache runtime trước khi đọc cấu hình.
- `apps/gateway/src/services/admin/runtimeSettings.ts`: mở rộng `runtimeCeilings`, thêm cascade `privateEvents → privateEventSharing`, thêm `peek()`, kiểm khoảng `minBuild` trong `invalidKey`, gộp sâu `appVersions` nguyên tử (`FOR UPDATE`) trong `update()`, luôn gắn `appVersions.file` mới nhất trong `read()`.
- `apps/gateway/src/app.ts`: khởi tạo `appVersions`, `tts`, `contentTts` trước `RuntimeSettings`, bọc `effectiveAppVersions` cho `RealtimeHub`, `appVersionRoutes` và `updateGate`, truyền `aiImportEnabled` vào `createContentJobs`.
- `apps/gateway/src/routes/chat.ts`: chặn 503 `tutor_disabled` (`/v1/chat/turn`, `/v1/chat/summarize`) và 503 `vision_disabled` (khi gửi kèm ảnh).
- `apps/gateway/src/routes/speech.ts`: chặn 503 `stt_disabled` (`/v1/speech/transcribe`, `/v1/speech/assess`) và 503 `tts_provider_not_configured` (`/v1/speech/synthesize`, để `speakReply` rơi về giọng máy).
- `apps/gateway/src/routes/content.ts`: chặn 503 `vision_disabled` (`/v1/vision/label`).
- `apps/gateway/src/routes/privateEvents.ts`: gói 6 route chia sẻ bảng điểm vào sub-plugin kiểm `privateEventSharing` (trả 404 như khi tắt env).
- `apps/gateway/src/routes/admin/contentImport.ts`: kiểm `settings.enabled('aiImport')` (503 `ai_import_disabled`).
- `apps/gateway/src/routes/admin/contentAudio.ts`: kiểm `settings.enabled('tts')` (503 `tts_disabled`).
- `apps/gateway/src/jobs/contentJobs.ts`: hỗ trợ `aiImportEnabled` để job AI đang xếp hàng dừng với `ai_unavailable` khi tắt khẩn.
- Câu báo riêng "tạm ngưng" ở chat chưa thêm vì gói chat hết ngân sách dung lượng; khi AI bị tắt, app hiện câu lỗi chung.
- `apps/admin/src/i18n.tsx`: nhãn vi/en cho 6 công tắc mới và phần ép cập nhật app + cảnh báo xác nhận.
- `apps/admin/src/metrics/MetricsPage.tsx`: thêm 6 khóa mới vào `FEATURE_KEYS`.
- `apps/admin/src/settings/SettingsPage.tsx`: hiện 12 công tắc (có cascade `privateEvents → privateEventSharing`), ghi chú không tắt OTP, thêm phần ép cập nhật app theo kênh với kiểm lỗi và cảnh báo trong hộp xác nhận.
- `apps/admin/src/styles.css`: thêm style gọn cho `.settings-appver-*` và cảnh báo.
- Test: `apps/gateway/test/admin-settings.test.mjs`, `apps/admin/src/settings/SettingsPage.test.tsx`, `apps/admin/src/App.test.tsx`, `apps/mfe-conversation/src/chat/errors.test.ts`.

## Đã kiểm / chưa kiểm
- Đã đọc và rà tĩnh toàn bộ mã, contract, cách app xử lý lỗi từng route và logic test.
- **Chưa chạy** build/test (môi trường này được dặn không chạy lệnh; người khác sẽ chạy `pnpm build`, `pnpm --filter @vietlearning/gateway test`, `pnpm --filter @vietlearning/admin test`, `pnpm --filter @vietlearning/mfe-conversation test` hoặc `pnpm test`).
