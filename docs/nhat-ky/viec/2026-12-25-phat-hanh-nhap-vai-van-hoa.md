# Đợt 3a · Phát hành kịch bản nhập vai và thẻ văn hóa

Phiên Codex trên nhánh `claude/project-thread-3bpdli`, issue #390 và PR nháp #392.

## Luồng nội dung

- Kho `content_entries` lưu thêm `roleplay_scenario` và `culture_card` qua migration `0029_roleplay_culture_content`. Dùng chung bản nháp, gửi duyệt, duyệt/từ chối, phát hành, quay lại bản cũ và nhật ký quản trị. Editor soạn và gửi duyệt. Reviewer có quyền duyệt và phát hành, duyệt bài mình sửa bị chặn như trước.
- `pnpm --filter @vietlearning/gateway content:seed:learner` nạp 7 kịch bản và 20 thẻ từ `packages/content` vào kho nháp với mã gốc, dùng cấu hình DB của Gateway. Chạy lại bỏ qua mục đã tồn tại. Lệnh nạp khóa học vẫn chạy được nếu DB mới chỉ có hai loại này.
- `POST /v1/chat/turn` lấy kịch bản cho prompt và chỉ số nhiệm vụ. `POST /v1/culture/ask` lấy thẻ cho truy hồi và trả lời mẫu. Gateway đọc đúng trường cần dùng từ ảnh chụp phát hành mới nhất. Mỗi loại giữ bản gốc theo mã nếu thiếu bản phát hành hoặc khâu đọc/kiểm tra lỗi. Khi ngừng dùng một mục gốc đã chỉnh sửa, lần phát hành tiếp theo bỏ phần chỉnh sửa và hiện lại bản gốc. Mục tạo mới đã ngừng dùng sẽ biến mất khỏi bản phát hành kế tiếp.
- Host Shell đọc `roleplayScenarios` và `cultureCards` từ gói dùng chung qua manifest, tải và lưu theo cơ chế sẵn có. Màn Nhập vai, tên kịch bản trong lịch sử chat, màn Văn hóa và tìm thẻ offline dùng nguồn đã tải. Bài lộ trình vẫn dùng mã kịch bản qua liên kết hiện có. `unit` của kịch bản là liên kết đến unit có trong kho, lưu trường này không tự sửa nội dung bài học.
- Phiên nhập vai đã mở giữ danh sách nhiệm vụ lúc vào màn. Gateway theo bản phát hành mới nhất, vì vậy nếu phát hành giữa phiên, danh sách đang hiển thị và bộ chấm có thể khác cho tới khi mở lại phiên. Bộ giả lập chỉ gợi ý nhiệm vụ đầu tiên cho kịch bản mới hoặc đã sửa nhiệm vụ. Nguồn AI thực hiện chấm các kịch bản này.

## Hợp đồng cho màn quản trị

| `kind` | Trường trong `doc` |
| --- | --- |
| `roleplay_scenario` | `title`, `titleEn`, `location`, `locationEn`, `targetDialect` (`all`, `north`, `central`, `south`), `tasks`, `tasksEn` (hai mảng có cùng 1–10 mục theo cặp và đúng thứ tự), `unit` tùy chọn |
| `culture_card` | `title`, `titleEn`, `category`, `categoryEn`, `content`, `contentEn` |

`RoleplayScenarioSchema` và `CultureCardSchema` ở `@vietlearning/contracts/course`. Gateway tự cấp `id` cho mục mới (`sc-<số>`, `cc-<số>`) và đặt `reviewed` theo luồng duyệt. Không cần gửi hai trường đó khi lưu. Client dùng `createAdminClient(...).learnerContent` ở `@vietlearning/api-client/admin`.

| Client | Route dưới `/admin/v1/content` |
| --- | --- |
| `learnerContent.list({ kind, ...filters })` | `GET /items?kind=...` |
| `learnerContent.detail(id)` | `GET /items/:id` |
| `learnerContent.create({ kind, doc })` | `POST /items` |
| `learnerContent.update(id, { baseRev, doc })` | `PUT /items/:id` |
| `learnerContent.transition(id, action, body?)` | `POST /items/:id/submit`, `/approve`, `/reject` (từ chối gửi `{ reason }`) |
| `learnerContent.deprecate(id)` | `POST /items/:id/deprecate` |
| `contentReleasePreview()`, `contentPublish()`, `contentReleaseHistory()`, `contentRollback(version)` | `GET /release/preview`, `POST /release`, `GET /releases`, `POST /releases/:version/rollback` |

Phản hồi chi tiết có `current`, `approved`, `revisions`, trong đó mỗi bản có `id`, `kind`, `rev`, `status`, `doc` và thông tin duyệt. Màn `apps/admin` và luồng nhập/xuất khóa học nằm ngoài đợt 3a. Route danh sách cũ chỉ trả loại khóa học khi bỏ trống `kind`.

## Kiểm tra

- `tsc -b` xanh cho Contracts, Content, API Client và Gateway. `tsc --noEmit` xanh cho Host Shell, MFE Nhập vai, MFE Văn hóa và Admin hiện tại.
- Gateway 80/80 ca trong `learner-content-publish`, `admin-content`, `content-publish`, `content-seed`, `content-import`, `llm` và `interactive-blocks`. Kiểm tra quyền, duyệt và nhật ký, chưa phát hành vẫn dùng bản gốc, sau phát hành nhận bản sửa và mục mới, nháp vắng trong route và gói công khai, dữ liệu hỏng hoặc lỗi đọc rơi về bản gốc.
- Contracts, Content và API Client 43/43 ca liên quan. Host Shell và hai MFE 29/29 ca liên quan, có kiểm tra cả hai màn nhận gói ngay khi áp dụng.
- Chạy CLI nạp dữ liệu trên PGlite trong bộ nhớ, kết quả 27 mục nháp. Kiểm thử Gateway xác nhận lần nạp tiếp theo thêm 0 mục. Đối chiếu snapshot Drizzle cho thấy 0029 chỉ đổi CHECK loại nội dung. `git diff --check` sạch.
- Đã kiểm tại chỗ bằng PGlite và nhà cung cấp AI giả trong test. Chưa triển khai, chưa chạy E2E trên thiết bị hay kiểm với PostgreSQL triển khai.

