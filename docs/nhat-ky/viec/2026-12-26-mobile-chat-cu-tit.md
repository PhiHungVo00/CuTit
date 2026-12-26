# Màn chat Bé Cu Tít trên React Native

- Phiên thực hiện Codex, issue #412 và PR #413.
- Tệp thực hiện nằm trong `apps/mobile/src/chat/`. Điểm vào là `index.ts`, export `ChatScreen` và kiểu props để shell gắn vào tab Cu Tít.
- Màn lấy bố cục, câu chữ, màu, ảnh Cu Tít và nét SVG từ route `/hoi-thoai`. Ô soạn ở dưới, vùng hội thoại cuộn riêng.
- Chat dùng phiên mobile và `POST /v1/chat/turn`. Request và sự kiện kiểm bằng schema dùng chung. XHR của React Native đọc SSE theo phần, dùng cấu hình và lỗi từ api-client. Khi Gateway trả 401, thử làm mới đúng phiên một lần. Có dừng, gửi lại, hạn mức, sửa câu và thẻ trả lời nhanh hoặc trắc nghiệm.
- Thu âm Android dùng bộ ghi PCM có sẵn. Chữ nhận dạng vào ô soạn để người học kiểm tra trước khi gửi.

| Mẫu Pixel 7, đổi sang dp theo hệ số 2.625 | Kích thước trong mã mobile |
| --- | --- |
| Lề trái và phải của khung chính khoảng 13 dp | 13 dp |
| Dải tên Bé Cu Tít khoảng 62 dp, mỗi nút công cụ 44 dp | Dải 62 dp từ nút, padding và viền |
| Ảnh chào trong thẻ mẫu 64 × 72 dp | 64 × 72 dp |
| Ô soạn viền 62 dp, ô nhập và ba nút cao 44 dp | 62 dp từ hàng 44 dp, padding và viền |
| Nền giấy, mặt thẻ, dải hồng | `#FAF9F5`, `#FFFEFD`, `#F8E9DF` đo từ PNG |

## Kiểm tra

- `npx tsc --noEmit -p .` trong `apps/mobile` chạy qua sau khi sinh tạm đầu ra kiểu dữ liệu của các gói dùng chung. Checkout ban đầu thiếu `dist` và pnpm báo lockfile có nhiều tài liệu YAML.
- Thử bảy tình huống SSE bằng XHR mô phỏng với schema thật, gồm sự kiện chia nhỏ có CRLF, 401 và làm mới token, hết hạn mức, AI bận, thiếu `done`, sự kiện sai schema và người dùng dừng.
- Đã đối chiếu thông số từ PNG và mã web. Chưa có ảnh chụp từ app đã gắn tab để đo độ lệch khi Android dựng chữ, cũng chưa gửi lượt qua Gateway đang chạy.

## Khác web

- Gọi thường, gọi video, nhập vai, chụp ảnh, học từ trong ảnh và phát giọng đọc cần shell nối callback. Lịch sử hiện giữ trong bộ nhớ của màn. Các thẻ bài học chuyên biệt chưa được đăng ký với Gateway.
- Micro Android bấm để bắt đầu và bấm lần nữa để dừng. Thanh tiến độ trên cùng và thanh tab dưới thuộc shell.
