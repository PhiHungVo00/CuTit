# Rà soát bảo mật và tính đúng đắn của quản trị soạn bài

1. Người duyệt có thể vô tình duyệt nội dung đã bị sửa sau khi họ mở màn hình.
2. WAV chờ duyệt và tranh chưa phát hành tải được qua đường dẫn công khai nếu biết mã tệp.
3. Khóa cơ sở dữ liệu giữ số bản phát hành duy nhất, nhưng gói âm thanh và tranh có thể đổi lệch thời điểm với bản phát hành.
4. Luồng nhập chặn đường dẫn ZIP lạ và kiểm cấu trúc đề xuất AI, song đề xuất vẫn có thể sai nội dung hoặc trỏ nhầm khi mã tạm bị trùng.
5. Migration 0023 xóa cấu hình trạm TTS và giữ bản ghi âm thanh. Một số đường xử lý lỗi vẫn ghi nguyên đối tượng lỗi.

| Mức độ | Số mục | Mã |
|---|---:|---|
| Cao | 1 | 01 |
| Trung bình | 8 | 02–09 |
| Thấp | 4 | 10–13 |
| Ghi chú | 5 | 14–18 |
| **Tổng** | **18** | |

Phạm vi gồm Tasks 8–15. Đây là rà soát tĩnh mã trên worktree và thư viện đã có sẵn. Kịch bản là hệ quả suy ra từ mã. Chưa chạy ứng dụng, migration hay kiểm thử, chưa kiểm dữ liệu thật, cấu hình bucket, số tiến trình hoặc log triển khai. Đường dẫn tính từ gốc repo.

## Cao

### 01. Có thể duyệt nội dung khác với nội dung đã đọc

- **Mã.** `apps/gateway/src/routes/admin/content.ts:243–266`, `apps/gateway/src/services/content/workflow.ts:79–82,109–138,141–174`.
- **Kịch bản.** Reviewer mở bản A đang chờ duyệt. Một editor lưu nội dung B vào chính bản đó. Hàm sửa cập nhật bản `in_review` tại chỗ, giữ nguyên `rev` và trạng thái. Nút Duyệt gửi mã mục. Máy chủ duyệt B nếu reviewer khác người sửa cuối. Hai editor cùng lưu bản nháp với một `baseRev` cũng có thể lần lượt ghi đè nhau. Khóa hàng khiến yêu cầu chờ đến lượt, nhưng lần ghi đầu vẫn giữ số bản mà lần ghi sau kiểm tra.
- **Gợi ý.** Đổi mã kiểm tra phiên bản sau mỗi lần lưu. Yêu cầu mã của nội dung đã xem khi gửi duyệt, duyệt hoặc từ chối. Sửa bản chờ duyệt thì đưa về nháp và yêu cầu gửi lại. Kiểm phiên bản và trạng thái trong cùng giao dịch có khóa.

## Trung bình

### 02. Tệp trước phát hành có đường đọc công khai

- **Mã.** `apps/gateway/src/services/content/audio.ts:79–91,107–128`, `apps/gateway/src/services/content/images.ts:56–65`, `apps/gateway/src/routes/audio.ts:15–24`, `apps/gateway/src/routes/media.ts:45–58`, `apps/admin/src/content/audio/AudioPanel.tsx:175`, `apps/admin/src/content/ItemEditor.tsx:92`.
- **Kịch bản.** Người soạn gửi đường dẫn bản thu chờ duyệt cho đồng nghiệp. Ai có đường dẫn đều có thể mở tệp mà không cần phiên quản trị, kể cả nếu bản thu bị từ chối sau đó. Tranh tải lên được tự duyệt nhưng mở được từ lúc lưu, trước khi phát hành. Route tra kho theo tên và cho phép cache công khai một năm. Kết luận cần biết mã tệp. Chưa thấy khả năng liệt kê tệp hoặc bằng chứng đã có bản nháp thực tế bị lộ.
- **Gợi ý.** Dùng đường xem trước cần xác thực, không cache. Giới hạn route công khai ở tệp thuộc bản phát hành hợp lệ và tài nguyên mang sẵn được xác định. Áp dụng cả với đường đọc dự phòng.

### 03. Editor có thể đổi tranh đã duyệt sang tệp không tồn tại

