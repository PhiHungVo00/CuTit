# Màn Thông báo của người học

- **Phiên thực hiện** · Codex, phần màn Thông báo của issue #574. Dò giữ tệp trước khi sửa và xác nhận worktree ở đúng đầu nhánh của #574. Dùng tệp e2e riêng, ngoài phần kiểm độ phủ đang làm ở #577.
- **Host Shell** · Đăng ký màn nạp lười `/thong-bao` và thêm chuông vào thanh ở năm tab chính. Màn gom lời mời kết bạn đang chờ, lời nhắc hồ sơ đang mở, góp ý có lời nhắn trả lời và bản tin của chủ app. Bấm từng mục để vào màn tương ứng. Với góp ý, liên kết mở đúng lời nhắn và ghi nhận đã đọc tại Gateway. Trạng thái đọc của lời mời, lời nhắc và bản tin lưu theo tài khoản trên trình duyệt. Mỗi nguồn tự chịu lỗi, gồm cả HTTP 404 ở Gateway cũ.
- **Gateway và contract** · `GET /v1/announcements` dùng phiên người học, kể cả khách có phiên. Trả tối đa 50 bản tin mới nhất từ `push_broadcasts`, đã gửi thành công cho đối tượng mọi ngôn ngữ. Phản hồi chỉ gồm nội dung Việt/Anh, mã bản tin, thời gian gửi và đích nội bộ hợp lệ.
- **Quản trị và Hướng dẫn** · Dùng lại mục Thông báo hàng loạt, thao tác nhắc hồ sơ của mục Người dùng, hàng chờ Góp ý và số liệu tổng hợp lời mời kết bạn. Thêm mô tả điều kiện hiện bản tin vào form gửi. Mục mới trong `app-pages.json` dùng contract `app_page` và biểu mẫu `page-guide` hiện có, cho phép sửa riêng từng ngôn ngữ.
- **Tham khảo** · [MDN về Promise.allSettled](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Promise/allSettled) cho việc xử lý nguồn độc lập. Dùng cơ chế `screen()` và thành phần Cu của repo.

## Đã kiểm

- `tsc` qua cho Host Shell, Gateway, Admin, MFE Learner, Contracts và Content.
- Vitest qua 975 ca, gồm 523 ca Host Shell, 264 ca MFE Learner và 188 ca Admin.
- Kiểm thử Node qua 190 ca của Contracts và Content, cùng 14 ca Gateway liên quan đến bản tin và quản trị người dùng trên PGlite.
- Playwright qua 9 ca của `thong-bao.spec.ts` và `safe-area.spec.ts` trong cấu hình `android-nho-320`. Kiểm chuông và hàng chạm ít nhất 44 px, rộng 320 px không tràn, ba cột ở 1280 px, luồng mở bản tin và chuyển ngoại tuyến.
- `size-limit` qua tất cả trần. JS tải đầu 73,31/73,4 kB gzip, CSS tải đầu 12,16/12,2 kB gzip. Mã riêng của màn, bộ đếm và truy vấn hộp thư ở các chunk tải lười.
- Kiểm tra ranh giới các thư mục mã nguồn đã sửa qua. Lệnh toàn repo báo lỗi đã có ở HEAD: `apps/admin/e2e/khoi-route.spec.ts` import `apps/gateway/test/admin-helpers.mjs`.

## Chưa kiểm

- Thiết bị Android/iOS thật, PostgreSQL thật và FCM thật. E2E mô phỏng dữ liệu bốn nguồn, còn API mới được kiểm riêng qua Gateway thật với PGlite.
- Trạng thái triển khai và nghiệm thu giao diện.
