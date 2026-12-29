# 2026-12-26 — Form situation/story/dialogue, lọc khóa chat, lọc nhật ký, danh sách việc nền content_jobs

## Làm gì
Thực hiện 4 hạng mục trong `packages/contracts`, `packages/api-client`, `apps/gateway`, `apps/admin` (không cần migration, không mở rộng quyền xem dữ liệu riêng người học, CSS mới chỉ thêm 2 dòng cho checkbox có vùng chạm 44 px):

1. **Form soạn `situation`, `story`, `dialogue` ở `apps/admin`** (thay cho hiển thị JSON chỉ đọc):
   - Bổ sung `situation`, `story`, `dialogue` vào `templates`, `initialDoc`, `validateDoc`, `ItemFields` (`apps/admin/src/content/ItemFields.tsx`).
   - Tách thành phần form vào `apps/admin/src/content/StructuredFields.tsx`: `SituationFields` (scene vi/en, context, a6), `StoryFields` (lines và questions + distractors có thêm/xóa/đổi thứ tự), `DialogueFields` (chọn nút bắt đầu `start`, nodes, options, tùy chọn bật/tắt `context` và `a6`, thêm/xóa/đổi thứ tự dòng).
   - Cập nhật tiêu đề trong `ItemEditor.tsx`, thêm `formalityLabels` trong `labels.ts`, sửa nhánh render option của `ValueField` để không đổi mã nút thành `Fluent`.
   - Thêm nhãn và thông báo lỗi vi/en đầy đủ trong `apps/admin/src/i18n.tsx`.

2. **Trang tài khoản — lọc "đang bị khóa chat" + hiện hạn khóa & lý do**:
   - Contract (`packages/contracts/src/api/admin.ts`): thêm `chatRestricted?: 'true' | 'false'` vào `AdminUsersQuerySchema`, `chatRestricted?: boolean` vào `AdminUserItemSchema`, `AdminChatRestrictionSchema` + `chatRestriction?: AdminChatRestriction | null` vào `AdminUserDetailSchema`.
   - Gateway: thêm `getActiveRestriction` (`apps/gateway/src/services/chat/restrictions.ts`), lọc và trả `chatRestricted` ở `listUsers` + trả `chatRestriction` ở `loadUserDetail` (`apps/gateway/src/services/admin/users.ts`), truyền `clock()` ở `apps/gateway/src/routes/admin/users.ts`.
   - Admin UI (`apps/admin/src/users/UsersPage.tsx`): thêm bộ lọc `Khóa chat`, gắn nhãn `Đang bị khóa chat` trên dòng danh sách, hiện `Hạn khóa chat` (`Vĩnh viễn` nếu `null`) và `Lý do khóa chat` trong chi tiết; đồng bộ trạng thái `chatRestricted` sau thao tác.

3. **Nhật ký quản trị — lọc theo loại thao tác và khoảng ngày UTC**:
   - Contract (`packages/contracts/src/api/admin.ts`): tách `AUDIT_LEGACY_ACTIONS`, `AuditFilterActionSchema`, thêm `AdminAuditQuerySchema` (`action`, `from`, `to` định dạng `YYYY-MM-DD` hợp lệ lịch, `from <= to`, `cursor`, `limit`).
   - API client (`packages/api-client/src/admin.ts`): cập nhật `audit(q?: AdminAuditQuery)` truyền đủ `action`, `from`, `to`, `cursor`, `limit`.
   - Gateway: thêm `AdminAuditFilter` trong `listAdminAudit` (`apps/gateway/src/services/admin/audit.ts`) và cập nhật `apps/gateway/src/routes/admin/audit.ts` dùng `AdminAuditQuerySchema` (chặn `to` theo đầu ngày UTC kế tiếp).
   - Admin UI (`apps/admin/src/audit/AuditPage.tsx`): bộ lọc `Loại thao tác`, `Từ ngày (UTC)`, `Đến ngày (UTC)`, nút `Xóa bộ lọc`, báo lỗi khi `from > to`, giữ danh sách khi lỗi tải thêm, không gọi lại API khi đổi ngôn ngữ.

