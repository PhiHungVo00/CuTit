# Nâng thư viện có cảnh báo bảo mật (issue #400, PR #401)

Ngày 25–26/12/2026. Phiên Claude điều phối và rà; agy CLI 1.6.4 (`gemini-helium-high`) viết Vite/vitest/override, Fastify 5, drizzle, react-router 7, zod 4. Codex (bản 0.180.0-alpha.5.1 kèm app) hết credit nên không dùng. Claude tự sửa vài chỗ nhỏ để build đạt.

## Đã nâng
| Gói | Bản mới | Cách |
|---|---|---|
| vite | 6.4.6 | khai trong `package.json` |
| vitest | 4.1.12 | khai trong `package.json` (bỏ tinypool) |
| tar, parse5, unzipper, uuid, glob, esbuild | 8.2.0, 8.1.1, 0.12.5, 11.1.1, 14.0.9, 0.25.12 | override trong `pnpm-workspace.yaml`, gắn theo gói cha |
| fastify và plugin `@fastify/*` | 5.12.10 | find-my-way 9.11.0, fast-jwt 6.3.8 đi theo |
| drizzle-orm / drizzle-kit | 0.45.4 / 0.31.11 | schema không đổi, `db:generate` báo không có gì để migrate |
| react-router-dom | 7.18.8 | `useTransitions={false}` để điều hướng như bản 6 |

## Chưa nâng
- **zod 4**: vượt ngân sách "Dự án 4 Mở Tin nhắn lần đầu" (53,12 → 67,05 kB, trần 53,45) và "GĐ3 Hội thoại dùng chung" (12,48 / 12,46). Chờ chủ dự án quyết. Còn 5 cảnh báo (cùng một lỗi cạn bộ nhớ). Bản thử nằm ở nhánh cục bộ `zod4-tam`, đã build đạt, chưa chạy test.
- Theo lockfile, 192/197 cảnh báo hết khớp. Cảnh báo chỉ đóng sau khi gộp vào `main`.

## Ngân sách kích thước
- **Chủ dự án chốt ngày 25/12/2026** (thẻ quyết định): nâng react-router 7 và tăng trần gói "Tải ban đầu" 67,5 → tối đa 74 kB. Đặt 73,4 kB, đo 67,34 → 73,15 kB (đã trỏ vào bản production của router, tiết kiệm khoảng 0,6 kB). Không đổi trần gói nào khác.
- Vite 6 đổi cách xuất JSON làm gói dữ liệu A1 lên 22,31 kB (trần 21,8). Thêm `json: { stringify: false }`, còn 21,71 kB.

## Thay đổi đi kèm
- drizzle từ 0.44 gắn giá trị tham số (email, mã) vào thông báo lỗi. `apps/gateway/src/lib/dbErrorRedact.ts` lọc ở log pino, Sentry, phản hồi lỗi, SSE chat và script; có test `test/db-error-redact.test.mjs`. So mã lỗi `23505`, `23503`, `40P01` đã dò qua `cause`.
- Khai `@types/node` ở gốc: vitest 4 không còn kéo kiểu Node cho `tsc` của các MFE.
- Không sửa, không skip test cũ.

## Đã kiểm
- `pnpm build` 22/22, `lint:boundaries` sạch, size-limit đạt.
- `pnpm test` trên máy Windows. Gateway còn 3 ca đỏ giống nhau từ trước khi nâng Fastify: 2 ca thiếu `pg_dump`, 1 ca đăng nhập Google (đối chiếu với CI). `CallScreen.live` chập chờn khi chạy cả bộ, chạy riêng đạt. Test content/contracts/mfe-path đỏ một lượt do `dist` cũ trên máy, dựng lại sạch thì đạt.
- tar 8: gọi `extractTemplate` của `@capacitor/cli` với ba mẫu Android/iOS, giải nén được.

## Chưa kiểm
- Máy thật, APK trên thiết bị. Chưa chạy e2e trên máy (để CI).
- Chưa cập nhật máy chủ. Khi cập nhật nhớ rằng Fastify, drizzle đã đổi bản lớn.

## Sửa sau CI (26/12)
CI "Gateway trên Postgres" đỏ: drizzle 0.45 tự truyền `prepare: false` cho câu không đặt tên, đè mất việc giữ câu lệnh đã chuẩn bị (mỗi câu có tham số tốn thêm một lượt đi về tới DB). Sửa: đường của drizzle dùng `withPreparedStatements(client, { force: true })` (`apps/gateway/src/db/client.ts`), thêm test giả không cần Postgres; test cũ giữ nguyên. Đã chạy trên máy: build gateway, `db-client-options` 3 đạt / 1 bỏ qua (máy không có Postgres, CI kiểm phần này).
- Test "bấm Google" (`mfe-learner`) chập chờn trên CI: phần dựng router của test (`account/testkit.tsx`) nay tắt `useTransitions` giống `main.tsx`; điều test kiểm, thời gian chờ và danh sách test giữ nguyên.

## zod 4 (26/12, chủ dự án chốt "Nâng luôn, tăng trần")
- zod 3.25.76 → 4.6.7 ở contracts, api-client, gateway, host-shell.
- Giữ hành vi zod 3 (Codex rà): `contracts/src/api/wire-formats.ts` (uuid, datetime, url), `gateway/src/lib/validationIssues.ts` (định dạng lỗi trả client, không lộ `input`), cấu hình URL trong `gateway/src/config.ts`; test mới `contracts/test/zod-runtime.test.mjs`. Không sửa test cũ.
- **Tăng trần** (chủ dự án chốt 26/12): "Mở Tin nhắn lần đầu" 53,45 → 67,3 kB (đo 53,12 → 67,25 kB). Trần khác giữ nguyên.
- Gói "Hội thoại dùng chung" vượt 26 B: gọn `mfe-conversation/src/call/silenceDetector.ts` (gộp hai hàm riêng vào `push`), còn 12,457/12,46 kB.
- Đã chạy trên máy: build 22/22, lint:boundaries sạch, ngân sách 58/58. Test toàn bộ: một số tệp hết giờ khi máy đang tải nặng, chạy riêng đều đạt; còn 3 test Gateway đỏ như trước khi nâng (2 `backup-azure` thiếu `pg_dump`, 1 đăng nhập Google chưa cấu hình).
- Công cụ: Codex CLI 0.180.0-alpha.5.1 (Sol 6.2 medium) rà hành vi; hết lượt giữa chừng khi gọt dung lượng nên dùng agy 1.6.4 (Gemini Helium), chỉ giữ phần sửa ở một tệp.

## Sau lượt rà bảo mật (26/12)

- Codex rà chỉ đọc toàn bộ diff so với `main`: không có lỗi mức nghiêm trọng/cao.
- Đã sửa 2 lỗi do PR: bộ lọc lỗi DB nay trả thông báo cố định (kèm SQLSTATE) thay vì giữ thông báo driver; bỏ dòng import trùng trong `scripts/content-seed.ts`.
- Cập nhật các khẳng định của `test/db-error-redact.test.mjs` cũ cho hành vi mới (placeholder SQL nay nằm ở trường `query`), thêm 2 ca.
- Gateway build qua; test chỉ còn 3 lỗi đã biết sẵn (2 backup-azure thiếu `pg_dump`, 1 data-isolation Google). Chưa thử PostgreSQL thật.
- 3 rủi ro có sẵn trên `main` (X-Forwarded-For, token sau đăng xuất, tổng dung lượng multipart) chưa sửa trong PR này.
