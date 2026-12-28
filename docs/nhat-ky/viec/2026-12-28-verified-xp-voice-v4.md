# XP xác thực: chỉ nhận bằng chứng giọng nói theo đồng ý hiện hành

- Phát hiện: Gateway kiểm tra có bất kỳ bản đồng ý `voice`, kể cả v3/lỗi phiên bản, trước khi nhận bằng chứng XP nói/thanh. Trước sửa, thử HTTP cục bộ với riêng v3 vẫn ghi được bằng chứng.
- Chỉ chấp nhận đúng `voice` v4 khi ghi bằng chứng mới. Không thay đổi quyền học, lịch sử bằng chứng đã ghi hợp lệ, điểm đã chấm, giới hạn hay nhà cung cấp.
- Kiểm HTTP thật trên Gateway cô lập với PCM/nguồn nhận dạng thử nghiệm: thiếu v4/v3/v5 không ghi bằng chứng; v4 cho cả nói và thanh. Thu hồi v4 không sửa điểm đã hoàn thành; lượt mới không ghi bằng chứng và không nhận điểm giọng nói. Không gửi âm thanh thực hay gọi nhà cung cấp.
- Kiểm nhóm Gateway liên quan 167/167, không bỏ qua; bảy gói phụ thuộc build thành công.
