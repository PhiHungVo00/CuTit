# Nhật ký việc: Thông báo đẩy hàng loạt & Hủy sự kiện nhóm

- **Ngày:** 2026-12-26
- **Issue / PR:** #434 / PR nháp #437
- **Thư mục làm việc:** `C:/D/github/CuTit/.claude/worktrees/affectionate-cohen-8bca5f`
- **Ghi chú môi trường:** Có sẵn các thay đổi chưa commit của công việc khác trong worktree (`apps/admin/src/staff/*`, `apps/gateway/src/routes/calls.ts`, `apps/gateway/src/scripts/admin-cli.ts`, ...); giữ nguyên, không đụng tới. Không đụng `PrivateEventsPage.tsx`, không đổi phiên bản app (`apps/host-shell/package.json`), không sửa migration cũ, không commit, không push.

## Đã làm

### A) Thông báo đẩy hàng loạt do chủ app soạn
- **DB & Migration mới:** `apps/gateway/drizzle/0032_push_broadcasts_event_cancel.sql` (sinh bằng `corepack pnpm --filter @vietlearning/gateway db:generate --name push_broadcasts_event_cancel`):
  - Thêm cột `announcements_opt_in` (mặc định `false`), `announcements_consent_id`, `announcements_updated_at` và partial index `push_tokens_announcements_idx` trên `push_tokens`.
  - Tạo bảng `push_broadcasts` (chỉ lưu số liệu gộp) và `push_broadcast_deliveries` (sổ chống gửi trùng ngắn hạn, tự dọn sau 14 ngày).
- **Contract (`packages/contracts`):**
  - Tệp mới `packages/contracts/src/api/broadcasts.ts` (subpath `@vietlearning/contracts/api/broadcasts`, không kéo `admin.ts` để giữ nhẹ bundle).
  - Mở rộng `PushPayloadSchema` với `type: 'announcement'`, `broadcastId`, `path` theo danh sách đường dẫn cố định `ANNOUNCEMENT_TARGET_PATHS`.
  - Thêm cờ `broadcastPush`, hạn mức `BROADCAST_MAX_PER_DAY`, và audit actions `broadcast.*` vào `admin.ts`.
- **Gateway (`apps/gateway`):**
  - `src/services/push/payload.ts`: kênh `announcements`, hàm `buildAnnouncementPayload` (chỉ-dữ-liệu qua map consent riêng, `priority: 'normal'`, TTL 24h).
  - `src/services/push/tokens.ts`: tách biệt hoàn toàn consent thông báo hàng loạt khỏi consent chat/gọi; tắt chat không mất opt-in thông báo, đổi tài khoản trên cùng token xóa opt-in tài khoản cũ; loại khách.
  - `src/services/push/broadcasts.ts`: CRUD nháp, xem trước (`previewedAt`), xác nhận bắt buộc xem trước + khớp `expectedCount` + kiểm tần suất 24h + công tắc tổng `push`/`broadcastPush`, hủy, gửi theo lô ≤ 500 token idempotent bằng `ON CONFLICT DO NOTHING` trên `push_broadcast_deliveries`, phục hồi an toàn sau restart, dọn bản ghi cũ > 14 ngày.
  - `src/routes/announcements.ts`: `GET /v1/push/preferences`, `PUT /v1/push/announcements` (bắt buộc `announcementCapable: true`, kiểm `MIN_ANNOUNCEMENT_BUILD`, loại khách 403), `DELETE /v1/push/announcements/:consentId`.
  - `src/routes/admin/broadcasts.ts`: toàn bộ dùng `guard('owner')`; `/confirm` đọc `settings.read()` trước khi mở transaction (tránh deadlock PGlite 1 kết nối), kiểm lại TOTP qua `verifyTotpCode` + rate limit + audit `admin_audit_log`.
  - `src/jobs/broadcastDispatch.ts`: job quét mỗi 30 giây (tắt ở `NODE_ENV=test`), gắn vào `app.ts`.
  - `src/services/account/export.ts`: bổ sung `announcementsOptIn` vào bản xuất dữ liệu người học.
- **Android & Native:**
  - `NotificationChannels.java`: thêm kênh `announcements` (`IMPORTANCE_DEFAULT`).
  - `AnnouncementRules.java`: parse dữ liệu FCM thuần (test được trên JVM), ép danh sách đường dẫn cố định, tag `ann:<broadcastId>`.
  - `PushConsent.java` + `PushSupportPlugin.java`: file riêng `noBackupFilesDir/announcement-push-v1` + hàng đợi thu hồi `becutit.pendingAnnouncementRevocations`; hủy chỉ các thông báo tag `ann:`.
  - `IncomingCallMessagingService.java` + `MainActivity.java`: kiểm cờ đồng ý `acceptsAnnouncement` trên máy trước khi vẽ hoặc mở intent cũ.
  - `packages/native/src/push.ts`, `apps/host-shell/src/native/pushSync.ts`, `announcementRest.ts`, `pushWiring.ts`, `AnnouncementPrompt.tsx`: mặc định tắt, tự tắt khi đăng xuất/đổi tài khoản, tắt không gọi `unregisterPush()` của chat; tách `announcementRest.ts` khỏi `packages/api-client/src/social/rest.ts` để giữ nguyên ngân sách gói `SocialRoute`.
  - `apps/mfe-learner/src/settings/groups/QuyenRiengTu.tsx`: chỉ thêm slot `<div data-announcement-push="toggle" hidden />` (không tăng bundle `SettingsRoute`).
