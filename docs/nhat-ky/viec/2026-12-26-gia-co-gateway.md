# Gia cố Gateway (issue #432)

**Ai làm:** Codex CLI (phần chính), agy CLI Gemini Helium (sửa 4 test cuối); phiên Claude Code trên máy chủ dự án điều phối, rà và chạy kiểm.
**Nhánh:** `claude/project-thread-xq5ax3`, dựa trên nhánh của PR #401. Phải gộp sau #401.

## Đã làm

- Gia cố cách Gateway xác định IP khi chạy sau proxy; thêm biến `TRUST_PROXY_HOPS`, `TRUST_PROXY_CIDRS` (mẫu ở `.env.example`); khóa giới hạn theo IP gom IPv6 theo /64.
- Gia cố kiểm phiên đăng nhập, dùng chung một luật cho HTTP, đăng ký và WebSocket.
- Thêm trần tổng thân yêu cầu cho các route multipart (`lib/multipartBody.ts`).
- Thêm hai phụ thuộc ghim bản: `@fastify/proxy-addr`, `ipaddr.js`. Không thêm migration, không nâng trần ngân sách.

## Lưu ý khi triển khai

- `HOST` loopback (máy bản thử đang dùng): hành vi proxy giữ nguyên.
- `HOST` khác loopback: phải khai `TRUST_PROXY_CIDRS`. Để trống thì Gateway dùng IP socket, tức mọi người sau cùng một proxy chung một hạn mức theo IP. `render.yaml` chưa khai biến này.
- Access token không còn phiên hợp lệ bị từ chối; client tự làm mới.
- Trùng tệp với #434 (`RequestPipeline.ts`, `authPassword.ts`, `speech.ts`) và PR #428 (`app.ts`, route admin nội dung): có thể phải gộp tay.

## Đã kiểm

Sau khi gộp nhánh nền `ab55b79b`, trên Windows:

- `pnpm build`: 22/22 gói đạt.
- `pnpm lint:boundaries`: không vi phạm.
- Test Gateway đầy đủ: 1327 ca, 1309 đạt, 2 đỏ (`backup-azure`, xem dưới), 16 bỏ qua.

## Chưa kiểm

- Ca cần Postgres thật (`TEST_DATABASE_URL`) bị bỏ qua.
- Chưa chạy e2e web, chưa thử sau proxy thật, chưa triển khai.
- `test/backup-azure.test.mjs` đỏ trên Windows (không chạy được `pg_dump` giả); tệp này không bị đụng.

## Bổ sung 27/12/2026

- Khóa giới hạn theo IP ở mọi nơi dùng cùng phép gom địa chỉ; nhật ký quản trị vẫn giữ IP đầy đủ.
- Trần thân yêu cầu có test chunked cho mọi route multipart; kết nối bị từ chối được xả có giới hạn rồi đóng hẳn (`lib/multipartBody.ts`, có ghi đè `socket.destroySoon` trên riêng socket đó).
- Đóng provider DB trong một ca test (CI Postgres treo).
- Đã gộp `origin/main`. Kiểm: build 22/22; `lint:boundaries` sạch; test gateway 1386 ca, 1368 đạt, 16 bỏ qua (cần Postgres), 2 đỏ ở `backup-azure` do Windows.
- Chưa kiểm: Postgres trên máy (chờ CI), Linux, reverse proxy thật, e2e web.
