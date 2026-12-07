# Kiểm tích hợp Bạn bè · Task 19

**Trạng thái ngày 07/12/2026: đang thực hiện.** Các lượt dưới đây dùng Host Shell bật chat, Chrome, Gateway thật và PGlite trong RAM. Ghi rõ ngoại lệ thiết bị trong từng dòng. [Kế hoạch Task 19](../superpowers/plans/2026-11-25-ban-be.md#task-19-nối-toàn-bộ-pháp-lý-e2e-avd-ngân-sách-rà-tổng-phiên-chính)

| Luồng | Đã kiểm | Còn cần nghiệm thu |
|---|---|---|
| 1–1 | Chrome đã kiểm gửi hai chiều, đóng/mở lại trang khi còn ba tin chữ và một ảnh chờ, đổi tài khoản trong cùng cuộc chat và giữ hàng đợi riêng. Khi khôi phục mạng, tin đến theo đúng thứ tự. Gateway đã nhận tin nhưng phản hồi bị mất vẫn chỉ hiện một bản ở máy nhận. | Chấm đỏ chưa đọc, thử gửi từ phía bị chặn, đóng và mở app Android thật. |
| Ảnh và thu hồi | Chrome chọn PNG, app nén và gửi, máy nhận giải mã được ảnh. Thu hồi và hoàn tác cập nhật ở máy nhận. Hồi quy đóng bitmap tái hiện được trước khi sửa. | Trình chọn ảnh Android thật, tin thoại và tệp chờ khi mất mạng. |
| Cổng tuổi | Khai năm sinh dưới 18 trong Tin nhắn, bị giới hạn ở cả lần mở lại và vẫn vào lộ trình. Tìm bằng tên đăng nhập của tài khoản chưa đủ tuổi qua giao diện gửi lời mời trả thông báo chung “Không tìm thấy người này”. | Tài khoản chưa đủ tuổi trong ca này chưa từng đăng ký handle. |
| Nhóm | Tạo nhóm qua UI, thêm người thứ ba, người mới không thấy tin cũ, chủ rời và chuyển quyền đúng người. | Gọi nhóm và thử hành vi khi một người từ chối trên nhiều thiết bị. |
| Quản trị | Bộ admin 4/4 kiểm owner xem snapshot, khóa chat, audit và tài khoản support bị từ chối; backend từ chối gửi tin sau khi khóa. | Ghép toàn luồng người dùng gửi báo cáo với phiên đang chat bị ngắt WebSocket. |
| Lớp cập nhật | 16 ca update trên Pixel 7 và Android 320 px, chạy cùng bản Host thử với năm ca Bạn bè và một ca Nhập môn. Ngắt mạng lúc lớp cập nhật tải không làm trắng màn. Sau nối mạng và tải lại, 426 còn hiệu lực. | Kiểm lại trên bản ứng viên duy nhất và xác nhận giới hạn gói đầu. |
| Gọi, native và mạng | Run riêng gần nhất đạt 2/2 trên Chrome với micro giả, sau khi kịch bản chờ phần nhận cuộc gọi của Host sẵn sàng. 1–1 nhận âm thanh hai chiều và gọi lại/từ chối được. Ba người nhận âm thanh đủ sáu chiều. | Các lượt trước có ca kết nối nhưng thiếu âm thanh. Có dấu vết offer/answer xong và đầu nhận áp dụng 11 ICE candidate mà không báo lỗi nhưng chưa phát candidate trở lại trong 20 giây. Cần thử đóng tab đột ngột, môi trường thứ hai, relay, hai Android thật, push khi app đóng, Doze, loa, tai nghe và Bluetooth. |
| Điều kiện tổng | Build Host bật chat và kiểm ranh giới module đạt. `size-limit` trên bản tích hợp: gói đầu 67.409/67.500 byte, mở Tin nhắn lần đầu 55.982/56.000 byte, màn gọi 7.102/35.000 byte, đều tính gzip. | Cần chốt cùng bản đem chấm, bằng chứng pháp lý, kiểm APK và lượt rà toàn bộ trước phát hành. |

Các kết quả theo ngày và mã việc nằm trong [nhật ký dự án](../NHAT_KY_CHUYEN_DOI_MOBILE.md). Các thử nghiệm trước đó trên thiết bị thật có trong [nhật ký điện thoại](THU-DIEN-THOAI-THAT.md).

## Hàng đợi qua lần mở lại · đã kiểm Chrome

Host dùng IndexedDB theo `userId`. Màn chat đọc tin đang chờ theo cuộc trò chuyện. Giữ WebSocket, cơ chế tải bù và API Gateway. Đổi phiên hủy tác vụ của hàng đợi cũ. Token gửi luôn gắn với chủ hàng đợi và giữ `clientMsgId` khi thử lại. Nếu ghi thất bại, màn chat cảnh báo tin có thể mất khi đóng app. Bộ kiểm trên Chrome đã chạy qua tin chữ và ảnh. Các ca tách riêng kiểm metadata giọng nói, lỗi quota, đổi phiên trong lúc tải tệp và việc tab cũ bấm gửi lại một tin đã bị bỏ. Còn thử ghi âm qua lần đóng mở, WebView Android thật, và hai tab khi trình duyệt không có Web Locks.

## Đối chiếu kỹ thuật cho nội dung quyền riêng tư

Trang quyền riêng tư hiện mô tả dữ liệu của gia sư AI. Phần Bạn bè cần mô tả riêng việc lưu tin và tệp trên máy chủ. Theo mã Gateway, cổng tuổi lưu cờ đủ tuổi và thời điểm khai. Báo cáo cung cấp bản chụp tối đa 30 tin cho chủ app. Job dọn xóa bản chụp và ghi chú sau 30 ngày tính từ khi báo cáo đã xử lý hoặc bị bác bỏ, đồng thời bỏ ghim tệp khi không còn bằng chứng nào cần giữ. Lý do và kết quả xử lý vẫn được lưu. Các điểm trên mới được đối chiếu từ mã, còn cần cập nhật nội dung công bố và kiểm trên cấu hình phát hành.
