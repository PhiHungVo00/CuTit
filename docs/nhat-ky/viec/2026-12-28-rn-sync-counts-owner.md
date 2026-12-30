# 28/12/2026 – RN: không gán nhầm lịch sử số bài và ngày nhiệm vụ cho tài khoản khác

- Phạm vi riêng sau bản đồng bộ consent/mục tiêu và bản số bài theo ngày đã duyệt, trên parent riêng `a3b81f854d105ecd714d5fccacdf5e03f43d4bdd`. Chỉ syncEngine, test hiện có và nhật ký; không sửa mapper, UI hay hợp đồng Gateway.
- Tái hiện 5 ca lỗi: chỉ có sổ số bài hoặc ngày đánh dấu/giới hạn độ phủ vẫn bị nhận là máy mới và thử gắn tài khoản khác; khi đổi chủ thành công, số bài/ngày nhiệm vụ riêng của chủ trước vẫn dính vào bản học của chủ đích. Hợp cùng chủ, sai chủ và đổi chủ thất bại đã giữ dữ liệu cũ.
- Dữ liệu thực `lessonsByDay`, `lessonsByDaySince`, `lessonQuestDay` không thể coi là kho mới trống. Giữ nguyên bằng chứng chủ và không gửi/áp snapshot khi chưa xác nhận đúng chủ, kể cả hàng đã bị cách ly. Cùng chủ giữ nguyên sổ và ngày nhiệm vụ thật.
- Chỉ khi đã đổi chủ có chủ đích và nhận snapshot đúng chủ, xóa các dấu nhiệm vụ riêng cũ; sổ số bài chủ đích là chưa biết nếu server có lịch sử nhưng không có sổ theo ngày, chỉ là sổ trống với đích thực sự chưa có học. Không suy số bài từ ngày hoàn thành cuối, không tạo XP hay sự kiện ngày.
- Kiểm thử syncEngine **57/57 đạt**, gồm 10 hồi quy provenance dựa trên field mới thật. Kiểm tra toàn bộ kết hợp thực hiện với Gateway cục bộ cô lập; không dùng dữ liệu cá nhân, không xuất bản hoặc gộp từ nhánh riêng này.