4. **Danh sách việc nền `content_jobs` (chỉ đọc, chỉ chủ app)**:
   - Contract (`packages/contracts/src/api/admin.ts`): thêm `ContentJobKindSchema`, `ContentJobStatusSchema`, `ContentJobFormatSchema`, `CONTENT_JOB_ERROR_MAX = 160`, `AdminContentJobsQuerySchema`, `AdminContentJobItemSchema`, `AdminContentJobsResponseSchema` (không import `content-import.ts` để tránh kéo schema bundle vào `@vietlearning/contracts/api`).
   - API client (`packages/api-client/src/admin.ts`): thêm `contentJobs(q?: AdminContentJobsQuery)`.
   - Gateway: thêm `apps/gateway/src/routes/admin/jobs.ts` (`GET /admin/v1/jobs`, `guard('owner')`), chỉ trả `id`, `kind`, `status`, `format` (danh sách trắng cho `import`), `error` rút gọn ≤ 160 ký tự, `createdByShort` (8 ký tự), `createdAt`, `updatedAt`. Không trả `payload`, `result`, tên tệp gốc, `lockedBy` hay UUID đầy đủ. Đăng ký trong `apps/gateway/src/routes/admin/index.ts`.
   - Admin UI: thêm `apps/admin/src/jobs/JobsPage.tsx`, `can.viewJobs` (`session.ts`), icon `'jobs'` (`ops.tsx`), mục điều hướng (`App.tsx`), hướng dẫn (`AdminGuide.tsx`).

## Tệp đã tạo / sửa
- `packages/contracts/src/api/admin.ts`
- `packages/api-client/src/admin.ts`
- `apps/gateway/src/services/chat/restrictions.ts`
- `apps/gateway/src/services/admin/users.ts`
- `apps/gateway/src/routes/admin/users.ts`
- `apps/gateway/src/services/admin/audit.ts`
- `apps/gateway/src/routes/admin/audit.ts`
- `apps/gateway/src/routes/admin/jobs.ts` (mới)
- `apps/gateway/src/routes/admin/index.ts`
- `apps/admin/src/content/labels.ts`
- `apps/admin/src/content/ItemFields.tsx`
- `apps/admin/src/content/StructuredFields.tsx` (mới)
- `apps/admin/src/content/ItemEditor.tsx`
- `apps/admin/src/users/UsersPage.tsx`
- `apps/admin/src/audit/AuditPage.tsx`
- `apps/admin/src/jobs/JobsPage.tsx` (mới)
- `apps/admin/src/session.ts`
- `apps/admin/src/ops.tsx`
- `apps/admin/src/App.tsx`
- `apps/admin/src/AdminGuide.tsx`
- `apps/admin/src/styles.css` (+2 dòng `.content-check`)
- `apps/admin/src/i18n.tsx`
- Tests:
  - `apps/gateway/test/admin-users.test.mjs`
  - `apps/gateway/test/admin-audit.test.mjs` (mới)
  - `apps/gateway/test/admin-jobs.test.mjs` (mới)
  - `apps/admin/src/content/StructuredFields.test.tsx` (mới)
  - `apps/admin/src/users/UsersPage.test.tsx`
  - `apps/admin/src/audit/AuditPage.test.tsx` (mới)
  - `apps/admin/src/jobs/JobsPage.test.tsx` (mới)
  - `apps/admin/src/App.test.tsx`

## Đã kiểm thế nào / chưa kiểm gì
- **Đã viết mã và test, đã tự rà tĩnh** schema, import/export, khóa vi/en, ranh giới quyền và privacy.
- **Chưa chạy lệnh build/typecheck/test** (theo yêu cầu "Bạn không chạy được lệnh; viết mã và test, người khác chạy").
- Cần người chạy: `pnpm --filter @vietlearning/contracts build`, `pnpm --filter @vietlearning/api-client build`, `pnpm --filter @vietlearning/gateway build`, `node --test apps/gateway/test/admin-users.test.mjs apps/gateway/test/admin-audit.test.mjs apps/gateway/test/admin-jobs.test.mjs`, `pnpm --filter @vietlearning/admin build`, `pnpm --filter @vietlearning/admin test`.