- **Mã.** `apps/gateway/src/routes/admin/content.ts:71–72,225–247`, `apps/gateway/src/services/content/workflow.ts:63–71,85–99,109–138`, `apps/gateway/src/services/content/import/accept.ts:104–125`, `packages/contracts/src/course/schema.ts:102–116`, `apps/gateway/src/services/content/publish.ts:348–353`.
- **Kịch bản.** Editor đổi mục tranh qua API dùng chung. Bản sửa thay bản đã duyệt ngay. Tên tệp chỉ cần đúng mẫu. Khi phát hành, mã kiểm trường `file` có giá trị, chưa kiểm tệp có thật. Reviewer có thể phát hành bài với tranh 404 hoặc tranh đã thay kể từ lần xem trước. Nhập ZIP có tranh cũng tự duyệt tranh. Đặc tả cho editor chọn tranh, chưa rõ việc thay tranh đã duyệt có chủ ý là ngoại lệ hay không (`docs/superpowers/specs/2026-12-03-quan-tri-soan-bai-design.md:107–116`).
- **Gợi ý.** Tạo nháp khi thay tệp của tranh đã duyệt. Xác thực tệp được cấp từ luồng tải lên hoặc Fluent. Kiểm tệp có thật trong gói cuối, kể cả tài nguyên dùng lại từ bản trước.

### 04. Gói công khai có thể lệch với bản phát hành

- **Mã.** `apps/gateway/src/services/content/publish.ts:247–298`, `apps/gateway/src/services/content/audioPacks.ts:50–78`, `apps/gateway/src/routes/audio.ts:27–43`, `apps/gateway/src/routes/media.ts:61–75`, `apps/gateway/src/routes/contentRelease.ts:13–33`.
- **Kịch bản.** Gateway ghi đè từng gói tranh và âm thanh có tên cố định trước khi giao dịch DB chốt. Người học có thể nhận gói mới trong lúc danh mục còn cũ. Nếu tiến trình dừng giữa chừng hoặc giao dịch lỗi khi chốt sau khi ghi kho thành công, kho có thể giữ gói mới. Khôi phục hiện tại chỉ xử lý lỗi ngay trong vòng ghi kho. Gói bài theo mã băm cũng được ghi trước. Route công khai phục vụ gói này nếu biết mã và tệp có thật. Khi xóa một gói âm thanh, route có thể trả gói mang sẵn nếu còn bản dự phòng.
- **Gợi ý.** Lưu gói bất biến theo nội dung hoặc phiên bản. Chỉ phục vụ tham chiếu thuộc bản phát hành đã chốt. Đối chiếu và dọn gói ghi dở, quy định rõ khi nào dùng bản dự phòng.

### 05. Khóa cấp số phát hành được lấy sau khi chuẩn bị nội dung

- **Mã.** `apps/gateway/src/services/content/publish.ts:241–272,329–346,418–422,436–462`, `apps/gateway/src/app.ts:522–530`.
- **Kịch bản.** A chuẩn bị nội dung cũ và chậm khi ghi kho. B chuẩn bị nội dung mới và lấy khóa trước. A có thể chốt sau với số bản cao hơn nhưng nội dung cũ hơn. Khi chuẩn bị, mã còn đọc bản trước, danh sách mục và thứ tự unit qua nhiều truy vấn. Nếu có nhiều Gateway, đoạn cập nhật bộ nhớ chỉ áp ở tiến trình phát hành hoặc ở tiến trình tải lại lúc khởi động theo điểm gọi đã đọc. Chưa xác minh số tiến trình triển khai.
- **Gợi ý.** Chụp đầu vào nhất quán và kiểm bản gốc còn mới nhất khi giữ khóa. Chuẩn bị lại nếu đã đổi. Với nhiều Gateway, đồng bộ phiên bản đang phục vụ.

### 06. Nhập tệp thiếu trần tổng cho kho và hàng chờ

