# Quản trị xóa nội dung và vẽ nét mẫu

Ngày 02/01/2027 · phiên Codex · nhánh `quan-tri-xoa-va-net-mau` · issue #663.

## Đã làm

- Hợp đồng xóa nhận mã và băm của bản quản trị viên đã mở. Gateway kiểm quyền reviewer hoặc owner, khóa cùng thứ tự với phát hành và quay lại bản cũ, rồi mới kiểm lịch sử và ghi thay đổi cùng nhật ký. Bài chưa từng phát hành được bỏ khỏi mọi phiên bản của chương. Mục chưa từng phát hành bị chặn nếu bản đã duyệt, nháp, chờ duyệt hoặc bản bị từ chối có thể sửa tiếp còn dùng mục đó. Nội dung đóng gói được bảo vệ như nội dung đã phát hành.
- Chặn việc bỏ bài đã lưu bằng thao tác cập nhật chương hay nhập tệp. Giữ cách ngừng dùng bằng `inactive` hoặc `deprecated`. Form kho học liệu mở thao tác có xác nhận cho cả mục chưa duyệt và hiển thị lỗi tham chiếu nếu Gateway chặn.
- Lưu nét mẫu trong trường `traceGuide` của mục Chữ cái, dùng cùng lưới và đường chân chữ với bài tô. Form quản trị có vùng vẽ theo thứ tự đặt bút, bỏ nét cuối và nhập đường nét bằng bàn phím. Bài tô có thể tham chiếu mã chữ cái và các gói phát hành theo dõi build tối thiểu riêng cho nét mới. Bộ nét đóng gói và các tệp dữ liệu bài học giữ nguyên.
- Xem trước có nút chọn miền và đọc bản ghi đã duyệt đúng miền qua Gateway quản trị. Quy trình tải tệp lên và duyệt vẫn dùng công cụ có sẵn, không cần gọi dịch vụ tạo giọng.
- Phần mã ở `packages/contracts/src/course`, `packages/content/src/course`, `apps/gateway/src/routes/admin/content.ts`, `apps/gateway/src/services/content`, `apps/admin/src/content`, `packages/exercises/src` và kiểu dữ liệu dùng bởi React Native trong `apps/mobile/src/lesson/contentData.ts`.

## Kiểm tra và phạm vi còn lại

- Gateway PGlite đã kiểm quyền, bản cũ, mục đang được dùng, lịch sử phát hành, xóa đồng thời với phát hành và gói chứa nét mẫu kèm build tối thiểu. Hai nhóm kiểm tô và trình phát tiếng web có 33 ca đạt.
- File kiểm trình duyệt ở `apps/admin/e2e/admin.spec.ts`. Ảnh lưu ngoài repo tại `C:\Users\ADMIN\AppData\Local\Temp\claude\s\185620117096\scratchpad\anh-quan-tri\`.
- Công cụ dò phát hiện `feat/soan-bai-t14` đang thay đổi form bài tập và client quản trị. PR nháp #561, #565 chạm phần dựng bài React Native. Cần hỏi chủ dự án trước khi sửa các tệp trùng (AGENTS.md); chưa có câu hỏi nào được đăng lên issue hay PR. Nút xóa bài và bộ chọn nét mới trong form bài tập, cùng phần vẽ nét mới trên React Native, phụ thuộc các tệp này. Đồng bộ kiểu dữ liệu chưa bật tính năng cho bản app đang cài.
- Mọi kiểm thử dùng dữ liệu thử. Chưa chạy trên PostgreSQL thật, trên máy thật hay kho bài thật. Không có migration.

Tham chiếu kỹ thuật [khóa giao dịch PostgreSQL](https://www.postgresql.org/docs/current/explicit-locking.html), [đường nét SVG](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Attribute/d), [máy chủ thử của Playwright](https://playwright.dev/docs/test-webserver).

## Rà của phiên điều phối (Claude), 02/01/2027

Codex hết credit trước khi báo cáo và commit. Phiên điều phối chạy lại kiểm, không sửa mã.

- Đạt: build, lint:boundaries, size-limit; test khi chạy riêng của exercises, mfe-conversation, mfe-social, mfe-learner, admin, contracts, content, mfe-path; ca xóa nội dung ở gateway.
- Gateway cả bộ: 1553 đạt, 3 trượt. Ca "runner E2E giữ cờ test" đạt khi chạy tệp chứa nó riêng. Hai ca sao lưu (Azure) không thuộc phần đổi, chưa tìm nguyên nhân trên máy này.
- Test trình duyệt `admin.spec.ts` (ca vẽ nét và soạn mọi dạng bài) đạt theo nhật ký lượt Codex.
- Ca e2e `intro.spec.ts` (học hết bài "a và o", pixel-7) đạt theo nhật ký lượt Codex.

Còn thiếu:
- Xem trước mọi bài tô trên quản trị hiện mảng đen: CSS bài tô cần lớp cha `.cu`, khung xem trước quản trị không có (main cũng vậy). Chưa sửa.
- Chưa có nút xóa bài học trên màn quản trị (máy chủ đã có đường xóa).
- Form bài tô chưa chọn được nét mới; test phải gắn qua API.
- App React Native chưa vẽ nét mới.
- Chưa thử riêng trên chương Dấu thanh và các chương Vần.
