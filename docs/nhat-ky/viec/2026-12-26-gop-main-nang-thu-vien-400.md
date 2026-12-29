# Gộp main vào nhánh nâng thư viện #400

- Phiên Codex trong worktree `nang-thu-vien-400`, nhánh `claude/project-thread-qnqm4a`.
- Gộp nội dung quản trị từ `origin/main` ở `de2949aa`. Giải năm tệp xung đột gồm `content-seed.ts`, `workflow.ts`, `api/appVersion.ts`, `api/content.ts` và `course/bundle.ts`.
- Giữ lệnh nạp nội dung người học, kiểm tra và phát hành nội dung mới. Dùng lại định dạng wire, chuẩn lỗi trả client và bộ lọc lỗi DB của nhánh nâng thư viện.
- Chỉnh `api/admin.ts` để bộ lọc phân trang nhận chuỗi hoặc số qua kiểu Zod 4 và mã việc nền dùng UUID tương thích Zod 3. Rà route mới dùng `parseOr400` và các lệnh ghi log qua bộ lọc của Gateway. Xử lý lỗi trùng khóa dùng `uniqueViolation` đọc qua `cause`.
- Cài đặt với frozen lockfile thành công. `db:generate --name kiem` báo `No schema changes`. Các migration đến 0030 khớp với `MERGE_HEAD`. Kiểm tra ranh giới module và kiểm tra đối chiếu Zod 3, Zod 4, lỗi DB bọc trong `cause` đã qua.
- Dọn đầu ra content và contracts bằng `tsc -b --clean`. `corepack pnpm build` qua 22/22 tác vụ.
- Gateway chạy 1.309 ca, 1.289 đạt, 16 bỏ qua theo điều kiện sẵn có. Ba ca lỗi là hai ca `backup-azure` thiếu `pg_dump` và ca Google trong `data-isolation`. Node tính thêm ca cha của `data-isolation` vào tổng 4 lượt lỗi.
- Contracts 106/106, content 75/75, api-client 178/178. Admin 115/115 và mfe-social 244/244 khi chạy lại với hai worker. Host-shell 483/483 khi chạy lại với một worker, script host-shell 61/61. Giữ nguyên test và timeout.
- Playwright với `--trace off`: CSP 4/4 trên `pixel-7` và `android-nho-320`, admin 22/22 với Gateway PGlite. Chưa chạy PostgreSQL thật hoặc dịch vụ bên ngoài.
- Năm tệp đã giải xung đột nằm trong index. Phần chỉnh thêm trong `api/admin.ts` và nhật ký còn ngoài index. HEAD và MERGE_HEAD giữ nguyên.

## Kích thước host-shell

Đơn vị byte gzip. Hai bản dùng DSN giả như CI. Đo 59 mục mỗi cấu hình. Admin chưa có cấu hình size-limit.

| Mục | Tắt cả hai cờ | Bật cả hai cờ | Trần |
| --- | ---: | ---: | ---: |
| JS tải ban đầu | 73.163 | 73.323 | 73.400 |
| Mở Tin nhắn lần đầu | 66.110 | **67.338** | 67.300 |
| Trình chạy bài và dạng bài dùng chung | **8.192** | **8.331** | 8.150 |
| Hội thoại dùng chung | **12.476** | **12.475** | 12.460 |
| Nói lại câu A3 | **3.918** | **3.914** | 3.900 |
| Chấm đỏ góp ý | 788 | **1.206** | 1.100 |

Giữ mọi trần và cấu hình size-limit của nhánh. Sau e2e admin, dựng lại host-shell với cổng Gateway mặc định và hai cờ tắt.
