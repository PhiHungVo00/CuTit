# 2026-12-30 — Sửa 3 lỗi rà mã: báo cáo nhóm, báo cáo cuộc gọi, ẩn bản tin đã gửi (issue #574)

- **Người / phiên agent:** Antigravity (Gemini Helium High)
- **Issue:** #574

## Đã làm

1. **Báo cáo nhóm chọn được thành viên bị báo cáo**
   - `apps/mfe-social/src/privacy/BlockReport.tsx`: mở rộng `ReportTarget` nhánh `group` thêm `members?: { id: string; displayName: string }[]`; thêm chọn "Cả nhóm" hoặc một thành viên (`<select className={input}>`, `min-height: 48px`, `width: 100%`), gửi `reportedUserId` khi chọn người (để trống thì không gửi); thêm chữ song ngữ vi/en (`safety.reportWho`, `safety.wholeGroup`) ngay trong `useLocalT` / `LOCAL_KEYS` của chunk lười. Không thêm CSS mới.
   - `apps/mfe-social/src/groups/GroupInfo.tsx`: truyền danh sách thành viên đã tải (`list.members.map(({ id, displayName }) => ({ id, displayName }))`) vào `ReportForm`.
   - Test: `apps/mfe-social/src/privacy/BlockReport.test.tsx`, `apps/mfe-social/src/groups/Groups.test.tsx`.

2. **Báo cáo cuộc gọi sau khi tự cúp máy**
   - `apps/mfe-social/src/call/CallScreen.tsx`: trong `hangup()`, khi cuộc gọi đã kết nối (`r.current.joinedServer && !!r.current.callId`) thì dọn dẹp (`teardown(true)`) rồi dừng ở màn kết thúc (`phase = 'ended'`, `call.endedHangup`) để người dùng vẫn bấm được "Báo cáo cuộc gọi" hoặc "Quay lại tin nhắn". Luồng chưa kết nối (bấm quay lại ở màn `prepare`/`denied`) giữ nguyên rời màn ngay. Bổ sung suy luận `endedPeerId`/`endedPeerName` từ `people` nếu không có `peerId` trong props (và xóa `people` khi phiên đăng nhập đổi).
   - Test: `apps/mfe-social/src/call/Call.test.tsx` (cập nhật các test gác máy trước đó và thêm test tự cúp mở báo cáo cuộc gọi + quay lại khi chưa kết nối).

3. **Rút lại (ẩn/hiện) bản tin đã gửi khỏi màn Thông báo**
   - Schema & migration 0036 (chưa phát hành):
     - `packages/contracts/src/db/schema.ts`: thêm `hiddenAt: ts('hidden_at')` vào bảng `pushBroadcasts`.
     - `apps/gateway/drizzle/0036_reports_targets_pitch_refs.sql`: thêm `ALTER TABLE "push_broadcasts" ADD COLUMN "hidden_at" timestamp with time zone;--> statement-breakpoint`.
     - `apps/gateway/drizzle/meta/0036_snapshot.json`: bổ sung cột `hidden_at` vào `public.push_broadcasts`.
   - Contract & API client:
     - `packages/contracts/src/api/broadcasts.ts`: thêm `BroadcastVisibilitySchema` (`{ hidden: boolean }`) và trường `hiddenAt: Iso.nullable()` vào `BroadcastItemSchema`.
     - `packages/contracts/src/api/admin.ts`: thêm `'broadcast.hide'`, `'broadcast.unhide'` vào `AUDIT_ACTIONS`.
     - `packages/api-client/src/admin.ts`: thêm `setBroadcastVisibility(id, body)` gọi `POST /admin/v1/broadcasts/:id/visibility`.
   - Gateway:
     - `apps/gateway/src/services/push/broadcasts.ts`: trả `hiddenAt` trong `toItem`; thêm `setBroadcastHidden(db, id, hidden, now)` (chỉ cho trạng thái `sent`, 404/409 rõ ràng, idempotent).
     - `apps/gateway/src/routes/admin/broadcasts.ts`: thêm `POST /broadcasts/:id/visibility` dùng cùng guard `owner`, ghi nhật ký quản trị `broadcast.hide` / `broadcast.unhide` qua `withAdminAudit`.
     - `apps/gateway/src/routes/announcements.ts`: thêm điều kiện `isNull(b.hiddenAt)` trong `GET /v1/announcements`.
   - Admin:
     - `apps/admin/src/broadcasts/BroadcastsPage.tsx`: thêm nút "Ẩn khỏi hộp thư" / "Hiện lại" (song ngữ vi/en) cho bản tin đã gửi hiển thị trong hộp thư (hoặc đang bị ẩn), hiển thị nhãn "Đã ẩn khỏi hộp thư" khi `hiddenAt` khác null.
     - `apps/admin/src/friendly.ts`, `apps/admin/src/i18n.tsx`: thêm nhãn nhật ký quản trị vi/en cho `broadcast.hide` / `broadcast.unhide`.
   - Test: `apps/gateway/test/announcements.test.mjs`, `apps/admin/src/broadcasts/BroadcastsPage.test.tsx`.

