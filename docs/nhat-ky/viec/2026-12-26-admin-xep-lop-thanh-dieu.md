# 26/12/2026 · Quản trị ngân hàng xếp lớp và bộ thanh điệu

Phiên Codex thực hiện trực tiếp trên nhánh hiện tại.

## Thay đổi

- Thêm `placement_question` và `tone_set` vào kho nội dung Admin hiện có. Biểu mẫu có nhãn Việt/Anh, nhập lựa chọn và đáp án xếp lớp hoặc các dạng âm tiết theo thanh. Dùng luồng nháp, gửi duyệt, duyệt, ngừng dùng và nhật ký quản trị hiện có.
- Thêm schema Zod, mã `pq-` và `ts-`, seed từ hai tệp gốc và migration `0031_placement_tone_sets`. SQL của migration chỉ mở rộng ràng buộc loại mục. Nhập/xuất khóa học tiếp tục giới hạn trong các loại của khóa học.
- Gateway lưu câu hỏi đã phát hành và mã câu ngừng dùng trong snapshot nội bộ. Phiên xếp lớp giữ phiên bản ngân hàng lúc bắt đầu, kể cả khi Admin phát hành hoặc quay lại bản khác. Phiên tạo trước thay đổi này tiếp tục dùng ngân hàng gốc. Bản phát hành cần ít nhất 4 câu ở mỗi cấp 1–6, theo bộ 24 câu dùng để hiệu chỉnh A5.
- App tải bộ thanh điệu qua gói nội dung dùng chung và getter `getToneSets()` dùng `withPublished`. Phòng tập có thể tiếp tục khi chữ mới chưa có âm thanh dựng sẵn. App thử giọng đọc của thiết bị và vẫn cho chọn, xem phản hồi nếu thiết bị không phát tiếng.

## Kiểm tra

- `node ../../node_modules/typescript/bin/tsc --noEmit -p .` đạt ở contracts, content, Gateway, Admin, Host Shell và Speech Lab.
- Vitest đạt 38 test ở Admin (`learnerContent.test.tsx`), Host Shell (`apply.test.ts`) và Speech Lab (`toneGymModel.test.ts`, `feedback.test.tsx`).
- `node --test` đạt 8 test contracts, 15 test content và 48 test Gateway trên PGlite. Test tích hợp xác minh quyền duyệt và nhật ký, chặn phát hành khi cấp 2 còn 3 câu, giữ câu đang chờ sau khi gỡ và phát hành, không đưa ngân hàng vào manifest, các gói công khai hay bản xuất khóa học.
- Build Vite Host Shell và chạy Size Limit trên bản build thử. Đạt 58/58 ngân sách. JS tải đầu 67.042 byte gzip (trần 67.500), Phòng tập thanh điệu 4.719 byte (trần 5.800). Quét 212 tệp JS và không thấy nội dung câu hỏi xếp lớp gốc.

Chưa kiểm tiếng trên thiết bị thật, PostgreSQL thật và triển khai. Cần lượt rà `kien-truc` cho migration và ranh giới dữ liệu trước khi gộp.