- **Admin (`apps/admin`):**
  - Màn mới `src/broadcasts/BroadcastsPage.tsx` (lazy, chỉ `owner`), icon `megaphone` riêng trong `ops.tsx`, hướng dẫn `AdminGuide.tsx`, nhãn vi/en `i18n.tsx`.
  - Thêm `broadcastPush` và `BROADCAST_MAX_PER_DAY` vào `SettingsPage.tsx` + `runtimeMessages.ts`.

### B) Hủy sự kiện nhóm đã lên lịch hoặc đang diễn ra
- Thêm trạng thái `cancelled`, cột `cancelled_at`, `cancelled_reason` và cập nhật constraint trong `schema.ts` + migration `0032_push_broadcasts_event_cancel.sql`.
- Giữ nguyên `AdminEventSchema.state` (6 trạng thái) để **không sửa `PrivateEventsPage.tsx`**; thêm `AdminEventCancelResultSchema` và mở rộng `AdminManagedEventsSchema.events.state` có `'cancelled'`.
- Gateway: `cancelEvent` trong `src/services/social/privateEvents.ts`, route `POST /admin/v1/private-events/:id/cancel` (`guard('reviewer')`, owner đi qua tự động), audit `event.cancel`.
- Admin: bổ sung nút/biểu mẫu hủy sự kiện kèm lý do trong `PrivateEventControls.tsx` + `privateEventControlsMessages.ts`, giữ `'cancelled'` trong bộ lọc `PrivateEventsWorkspace.tsx`.

## Đã kiểm tra (số đo thật)
- Biên dịch TypeScript + build: `contracts`, `api-client`, `native`, `gateway`, `admin`, `mfe-learner`, `host-shell` đều PASS.
- `corepack pnpm lint:boundaries`: PASS — `no dependency violations found (1552 modules, 4060 dependencies cruised)`.
- `corepack pnpm --filter @vietlearning/host-shell size`: PASS (không nới trần nào):
  - `Tải ban đầu: JS khung app + React`: **67.07 kB** / 67.5 kB
  - `CSS tải đầu (index-*.css)`: **12.18 kB** / 12.2 kB
  - `CSS lười theo nhóm màn`: **14.59 kB** / 14.6 kB
  - `CSS lười nhóm Cài đặt / Góp ý / Riêng tư (cu-settings)`: **1.38 kB** / 1.5 kB
  - `M12 Cài đặt mục lục + trang con (lazy)`: **4.79 kB** / 6 kB
  - `Dự án 4 Mở Tin nhắn lần đầu: gồm cả import tĩnh (lazy)`: **53.35 kB** / 53.45 kB
- Gateway tests (`node --test`):
  - `broadcasts.test.mjs`: 1/1 PASS (chỉ dùng FCM giả).
  - `private-event-management.test.mjs`: 4/4 PASS.
  - `push.test.mjs`: 32/32 PASS.
  - `admin-settings.test.mjs`, `ban-be-schema-migration.test.mjs`, `private-events.test.mjs`: PASS.
  - `data-isolation.test.mjs`: 136/138 PASS — cả 3 route mới (#116 `GET /v1/push/preferences`, #117 `PUT /v1/push/announcements`, #118 `DELETE /v1/push/announcements/:consentId`) và kiểm phủ route đều PASS; chỉ ca #125 `POST /v1/me/identities/google` lỗi sẵn 401 `invalid_credentials` (không thuộc phạm vi việc này).
- Admin Vitest: 4/4 tệp, 47/47 tests PASS (`App.test.tsx`, `BroadcastsPage.test.tsx`, `PrivateEventControls.test.tsx`, `SettingsPage.test.tsx`).
- Host-shell Vitest: 2/2 tệp, 56/56 tests PASS (`pushConsent.test.ts`, `pushSync.test.ts`).
- Android (`cap sync android` + Gradle JDK 21):
  - `:app:testPlayDebugUnitTest`: 39/39 PASS (`AnnouncementRulesTest`: 3/3, `IncomingCallRulesTest`: 15/15, ...).
  - `:app:assemblePlayDebug`: BUILD SUCCESSFUL (`app-play-debug.apk`, 12.31 MB).

## Chưa kiểm tra
- Chưa gửi thử FCM thật tới thiết bị Android thật (theo yêu cầu chỉ dùng FCM giả).
- Chưa chạy e2e trình duyệt (Playwright) cho `BroadcastsPage` và luồng hủy sự kiện nhóm.
- Chưa kiểm thử cài APK debug và nhận/tắt/mở thông báo nền thực tế trên máy Android.
- Chưa rà `kien-truc` / `/code-review` / `/security-review` trước khi gộp.

## Bổ sung
- Job gửi ngủ khi rảnh (không quét DB khi không có chiến dịch, để Neon được ngủ); `broadcast-dispatch-idle.test.mjs` + `broadcasts.test.mjs` 12/12 PASS. Còn lại: có chiến dịch đến hạn mà công tắc tắt thì job vẫn thử lại mỗi 30 giây.