## Tệp không đụng (theo yêu cầu)
- Không sửa `apps/host-shell/src/screens/thong-bao`, `packages/ui/src/cu/cu-chat.css`, `apps/mobile`, `apps/host-shell/.size-limit.cjs`, các migration đã phát hành.
- Không thêm thư viện, không thêm CSS, không thêm migration, không commit/push/branch/stash/merge/deploy.

## Đã kiểm
- `corepack pnpm install --frozen-lockfile --prefer-offline` → thành công (908 gói từ cache, 0 tải mới, không đổi lockfile).
- `corepack pnpm --filter @vietlearning/gateway... build` → đạt (gồm `content`, `prompts`, `contracts`, `shared`, `audio-dsp`, `gateway`).
- `corepack pnpm --filter @vietlearning/gateway db:generate --name drift_check` → `No schema changes, nothing to migrate` (không sai lệch với migration 0036).
- `corepack pnpm --filter @vietlearning/state build`, `@vietlearning/ui build`, `@vietlearning/api-client build`, `@vietlearning/native build` → đạt.
- `corepack pnpm --filter @vietlearning/mfe-social build` (`tsc --noEmit`) → đạt.
- `corepack pnpm --filter @vietlearning/admin exec tsc --noEmit` → đạt.
- `node --test apps/gateway/test/announcements.test.mjs apps/gateway/test/broadcasts.test.mjs apps/gateway/test/chat-reports.test.mjs` → **16 pass, 0 fail, 1 skip** (skip có sẵn: test khóa đồng thời Postgres).
- `corepack pnpm --filter @vietlearning/mfe-social exec vitest run src/privacy/BlockReport.test.tsx src/groups/Groups.test.tsx src/call/Call.test.tsx` → **3 tệp, 106/106 pass**.
- `corepack pnpm --filter @vietlearning/admin exec vitest run src/broadcasts/BroadcastsPage.test.tsx src/friendly.test.ts` → **2 tệp, 5/5 pass**.
- `corepack pnpm lint:boundaries` → `no dependency violations found (1687 modules, 4633 dependencies cruised)`.

## Chưa kiểm
- Chưa dựng toàn repo (`pnpm build`), chưa chạy E2E trình duyệt hoặc kiểm chụp ảnh thực tế trên điện thoại 320px / desktop 3 cột.
- Chưa kiểm thử trên Postgres thật (đã chạy trên PGlite trong `node --test`).
- Chưa kiểm trên `apps/mobile` (React Native) vì có lệnh không sửa `apps/mobile`.
- Chưa kiểm `size-limit` vì chưa dựng `apps/host-shell`.
- `GroupInfo` chưa lọc chính người đang đăng nhập khỏi danh sách thành viên vì `ConversationScreen` / `GroupInfo` hiện chưa nhận `selfId` (nếu chọn chính mình, Gateway từ chối 400 `invalid_request`).