- **Mã.** `apps/gateway/src/routes/admin/contentImport.ts:57–110,125–129`, `apps/gateway/src/services/content/limits.ts:4–12`, `apps/gateway/src/jobs/contentJobs.ts:32–45,60–72,121–127`, `apps/gateway/src/services/content/images.ts:59–65`, `apps/gateway/src/services/content/audio.ts:79–89`, `apps/gateway/src/services/content/import/accept.ts:104–138`.
- **Kịch bản.** Mỗi ZIP có thể tới 100 MiB và được đưa vào kho trước khi tạo việc. Tần suất và kích thước từng yêu cầu có giới hạn, nhưng không kiểm trần tổng hay số việc đang chờ tại đường nhập. Hàng chờ có thể chiếm chỗ nhanh hơn tốc độ xử lý. Trần ảnh và WAV cũng được kiểm dưới các khóa khác nhau. Tệp đã ghi có thể còn lại nếu giao dịch nhận ZIP thất bại sau đó.
- **Gợi ý.** Giữ trước dung lượng và giới hạn việc chờ theo tài khoản lẫn toàn hệ thống. Dùng chung cách tính trần cho các bên ghi và có bước dọn tệp mồ côi.

### 07. Chỉ dẫn lẫn trong tài liệu có thể làm sai đề xuất AI

- **Mã.** `packages/prompts/src/PromptBuilder.ts:252–268`, `apps/gateway/src/services/content/import/ai.ts:105–156,181–205`, `packages/contracts/src/api/content-import.ts:90–103`, `apps/gateway/src/services/content/import/accept.ts:123–125`.
- **Kịch bản.** Mô hình được dặn coi tài liệu là dữ liệu, nhưng vẫn có thể làm theo câu chỉ dẫn lẫn trong tài liệu và trả từ, nghĩa hay bài tập sai dù đúng khuôn Zod. Để lọc bài, mã chấp nhận mã unit AI đề xuất nếu tài liệu có từ `unit` ở bất kỳ đâu, sau đó kiểm unit tồn tại trong kho. Một bài có thể được đề xuất cho nhầm unit. Mã hiện dùng prompt `content-import-v3`, khác `v1` nêu trong yêu cầu. Kết quả còn qua xem trước, chọn nhận và duyệt. Chưa có bằng chứng mô hình đã làm theo chỉ dẫn độc hại hay có công cụ ghi kho trực tiếp.
- **Gợi ý.** Bắt buộc mã unit cụ thể xuất hiện trong tài liệu cho bài được đề xuất. Hiện đoạn nguồn cạnh kết quả và kiểm nguồn gốc, tham chiếu trước khi cho chọn nhận.

### 08. Mã tạm AI trùng có thể nối bài tập sang mục khác

- **Mã.** `packages/contracts/src/api/content-import.ts:90–103`, `apps/gateway/src/services/content/import/ai.ts:144–147,166–179,193–205,210–225`, `apps/gateway/src/services/content/import/pipeline.ts:97–104,125–137,181–194`, `apps/gateway/src/services/content/import/accept.ts:52–62`.
- **Kịch bản.** Hai từ có cùng `ref` trong một phần trả lời. Hệ thống tạo hai dòng mới nhưng ánh xạ tham chiếu giữ từ đầu tiên. Bài tập định dùng từ thứ hai có thể nối sang từ thứ nhất và vẫn qua kiểm tra vì cùng loại. Tiền tố tách các phần trả lời. Mã DB chính thức được cấp riêng và pipeline kiểm mã mục nhập trùng.
- **Gợi ý.** Kiểm `ref` duy nhất trên cả từ và câu trong một phần, báo lỗi khi bài tập có tham chiếu mơ hồ.

### 09. Gateway chuyển nguyên đối tượng lỗi vào log chuẩn

- **Mã.** `apps/gateway/src/app.ts:225–240,435–445,524–529`, `apps/gateway/src/lib/logRedact.ts:2–4`, `apps/gateway/src/services/monitoring/errorReporter.ts:71,168–179`, `apps/gateway/src/providers/tts.ts:72–99`, `apps/gateway/src/services/blob/BlobStore.ts:39–42`.
- **Kịch bản.** TTS đưa kiểu MIME do phía cung cấp trả vào thông báo lỗi 502, rồi Gateway ghi lỗi. Lỗi khóa tệp mang một đoạn khóa trong thông báo. Lỗi DB hoặc R2 có thể mang chi tiết khác tùy lỗi và cách tuần tự hóa. Bộ che URL xử lý một số trường và Sentry có bộ lọc sự kiện riêng. Hook vẫn chuyển nguyên đối số sang log chuẩn. Chưa thấy API key, JWT, mật khẩu DB hay bí mật R2 thực sự xuất hiện trong các đường soạn bài đã rà.
- **Gợi ý.** Chỉ ghi trường định sẵn như mã lỗi, trạng thái, mẫu route và mã yêu cầu. Kiểm lỗi lồng, URL, trường do bên cung cấp trả và dữ liệu trong stdout lẫn hệ thống báo lỗi.

