# Quản trị người học, nhóm chat và hạn mức Gateway (#675)

Phiên Codex trên nhánh `quan-tri-tao-sua-xoa-du`, ngày 02/01/2027.

## Đã làm

- Đọc `AGENTS.md`, quy tắc giao diện và bàn giao đợt 1. Tiếp tục trên worktree được giao sau khi chủ dự án xác nhận các bản dở thuộc phiên cũ. Không tạo commit, push, gộp hay triển khai.
- Chốt contract trong `packages/contracts/src/api/admin.ts` trước khi triển khai Gateway, API client và Admin. Bổ sung nhãn vi/en và tên thao tác trong màn Nhật ký.
- Owner tạo tài khoản người học bằng tên đăng nhập và mật khẩu ban đầu. Trang quản trị nhận mã dự phòng một lần, không nhận token người học. Tài khoản dùng chung logic tạo thông tin đăng nhập với luồng đăng ký. Xóa yêu cầu xác nhận và mã TOTP mới, dùng cùng hàm xóa cứng với `DELETE /v1/me` để dọn dữ liệu/tệp, thu hồi phiên, rời cuộc gọi, đóng WebSocket và báo nhóm. Nhật ký tạo/xóa ghi cùng transaction, chỉ giữ mã đối tượng và thông tin thao tác.
- Rà chéo theo `kien-truc` trong worktree. Kiểm lại quyền và phiên owner trong giao dịch ghi để tạo/xóa rollback nếu phiên không còn hợp lệ. Kiểm lại thời hạn giữ tên sau khi lấy được tên ở unique index để tránh tạo trùng lúc tài khoản cũ vừa xóa.
- Trang Nhóm chat dành cho owner, có phân trang, chỉ hiện tên và số thành viên đang tham gia. Đổi tên/xóa áp dụng qua API quản trị, ghi nhật ký và phát sự kiện tới thành viên. Xóa tin từ đúng báo cáo tin nhắn, giữ bản chụp bằng chứng theo vòng đời báo cáo và gỡ nội dung gốc trên web/RN. Nhóm và tin có hộp xác nhận xóa.
- Sinh migration `0038_admin_moderated_chat_message` bằng `db:generate` để tin bị gỡ giữ thứ tự và không thể hoàn tác. Migration đi kèm snapshot và mục mới trong journal của Drizzle. Cập nhật bảng migration trong `deploy/azure/README.md` theo kiểm thử đóng gói.
- Đợt 2F có 23 hạn mức trong Cài đặt vi/en, lưu trong JSONB `admin_runtime_settings`. Mặc định giữ nguyên. Giới hạn mới áp dụng ở Gateway khi gửi, tải, tìm, tạo hoặc cấp mã. Mã mời đã cấp và các cặp có nhiệm vụ đang bật giữ trạng thái hiện có. Riêng trần Vision theo người có biến `MAX_VISION_PER_DAY` mặc định 200.
- Các thay đổi chạy thử với dữ liệu giả trong worktree. Không sử dụng dữ liệu thật, tệp khóa, thông tin đăng nhập thật, kho bài hoặc bài “a và o”.

## Kiểm thử trước khi sửa

- `corepack pnpm build` báo 22/22 tác vụ thành công, trong đó 3 tác vụ lấy từ cache. `corepack pnpm lint:boundaries` đạt.
- Test Contracts đạt 110/110, API client đạt 206/206 và Admin đạt 244/244.
- Test riêng `backup-azure.test.mjs` tái hiện hai ca lỗi Windows. Cả hai dừng vì không gọi được `pg_dump` giả lập (`ENOENT`).
- `corepack pnpm --filter @vietlearning/gateway test` hoàn tất với 1.581 đạt, 2 lỗi sao lưu Azure nêu trên và 27 bỏ qua. Lệnh chạy với `BECUTIT_ENV_FILE` trỏ vào đường dẫn không tồn tại trong worktree, bỏ `DATABASE_URL` và `TEST_DATABASE_URL` khỏi tiến trình kiểm thử.

## Kiểm thử sau khi sửa

- `corepack pnpm build` đạt 22/22 tác vụ, 21 tác vụ lấy từ cache trong lượt cuối. `corepack pnpm lint:boundaries` đạt.
- Contracts đạt 111/111, API client 207/207, Admin 249/249. Test bổ sung của trang chat web đạt 30/30. Kiểm thử tài liệu đóng gói Azure đạt 12/12.
- Gateway kiểm bằng PGlite và tiến trình con trên loopback. Lệnh đặt `BECUTIT_ENV_FILE` tới đường dẫn không tồn tại, bỏ `DATABASE_URL` và `TEST_DATABASE_URL`.
- Lượt Gateway đầy đủ có 1.582 đạt, 27 bỏ qua và 5 lỗi. Hai ca sao lưu Azure vẫn trượt Windows do `pg_dump` giả lập trả `ENOENT`. Ca tạo/xóa người học đối chiếu bản build cũ trước khi lọc tên trong API nhật ký. Ca đóng gói thiếu dòng migration mới trong README; đã cập nhật tài liệu. Ca Chăm chỉ E2E vượt thời gian chờ khởi động, sau đó một lượt riêng trả manifest 404 và lượt riêng tiếp theo đạt.
- Trên bản cuối, chạy lại 23 ca Gateway tập trung về người học, nhân viên, audit, nhóm, báo cáo và 2F đều đạt. Gồm ca thu hồi phiên owner sau xác nhận TOTP và kiểm tra rollback. Ca đóng gói migration và ca Chăm chỉ E2E đều đạt khi chạy riêng. Chưa chạy lại toàn bộ Gateway lần hai.

## Còn thiếu

- Chưa chạy PostgreSQL hay áp dụng migration lên cơ sở dữ liệu thật. Chưa thử thiết bị, typecheck/bundle đầy đủ cho React Native hoặc nghiệm thu giao diện bằng ảnh. Hai tệp React Native đã qua kiểm tra cú pháp TypeScript.
- Lùi Gateway về bản trước PR này thì trang nhật ký quản trị lỗi nếu đã có mã thao tác mới.
