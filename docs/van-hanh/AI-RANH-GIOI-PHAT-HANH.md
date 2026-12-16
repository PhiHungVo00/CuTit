# Ranh giới gửi nội dung học tới AI

## Bản cho mọi lứa tuổi

Production không khởi tạo nhà cung cấp AI của Cu Tít, kể cả nếu môi trường còn khóa hoặc có URL TTS tương thích. Không có cờ bật lại trên production trong thay đổi này. Trạm dựng âm thanh, bạn bè/gọi bạn bè, bài và nhắc học không đi qua đường AI này.

- Chat chữ và Nhập vai vẫn có lời mẫu, ghi rõ là mẫu trong luồng chat; không tính lượt. Gọi với gia sư, chép lời và gửi ảnh cho AI không hoạt động ở chế độ này.
- Chấm câu đọc trên Gateway chỉ dùng xử lý cao độ của chính Gateway, không gửi qua dịch vụ nhận giọng. Đây không phải chấm chữ đáng tin cậy hay xử lý hoàn toàn trên thiết bị; nếu dùng, tệp ghi âm vẫn cần gửi tới Gateway.
- Trả lời từ thẻ Văn hóa, giải thích mẫu và tệp âm thanh dựng sẵn vẫn hoạt động. Nhạc nền, nội dung tải trước, nhắc học và giọng của hệ điều hành/trình duyệt không đổi. Cần kiểm riêng giọng của hệ điều hành khi thiết bị không có giọng ngoại tuyến; tài liệu này không bảo đảm bên cung cấp giọng trên thiết bị xử lý tại chỗ.
- Khi chưa xử lý lời xin quyền và chính sách VI/EN theo cấu hình có hiệu lực, không giới thiệu các mục đã khóa như tính năng AI thật. Xem thêm [checklist phát hành](CHECKLIST-PHAT-HANH.md).

## Triển khai đúng thứ tự

1. Kiểm máy chủ và cờ thật trước tiên: chạy production, bật xác thực, bỏ thông tin nhà cung cấp không dùng, giữ chặn đường ra AI ở hạ tầng. Đưa Gateway đã khóa lên trước. “Tắt AI” không thay thế các kiểm tra riêng về tài khoản, quyền riêng tư, hay đồng ý gửi dữ liệu đến Gateway.
2. Xác minh Gateway trả trạng thái `local-v1` ở `GET /v1/app/ai-boundary` (không bí mật/định danh; không lưu đệm). Chạy phép thử hồ sơ tổng hợp: dữ liệu ảnh/giọng của gia sư không được chuyển tiếp; nội dung mẫu không tăng bộ đếm. Client cũ đi đường cũ trên Gateway mới vẫn không thể gọi nguồn ngoài.
3. Nâng web và bản cài. Client mới không gửi dữ liệu khi máy chủ cũ không chứng minh được trạng thái hoặc kết nối hỏng. Sau tín hiệu cục bộ, client dùng đường `/v1/ai-local/…`; nếu trong lúc cập nhật yêu cầu đến instance cũ, đường này không tồn tại và ứng dụng không thử lại qua đường AI cũ.
4. Không trở lại Gateway có nhà cung cấp AI trong hệ thống đang phục vụ mọi lứa tuổi. Nếu cần khôi phục hạ tầng, giữ chặn lưu lượng ra và lặp lại kiểm tra ở bước 2. Không kết luận không gửi ra ngoài dựa vào nhãn “mẫu” hoặc bộ đếm.

Môi trường phát triển chỉ khởi tạo nhà cung cấp khi chạy loopback và đặt rõ `AI_DEV_EXTERNAL_ENABLED=true`; chỉ dùng dữ liệu được phép. Thử hồi quy dùng mô phỏng, khóa tổng hợp và máy chủ tách biệt. Không sao chép giá trị cấu hình hoặc mã xác thực vào nhật ký.