## Thấp

### 10. Kiểm hết hạn ZIP chạy trước kiểm người sở hữu

- **Mã.** `apps/gateway/src/routes/admin/contentImport.ts:133–155`, `apps/gateway/src/jobs/contentJobs.ts:18–28`, `apps/gateway/src/services/content/import/accept.ts:34–38`.
- **Kịch bản.** Editor biết mã việc ZIP đã hết hạn của người khác có thể khiến việc đó bị đánh dấu hết hạn và xóa tệp trước khi nhận 404. Chỉ áp dụng cho ZIP đã quá hạn. Chưa thấy đường đọc hoặc chấp nhận việc của người khác.
- **Gợi ý.** Kiểm người tạo trước khi dọn từ endpoint hoặc thêm người tạo vào điều kiện dọn. Giữ việc dọn định kỳ riêng.

### 11. Tệp trong giới hạn vẫn có thể dùng nhiều bộ nhớ

- **Mã.** `apps/gateway/src/services/content/import/archive.ts:17–61`, `apps/gateway/src/services/content/import/zip.ts:27–50`, `apps/gateway/src/services/content/import/xlsx.ts:9–39`, `apps/gateway/src/services/content/import/table.ts:80–105`, `apps/gateway/src/services/content/import/accept.ts:64–99`, `apps/gateway/src/services/content/import/pdf.ts:4–12`.
- **Kịch bản.** ZIP lớn giữ các tệp giải nén trong bộ nhớ. Khi chọn nhận, máy chủ xử lý ZIP lần nữa trong giao dịch đã khóa các hàng liên quan. XLSX dựng cả workbook trước khi áp trần dòng. PDF trích chữ trước khi áp trần gửi AI. Chưa đo mức bộ nhớ hoặc thời gian giữ khóa.
- **Gợi ý.** Giới hạn sớm số ô, trang và ảnh, xử lý tài liệu trong worker có giới hạn bộ nhớ/thời gian, chuẩn hóa tệp trước lúc giữ khóa ghi.

### 12. Kho trên đĩa phụ thuộc quyền thư mục để chống liên kết tượng trưng

- **Mã.** `apps/gateway/src/services/blob/BlobStore.ts:56–65`, `apps/gateway/src/services/blob/fsBlobStore.ts:25–34,37–55,63–78`, `apps/gateway/src/routes/media.ts:15–21`.
- **Kịch bản.** Nếu tiến trình khác có quyền đặt liên kết tượng trưng hoặc junction trong kho, tên đường dẫn có thể vẫn hợp lệ còn đích thật nằm ngoài kho. Chưa thấy route tải lên có chức năng tạo liên kết. Đường đọc media dự phòng có đối chiếu đường dẫn thật.
- **Gợi ý.** Giới hạn quyền ghi thư mục kho cho tài khoản dịch vụ. Nếu phải dùng chung, kiểm đường dẫn thật và chặn theo liên kết ở bước mở.

### 13. Lý do từ chối được lưu nguyên văn

- **Mã.** `apps/gateway/src/routes/admin/content.ts:262–266,309–313`, `apps/gateway/src/services/content/audio.ts:62–70,132–136`, `apps/gateway/src/routes/admin/contentAudio.ts:24–27`.
- **Kịch bản.** Nếu reviewer dán bí mật vào lý do từ chối, văn bản đi vào nhật ký nghiệp vụ. Với âm thanh, editor/reviewer xem danh sách theo văn bản và phương ngữ cũng nhận được lý do của bản ghi do người khác gửi. Mã đã đọc không tự chèn bí mật vào trường này.
- **Gợi ý.** Dùng lý do định sẵn trong nhật ký nếu phù hợp. Giới hạn quyền xem ghi chú chi tiết và tránh lưu lại ở hai nơi.

