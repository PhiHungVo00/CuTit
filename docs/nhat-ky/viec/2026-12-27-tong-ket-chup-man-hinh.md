# Ổn định bản tổng kết chụp màn hình (#470)

- Phiên Dot, nhánh `dot/chup-anh-tong-ket`.
- Tách hàm định dạng ô Markdown nhỏ để kiểm thử; xử lý dấu gạch chéo ngược trước dấu phân cách bảng và chuẩn hóa CRLF/LF/CR.
- Chỉ đổi định dạng bảng tổng kết CI, không đổi giao diện hoặc ảnh chụp.
- Bổ sung 3 test bằng dữ liệu giả trong công cụ; đưa bước test vào workflow chụp màn hình và nhận thay đổi ở cả hàm/test.
- Kiểm tra cú pháp Node và 3/3 test riêng trên đám mây đều đạt. Chưa kiểm CI đầy đủ, không triển khai.
