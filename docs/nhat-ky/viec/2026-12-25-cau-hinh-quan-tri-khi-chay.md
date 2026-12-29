# Cấu hình quản trị khi Gateway đang chạy

Phiên Codex cho issue #390 và PR nháp #392.

- Owner đọc và cập nhật ở `/admin/v1/settings`. PUT chỉ cập nhật các khóa được gửi. Giá trị `null` bỏ ghi đè và trả về cấu hình theo môi trường. `ceilings` hiển thị trần môi trường và điều kiện nhà cung cấp. `effective` là giá trị Gateway áp dụng.
- Công tắc gồm `chat`, `liveCall`, `privateEvents`, `friendChallenges`, `diligence`, `push`. Công tắc chat áp dụng cho nhắn tin xã hội, nhóm, WebSocket và cuộc gọi giữa người học. Khi tắt chat, bốn tính năng phụ thuộc cũng tắt theo. Hạn mức AI vẫn dùng cho phần học với Cu Tít.
- Hạn mức gồm `GLOBAL_MAX_TURNS_PER_DAY`, `GLOBAL_MAX_LLM_TOKENS_PER_DAY`, `GLOBAL_MAX_STT_SECONDS_PER_DAY`, `GLOBAL_MAX_VISION_PER_DAY`, `GLOBAL_MAX_LIVE_SECONDS_PER_DAY`, `LIVE_MAX_CALL_SECONDS`, `LIVE_MAX_SECONDS_PER_DAY`. Ghi đè bằng 0 chặn lượt tính theo hạn mức đó. Với hạn mức AI cũ, giá trị 0 đặt qua môi trường vẫn giữ nghĩa ngừng áp dụng trần như trước. `LIVE_MAX_SESSIONS_PER_DAY` nằm ngoài danh sách đợt này.
- Gateway dùng bộ nhớ đệm 15 giây mỗi tiến trình. Thao tác ghi thành công làm mất hiệu lực bộ nhớ đệm tại tiến trình nhận yêu cầu. Khi đọc DB lỗi, Gateway dùng cấu hình hợp lệ gần nhất. Hai thay đổi đồng thời trên hai khóa được hợp nhất trong DB. Thay đổi và mục audit `settings.update` cùng vào một giao dịch. Cột `admin_audit_log.action` hiện dùng text tự do.

## Tệp

- Hợp đồng và client gồm `packages/contracts/src/api/admin.ts`, `packages/contracts/src/api/content.ts`, `packages/contracts/src/db/schema.ts` và `packages/api-client/src/admin.ts`.
- Migration gồm `apps/gateway/drizzle/0028_admin_runtime_settings.sql`, `apps/gateway/drizzle/meta/0028_snapshot.json` và `apps/gateway/drizzle/meta/_journal.json`.
- Gateway gồm `app.ts`, `pipeline/RequestPipeline.ts`, `services/admin/runtimeSettings.ts`, `services/admin/metrics.ts`, `services/push/notify.ts` và `routes/admin/{index,metrics,settings}.ts` dưới `apps/gateway/src`.
- Các tuyến người học dưới `apps/gateway/src/routes` gồm `calls.ts`, `chatAttachments.ts`, `chatGroups.ts`, `chatReports.ts`, `chatSocial.ts`, `diligence.ts`, `friendChallenges.ts`, `friends.ts`, `live.ts`, `meAvatar.ts`, `privateEvents.ts`, `pushTokens.ts`, `speech.ts`, `verifiedXp.ts`, `ws.ts`.
- Test gồm `apps/gateway/test/admin-settings.test.mjs` và `apps/gateway/test/admin-helpers.mjs`.

Tham khảo quy trình sinh migration từ [tài liệu Drizzle Kit](https://github.com/drizzle-team/drizzle-orm-docs/blob/main/src/content/docs/drizzle-config-file.mdx). Tái sử dụng quy trình DB, phân quyền và audit sẵn có của repo.

## Kiểm tra

- `node node_modules/typescript/bin/tsc -b packages/contracts packages/api-client apps/gateway` đạt sau khi build các phụ thuộc nội bộ `shared`, `audio-dsp`, `content`, `prompts`.
- `node --test --test-concurrency=1 apps/gateway/test/admin-settings.test.mjs apps/gateway/test/admin-metrics.test.mjs packages/api-client/test/admin.test.mjs` đạt 29/29. Kiểm 401/403, từ chối cấu hình sai, hoàn tác khi audit lỗi, cập nhật đồng thời, cache khi mất kết nối đọc, WebSocket, và hành vi của đủ 13 khóa trên tuyến người học.
- Chạy chọn lọc `ai-quota.test.mjs`, `live.test.mjs`, `admin-content.test.mjs` với mẫu tên `tr.n to.n c.c|ng.ng d.ng` đạt 4/4. Kiểm hồi quy trần toàn cục, hoàn hạn mức khi kết thúc Live, và hai nhánh ngừng dùng nội dung.
- `git diff --check` đạt. Test Gateway chạy trên PGlite. E2E, PostgreSQL thật, triển khai và nghiệm thu chưa thực hiện.