## Ghi chú

### 14. Chỉ mục duy nhất và khóa duyệt

- **Mã.** `packages/contracts/src/db/schema.ts:1186–1236,1303–1367`, `apps/gateway/drizzle/0013_content_authoring.sql:18–35,87–91`, `apps/gateway/src/services/content/audio.ts:132–150`, `apps/gateway/src/services/content/workflow.ts:161–183`, `apps/gateway/src/services/content/repo.ts:98–105`.
- **Kịch bản.** Hai lượt duyệt âm thanh cùng văn bản và phương ngữ chỉ giữ một bản duyệt. Mỗi mã mục có tối đa một bản đã duyệt và một bản đang soạn hoặc chờ duyệt. Khóa chính là mã và số bản. DB tăng bộ đếm cấp mã trong một câu lệnh. Duyệt nội dung và cả hai quyết định âm thanh có `self_review` theo người sửa cuối. Từ chối nội dung không có điều kiện này.
- **Gợi ý.** Giữ các ràng buộc, kiểm thử đồng thời và ghi rõ chính sách tự từ chối.

### 15. Migration 0023 xóa cấu hình trạm, kết thúc việc TTS cũ

- **Mã.** `apps/gateway/drizzle/0013_content_authoring.sql:70–91`, `apps/gateway/drizzle/0015_tts_station_last_used.sql:1`, `apps/gateway/drizzle/0023_remove_tts_stations.sql:1–10`, `apps/gateway/drizzle/meta/_journal.json:100,114,170`, `apps/gateway/src/db/client.ts:60–95`, `apps/gateway/node_modules/drizzle-orm/pg-core/dialect.js:44–71`.
- **Kịch bản.** Tên trạm, mã băm token, người tạo và thời điểm tạo, thu hồi, dùng lần cuối mất cùng bảng. Việc TTS đang chờ/chạy chuyển `failed`, lỗi thành `tts_station_removed`, trường giữ việc bị xóa và thời gian cập nhật đổi. Dòng việc và payload/result được giữ. Migration không xóa bản ghi âm thanh, bản phát hành hay tệp WAV. Các migration 0014 và 0016–0022 thuộc các tính năng khác. Migration sau phạm vi rà soát chuyển khóa người thực hiện sang tài khoản quản trị (`apps/gateway/drizzle/0025_tach_tai_khoan_quan_tri.sql:47–57,118–140`).
- **Chạy lại và gợi ý.** Drizzle đọc sổ migration rồi chạy phần chưa ghi trong giao dịch. Khởi động lại sau khi chốt thì bỏ qua phần đã ghi. Chạy lại SQL thô có thể lỗi vì bảng/cột/chỉ mục đã tạo hoặc bảng trạm đã xóa. Nhiều tiến trình có thể đọc cùng mốc cũ trước khi vào giao dịch. Chạy migration qua một tiến trình khi triển khai và lưu bản sao nếu cần lịch sử trạm. Chưa kiểm trên DB thật.

### 16. Phân vai và giới hạn gọi TTS, AI

- **Mã.** `apps/gateway/src/pipeline/adminHook.ts:38–60`, `apps/gateway/src/services/admin/roles.ts:12–20`, `apps/gateway/src/routes/admin/content.ts:71–72,147–221,250–275`, `apps/gateway/src/routes/admin/contentAudio.ts:16–27,60–77`, `apps/gateway/src/routes/admin/index.ts:84–105`, `apps/gateway/src/routes/admin/contentImport.ts:37–47,78–110,133–155,183–189`, `apps/gateway/src/config.ts:221,244–250`.
- **Kịch bản đối chiếu.** Support đơn lẻ không qua chốt nội dung. Editor và reviewer cùng đọc, sửa và xuất kho nội dung, kể cả nháp. Reviewer được duyệt và phát hành. Owner qua mọi chốt vai trò và có quyền quay lại bản cũ. Việc nhập gắn với người tạo. TTS có trần 20 yêu cầu/phút/tài khoản sau xác thực và trần IP của cụm admin mặc định 120/phút. AI mặc định 20 việc/tài khoản trong 24 giờ trượt, kiểm lại trong DB dưới khóa theo tài khoản. Một việc AI có tới sáu phần và có thể thử nhiều nguồn. Giới hạn theo phút dùng bộ nhớ tiến trình theo plugin tại chỗ, chưa kiểm qua nhiều Gateway.
- **Gợi ý.** Xác nhận quyền đọc và sửa nháp chung là quy tắc nghiệp vụ. Nếu nhiều Gateway dùng chung ngân sách, dùng bộ đếm chung và đo lượt gọi hoặc chi phí thực tế.

