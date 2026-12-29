# Nhật ký việc: Thông báo bảo trì, tạm ngưng AI và mở rộng Số liệu

- **Ngày:** 2026-12-26
- **Người thực hiện:** Gemini Helium (High) — phiên viết code trực tiếp (không mở issue, không commit, không đổi nhánh)
- **Trạng thái:** Đã viết code và test; **chưa chạy build/test** (môi trường phiên bị chặn `run_command`, người điều phối sẽ build và kiểm thử)

## Việc đã làm

### 1. Hợp đồng (`packages/contracts`)
- [appVersion.ts](../../../packages/contracts/src/api/appVersion.ts): thêm `MAINTENANCE_MESSAGE_MAX = 280`, `MaintenanceMessageSchema`, `MaintenanceNoticeSchema` (ràng buộc `startsAt < endsAt`, chữ thuần đã `trim`). Mở rộng `AppVersionResponseSchema` bằng `maintenance` (`.nullable().optional()`) và `aiPaused` (`.optional()`) để dùng lại đúng lượt gọi `GET /v1/app/version` sẵn có, không thêm request mới và giữ tương thích bản lưu cũ.
- [admin.ts](../../../packages/contracts/src/api/admin.ts): thêm `AdminMaintenanceSchema` trong `OverridesSchema` và `AdminSettingsUpdateSchema` (không thêm vào `ceilings`/`effective`). Mở rộng `AdminMetricsSchema` với `dailyLimit`/`todayPct` cho từng dòng AI, nhóm `storage` (`feedbackFiles`, `feedbackBytes`, `chatFiles`, `chatBytes`, `audioAssets`, `pendingBlobDeletions`) và nhóm `content` (`latestReleaseVersion`, `entries`, `audio`, `jobs`). Không đụng contract hay route `contentAudio`.

### 2. Gateway (`apps/gateway`)
- [runtimeSettings.ts](../../../packages/gateway/src/services/admin/runtimeSettings.ts): hỗ trợ lưu/xóa `overrides.maintenance` trong cột JSONB sẵn có (không cần migration), xuất `AI_FEATURE_KEYS` và `isAnyAiPaused`. Mọi cập nhật qua `PUT /admin/v1/settings` tự ghi `admin_audit_log` (`settings.update`) trong cùng transaction.
- [appVersion.ts](../../../packages/gateway/src/routes/appVersion.ts) & [app.ts](../../../apps/gateway/src/app.ts): truyền `clock` vào `appVersionRoutes`; trả `maintenance` khi `enabled === true` và `endsAt > now` (để app tự bật/tắt đúng mốc không cần hỏi lại server), trả `aiPaused` khi chủ app tạm tắt ít nhất một tính năng trong `tutor`/`stt`/`tts`/`vision` mà máy chủ đang bật.
- [metrics.ts](../../../packages/gateway/src/services/admin/metrics.ts): bổ sung số tổng hợp dung lượng tệp góp ý/chat đang lưu (`coalesce(sum(bytes), 0)::text` tránh tràn số nguyên 32-bit), số bản ghi `audio_assets`, số `blob_deletions` chờ xóa, `% hạn mức ngày` của từng năng lực AI, và số mục nội dung/âm thanh/việc nền theo trạng thái + bản phát hành mới nhất. Chỉ số gộp, không định danh, không thêm quyền mới (giữ `guard('owner')`).

### 3. Trang quản trị (`apps/admin`)
- [i18n.tsx](../../../apps/admin/src/i18n.tsx): thêm đủ chuỗi vi/en cho thông báo bảo trì và các mục số liệu mới (nhãn ngắn gọn cho màn 320px).
- [SettingsPage.tsx](../../../apps/admin/src/settings/SettingsPage.tsx): thêm khối "Thông báo bảo trì" với công tắc bật/tắt, ô vi/en (280 ký tự, bộ đếm tách khỏi `<label>` để giữ tên trợ năng sạch), ô chọn thời điểm bắt đầu/kết thúc, nút xóa về mặc định (`null`), kiểm lỗi phía client và liệt kê trong hộp xác nhận trước khi lưu.
- [MetricsPage.tsx](../../../apps/admin/src/metrics/MetricsPage.tsx): thêm cột "Hạn mức ngày" và "% hạn mức" (đánh dấu màu cảnh báo từ 80% / 100%) trong bảng AI, thêm khối "Dung lượng lưu trữ" và khối "Nội dung theo trạng thái". Không đụng `PrivateEventsPage.tsx`.

