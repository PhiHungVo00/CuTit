# Nhập tài liệu AI: không nối nhầm mã tạm (28/12/2026)

- Rà lại mục 08 của #381 trên main `8e095b74`: trong một phần trả lời của AI, từ và câu dùng chung không gian `ref`. Trước đây hai mục trùng mã có thể cùng qua kiểm tra, bản xem trước giữ tham chiếu đầu tiên; bài tập có thể trỏ đến từ khác mà người soạn chưa nhận ra.
- Chỉ sửa khuôn kiểm đầu ra AI: `ModelRef` đã bỏ khoảng trắng hai đầu; từ và câu trong cùng phần phải dùng mã không trùng. Bên cung cấp nhận lỗi cấu trúc đúng đường dẫn như trước, bước kiểm cuối của Gateway cũng chặn bằng `ai_invalid_output` nếu đầu ra vẫn sai. Không đổi giao diện, luồng duyệt hoặc cấu hình nguồn AI.
- Các phần tài liệu độc lập vẫn được đặt tiền tố riêng ở Gateway, nên cùng mã tạm giữa hai phần hợp lệ và mỗi bài nối đúng nội dung phần đó.
- Kiểm thật trên bản riêng: trước sửa, hai ca hồi quy đỏ (hàm không từ chối, job nhận kết quả `ready`), ca hai phần độc lập xanh. Sau sửa, cả ba ca xanh; thử mã trùng từ, câu (kể cả khoảng trắng), và khác loại; job thất bại, không có bản xem trước, kho nội dung không đổi. Dùng Gateway/PGlite và đầu ra tổng hợp cố định, không gọi AI thật, không sửa nội dung live.
- Build 6 gói, contracts 110/110, kiểm ranh giới phụ thuộc đạt. Sáu tệp kiểm Gateway nhập liệu/AI/CSV/XLSX/ZIP/hàng chờ/tải chậm: 54/54 đạt, không lỗi/không bỏ ca. Chưa gộp hoặc triển khai.
