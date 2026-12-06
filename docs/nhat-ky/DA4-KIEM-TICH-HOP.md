# Kiểm tích hợp Bạn bè · Task 19

**Trạng thái ngày 07/12/2026: đang thực hiện.** Các lượt dưới đây dùng Host Shell bật chat, Chrome, Gateway thật và PGlite trong RAM. Ghi rõ ngoại lệ thiết bị trong từng dòng. [Kế hoạch Task 19](../superpowers/plans/2026-11-25-ban-be.md#task-19-nối-toàn-bộ-pháp-lý-e2e-avd-ngân-sách-rà-tổng-phiên-chính)

| Luồng | Đã kiểm | Còn cần nghiệm thu |
|---|---|---|
| 1–1 | Hai tài khoản trưởng thành kết bạn bằng mã qua UI, mở DM từ Bạn bè và gửi tin hai chiều. Mất mạng trong phiên chat rồi nối lại, ba tin tới đúng thứ tự và xuất hiện một lần sau tải lại máy nhận. Ca riêng kiểm gửi/chấp nhận lời mời bằng handle, gửi báo cáo và chặn khiến lối nhắn tin từ Bạn bè biến mất. | Gửi chờ qua lần đóng/mở app, cô lập theo tài khoản, chấm đỏ chưa đọc và thử gửi từ phía bị chặn. |
| Ảnh và thu hồi | Chrome chọn PNG, app nén và gửi, máy nhận giải mã được ảnh. Thu hồi và hoàn tác cập nhật ở máy nhận. Hồi quy đóng bitmap tái hiện được trước khi sửa. | Trình chọn ảnh Android thật, tin thoại và tệp chờ khi mất mạng. |
| Cổng tuổi | Khai năm sinh dưới 18 trong Tin nhắn, bị giới hạn ở cả lần mở lại và vẫn vào lộ trình. Tìm bằng tên đăng nhập của tài khoản chưa đủ tuổi qua giao diện gửi lời mời trả thông báo chung “Không tìm thấy người này”. | Tài khoản chưa đủ tuổi trong ca này chưa từng đăng ký handle. |
| Nhóm | Tạo nhóm qua UI, thêm người thứ ba, người mới không thấy tin cũ, chủ rời và chuyển quyền đúng người. | Gọi nhóm và thử hành vi khi một người từ chối trên nhiều thiết bị. |
| Quản trị | Bộ admin 4/4 kiểm owner xem snapshot, khóa chat, audit và tài khoản support bị từ chối; backend từ chối gửi tin sau khi khóa. | Ghép toàn luồng người dùng gửi báo cáo với phiên đang chat bị ngắt WebSocket. |
| Lớp cập nhật | 16 ca update trên Pixel 7 và Android 320 px, chạy cùng bản Host thử với năm ca Bạn bè và một ca Nhập môn. Ngắt mạng lúc lớp cập nhật tải không làm trắng màn. Sau nối mạng và tải lại, 426 còn hiệu lực. | Kiểm lại trên bản ứng viên duy nhất và xác nhận giới hạn gói đầu. |
| Gọi, native và mạng | Chrome dùng micro giả. Đã có lượt 1–1 nhận byte âm thanh cả hai đầu, kết thúc rồi gọi lại và từ chối được. Đã có lượt ba người nhận đủ âm thanh ở cả sáu chiều, một người rời và hai người còn lại vẫn ở trong cuộc gọi. Lượt cuối: nhóm đạt và 1–1 hết hạn chờ âm thanh. | Cả 1–1 và nhóm có lượt lặp thiếu âm thanh. Ở lỗi 1–1 mới nhất, hai đầu đã có offer/answer, đầu nhận áp dụng 11 ICE candidate mà không báo lỗi nhưng không phát candidate trở lại trong 20 giây. Cần thử đóng tab đột ngột, lặp trên môi trường thứ hai, kiểm relay, hai Android thật, push khi app đóng, Doze, loa, tai nghe và Bluetooth. |
| Điều kiện tổng | Build monorepo 22/22 ở lượt tích hợp, kiểm ranh giới module đạt. Kiểm kích thước gzip: SocialRoute 11,75/17,5 kB, lần đầu mở Tin nhắn kèm các module import tĩnh 54,91/56 kB, màn gọi 7,33/35 kB. | Gói đầu đang đo 68,80 kB gzip với ngưỡng 67,5 kB. Cần kết quả trên cùng bản, bằng chứng pháp lý, kiểm APK và lượt rà toàn bộ trước phát hành. |

Các kết quả theo ngày và mã việc nằm trong [nhật ký dự án](../NHAT_KY_CHUYEN_DOI_MOBILE.md). Các thử nghiệm trước đó trên thiết bị thật có trong [nhật ký điện thoại](THU-DIEN-THOAI-THAT.md).

## Hàng đợi qua lần mở lại · chờ duyệt

Astra 6.2 Medium đề xuất nối một hàng đợi bền theo `userId` tại client social của Host. Màn chat đọc tin đang chờ theo cuộc trò chuyện. Giữ WebSocket, cơ chế tải bù và API Gateway hiện có. Dừng và hủy tác vụ cũ khi đổi phiên, xác nhận chủ hàng đợi trước các bước bất đồng bộ và giữ `clientMsgId` để lần gửi lại không tạo tin thứ hai. Kho hiện có khóa dùng chung, nên phương án cần phân vùng dữ liệu theo tài khoản trước khi nối. Tệp ảnh/giọng nói, thông tin tệp và mã đính kèm đã tải cần tồn tại cùng mục chờ. Khi lưu thất bại, màn chat cần báo rõ trạng thái.

Ca nghiệm thu dự kiến gồm mở lại rồi nhận đủ tin đúng thứ tự, mất phản hồi khi máy chủ đã nhận, đổi tài khoản trong lúc tác vụ còn chạy, ảnh/giọng nói qua lần mở lại, và hai tab cùng gửi hoặc kho lưu hết chỗ.

## Đối chiếu kỹ thuật cho nội dung quyền riêng tư

Trang quyền riêng tư hiện mô tả dữ liệu của gia sư AI. Phần Bạn bè cần mô tả riêng việc lưu tin và tệp trên máy chủ. Theo mã Gateway, cổng tuổi lưu cờ đủ tuổi và thời điểm khai. Báo cáo cung cấp bản chụp tối đa 30 tin cho chủ app. Job dọn xóa bản chụp và ghi chú sau 30 ngày tính từ khi báo cáo đã xử lý hoặc bị bác bỏ, đồng thời bỏ ghim tệp khi không còn bằng chứng nào cần giữ. Lý do và kết quả xử lý vẫn được lưu. Các điểm trên mới được đối chiếu từ mã, còn cần cập nhật nội dung công bố và kiểm trên cấu hình phát hành.