### 4. App người học (`apps/host-shell`)
- [storage.ts](../../../packages/host-shell/src/update/storage.ts): thêm `readSavedServiceStatus`, `activeMaintenanceOf`, `nextMaintenanceDelayMs` thuần JS (không kéo Zod) để đọc offline từ `localStorage` (`becutit.update`).
- [ServiceBanner.tsx](../../../apps/host-shell/src/notice/ServiceBanner.tsx): component nạp lười riêng (không vào `app-*.js`, không vào `UpdateLayer-*.js`, không vào `index-*.css`, không đụng `apps/mfe-conversation`). Hiển thị chữ thuần bằng bảng màu sáng Cu Tít (`--ct-chip2-bg`, `--ct-chip2-ink`, `--ct-chip2-line`), `overflowWrap: 'anywhere'` cho màn 320px, nằm trên `<main>` trong luồng thường nên không che thanh tab hay nút.
- [DeferredUpdateLayer.tsx](../../../apps/host-shell/src/update/DeferredUpdateLayer.tsx): đọc `maintenance`/`aiPaused` từ response có sẵn hoặc bộ nhớ máy khi offline, hẹn giờ theo mốc bắt đầu/kết thúc kế tiếp (kèm `visibilitychange`), và chỉ nạp `ServiceBanner` khi thật sự có thông báo.

### 5. Test đã viết/cập nhật
- `apps/gateway/test/admin-settings.test.mjs` (thêm kiểm `aiPaused` khi tắt/bật từng khóa AI và kiểm `maintenance`: validate, audit `settings.update`, `/v1/app/version` khi bật/tắt/hết hạn/xóa)
- `apps/gateway/test/admin-metrics.test.mjs` (bổ sung fixture và kiểm `ai` `%`, `storage`, `content`, không lộ PII/nội dung)
- `apps/gateway/test/app-version.test.mjs` (kiểm mặc định `maintenance: null`, `aiPaused: false`)
- `apps/admin/src/settings/SettingsPage.test.tsx` (kiểm validate, lưu và xóa thông báo bảo trì)
- `apps/admin/src/metrics/MetricsPage.test.tsx` (cập nhật fixture, kiểm cột `%` hạn mức và 2 khối mới)
- `apps/host-shell/src/update/storage.test.ts` (test đọc offline, dữ liệu hỏng, khung giờ, độ trễ)
- `apps/host-shell/src/notice/ServiceBanner.test.tsx` (test chữ thuần chống HTML, vi/en, gộp hai thông báo)

## Ràng buộc & phần còn thiếu
- **Chưa chạy lệnh build/test/`size-limit`/e2e:** người điều phối cần chạy build monorepo, `pnpm test`, `pnpm --filter @vietlearning/host-shell size` và chụp màn 320px/390px để duyệt giao diện.
- **Dung lượng tệp âm thanh (`audio_assets` và `content_audio`):** schema DB hiện chỉ lưu metadata khóa tệp, không có cột `bytes`, nên trang Số liệu chỉ hiển thị số bản ghi (ghi chú rõ ngay trên nhãn). Muốn có tổng dung lượng byte của âm thanh cần quét kho tệp nền hoặc thêm cột ở migration riêng (ngoài phạm vi lần này).
- **Không đụng:** `apps/mfe-conversation`, `.size-limit.cjs`, `contentAudio` (route/contract), `PrivateEventsPage.tsx`, migration DB.
