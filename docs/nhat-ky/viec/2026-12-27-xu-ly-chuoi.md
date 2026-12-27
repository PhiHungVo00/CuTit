# Tối ưu xử lý chuỗi và kiểm thử hồi quy (#466)

- Phiên Dot, nhánh `dot/bao-mat-xu-ly-chuoi`.
- Dùng một hàm gốc URL chung cho hai đường quản trị cấp URL tệp đã ký, bỏ đúng dấu gạch chéo cuối bằng một lượt duyệt; không đổi luật cấp hay kiểm chữ ký.
- Lọc tên tệp trong nhật ký bằng các đoạn đường dẫn, giữ cách nhận tên thư mục dự án; loại bỏ tên tệp nhiều dòng.
- Bổ sung kiểm thử gốc URL cấu hình và gốc dự phòng, đường dẫn bên trong, lọc tên tệp và các trường hợp hiện có.
- Đã chuyển mã bốn tệp TypeScript để kiểm tra cú pháp và chạy 36 kiểm thử nhắm đúng phần sửa trên đám mây: 36 đạt, không bỏ qua.
- Chưa kiểm: build/test toàn repo, CI, E2E và môi trường triển khai. Không đổi giao diện, không đổi dữ liệu và không triển khai.