### 17. Tên tệp, định dạng thực và SVG có các lớp kiểm tra

- **Mã.** `apps/gateway/src/services/blob/BlobStore.ts:56–65`, `apps/gateway/src/services/blob/r2BlobStore.ts:16–41,45–78`, `apps/gateway/src/services/content/audio.ts:19–51`, `apps/gateway/src/services/content/images.ts:26–50`, `apps/gateway/src/services/feedback/fileSniff.ts:18–32`, `apps/gateway/src/routes/media.ts:29–58`, `apps/gateway/src/services/content/import/archive.ts:14–61`, `apps/gateway/src/services/content/import/zip.ts:15–45,61–65`.
- **Kịch bản đối chiếu.** Khóa FS/R2 dùng mẫu tên hợp lệ. Hàm dọn góp ý/chat có chốt tiền tố. ZIP chặn đường dẫn thoát thư mục, liên kết, tên trùng và dữ liệu giải nén vượt trần. ZIP được đọc vào bộ nhớ, tên trong ZIP không dùng để ghi ra đĩa. WAV kiểm cấu trúc RIFF/PCM, dữ liệu và thời lượng 15 giây. Ảnh upload nhận diện PNG/JPEG/WebP rồi giải mã có giới hạn pixel và ghi WebP. SVG lấy từ danh mục Fluent có sẵn, route đặt CSP chặn script. Chưa thấy đường tải SVG tùy ý dẫn tới chạy script. Chưa xác minh quyền bucket hoặc quyền máy chủ.
- **Gợi ý.** Giữ các lớp kiểm và xác nhận danh mục Fluent đáng tin, tài nguyên nằm trong đúng thư mục và bucket riêng tư.

### 18. Công thức bảng tính và log AI

- **Mã.** `apps/gateway/src/services/content/import/xlsx.ts:27–39`, `apps/gateway/src/services/content/import/csv.ts:6–25`, `apps/gateway/src/services/content/import/table.ts:95–119`, `apps/gateway/src/services/content/import/templates.ts:4–16`, `apps/gateway/src/services/content/import/export.ts:8–15,35`, `apps/gateway/src/jobs/contentJobs.ts:60–71`, `apps/gateway/src/providers/llm.ts:105–112,136–147,208–244`, `apps/gateway/src/providers/chain.ts:159–176`, `apps/gateway/src/services/content/import/ai.ts:114–134`.
- **Kịch bản đối chiếu.** Ô XLSX dạng công thức bị đánh dấu lỗi. CSV đọc giá trị như chữ. Mẫu CSV bật thoát công thức, xuất nội dung hiện trả JSON. Chưa thấy đường xuất CSV của dữ liệu nhập để phần mềm bảng tính thực thi. Worker ghi mã việc và loại lỗi. Chuỗi AI ghi trạng thái, số đo và đường dẫn lỗi Zod. Đầu ra được kiểm Zod lần nữa trước khi lập bản xem trước. Chưa thấy đoạn tài liệu, nguyên văn câu trả lời AI hoặc giá trị khóa API được ghi từ các đường AI đã đọc.
- **Gợi ý.** Giữ log ở mức siêu dữ liệu. Nếu có xuất CSV/XLSX chứa dữ liệu người soạn, kiểm thoát công thức tại đường xuất đó.

## Ba điều ưu tiên

1. Gắn quyết định duyệt với nội dung đã xem và chặn ghi đè bản nháp bằng dữ liệu cũ.
2. Yêu cầu xác thực để xem tệp trước phát hành và kiểm quyền công khai dựa trên bản phát hành.
3. Chốt gói tranh và âm thanh cùng phiên bản với danh mục phát hành.
