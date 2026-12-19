# Luồng Cu Tít: giao diện trước và sau

Các ảnh là Chromium ở 360 × 800 px mỗi cột, ghép trái **trước** (main `ab47a9e194f5` sau #283) và phải **sau** (nhánh `dots/luong-moi`). Dùng chung hồ sơ khách chưa xếp lớp, chuỗi ngày và XP mẫu; không có ảnh, tài khoản hay tin nhắn của người thật. Không chỉnh lại nội dung ảnh chụp.

| Màn | Ảnh | Đối chiếu |
|---|---|---|
| Luyện tập | [Đầu màn](1-luyen-tap.webp) · [Tra cứu](1b-tra-cuu.webp) | Thêm thẻ Văn hóa vào Tra cứu; thanh Chuỗi + XP nằm trên. |
| Cu Tít | [Chat trống](2-trong-chat.webp) | Ba chip ở đầu; vẫn có các nút cũ. Công cụ học từ trong ảnh nằm cùng ô soạn, không còn màn riêng. |
| Hồ sơ | [Đầu màn](3-ho-so.webp) · [Các lối vào](3b-loi-vao-ho-so.webp) | Khối 2×2 mở Tiến độ, không còn hàng Bạn bè và Xếp lớp. |
| Trợ giúp | [Trước / sau](4-tro-giup.webp) | Trước là lối hướng dẫn trong Cài đặt. Bản mới có một chỗ cho hướng dẫn, xem lại tour và góp ý. |
| Học | [Đầu màn](5-hoc.webp) · [Bảng Thêm](5b-them.webp) | Đầu màn dùng cùng thanh Chuỗi + XP; vòng mục tiêu và bản đồ giữ nguyên. Chưa xếp lớp thì bảng Thêm có lối Xếp lớp. |
| Tiến độ | [Đầu màn](6-tien-do.webp) · [Cuối trang](6b-xep-lop.webp) | Giữ biểu đồ, SM-2 và số liệu; lối Xếp lớp ở cuối trang, không vẽ thêm thanh trên. |
| Bạn bè | [Trước / sau](7-ban-be.webp) | Thay ô chuỗi riêng ở đầu màn bằng thanh chung. |

Nguồn kiểm luồng: `apps/host-shell/e2e/luong-moi.spec.ts`, `navigation-dedup.spec.ts` và `dieu-huong.spec.ts`. Kiểm ở cấu hình trình duyệt điện thoại, không phải thiết bị thật.
