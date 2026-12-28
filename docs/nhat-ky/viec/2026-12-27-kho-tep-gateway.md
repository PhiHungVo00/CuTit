# Củng cố xử lý kho tệp Gateway (#468)

- Phiên Dot, nhánh `dot/bao-mat-kho-tep`.
- Bổ sung kiểm tra đường dẫn con hợp lệ trước bước phân giải đường dẫn thật. Giữ nguyên kiểm tra đường dẫn thật sau phân giải.
- Bổ sung hai kiểm thử kho tệp tạm với dữ liệu giả: tệp hợp lệ, gói lồng nhau, biên thư mục và liên kết thư mục.
- Đã chuyển mã TypeScript và chạy 2 kiểm thử riêng trên đám mây: 2 đạt, không bỏ qua. Không đọc dữ liệu thật.
- Chưa kiểm: build/test toàn repo, CI và môi trường triển khai. Không đổi API/giao diện/dữ liệu hoặc triển khai.

- Rà thêm đợt hai: chỉ nhận đường dẫn tương đối có thành phần hợp lệ, giữ kiểm tra biên trước và sau phân giải ngay tại nơi đọc kho. Bổ sung kiểm thử cú pháp đường dẫn không hợp lệ đa nền tảng.
- Chạy lại kiểm thử riêng 2/2 đạt; kiểm thử tích hợp kho media hiện có 2/2 đạt trên Gateway build riêng, cơ sở dữ liệu trong RAM và dữ liệu giả. Chờ rà soát và CI cho bản cập nhật.
