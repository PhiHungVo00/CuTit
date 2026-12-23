# Sự kiện từ vựng nhóm riêng

**Trạng thái 23/12/2026:** chủ dự án yêu cầu dùng được trên bản thật trước 31/12/2026. Bản phát hành bật cờ giao diện; máy chủ chỉ mở cho **một** nhóm qua `PRIVATE_EVENTS_GROUP_ID`. Khi máy chủ còn tắt, app học ẩn thẻ này, còn trang quản trị có mục Sự kiện nhóm nhưng báo lỗi khi mở. Vì vậy bật máy chủ trước, phát hành giao diện sau.

Đã thử ngày 23/12/2026 trên PostgreSQL 16 tạm với bản dựng thật của hai giao diện, hai tài khoản quản trị (soạn, duyệt) và ba người học: soạn, duyệt, phát hành, tham gia, tự mở đề, nộp, tự chốt bảng điểm, bật chia sẻ tên. Người ngoài nhóm không thấy thẻ. Chưa thử trên máy chủ thật và điện thoại thật.

Đây là một đường thử khác với lời mời 1–1, bảng Chăm chỉ hay XP bài học. Không phát hành toàn hệ thống, không thêm mã mời có thể chuyển tiếp. Chỉ mở trên cơ sở dữ liệu dùng thử cho đúng một nhóm chat được cấu hình sẵn, 2–20 thành viên còn trong nhóm. Phải bật cả API quản trị, chat và `PRIVATE_EVENTS_ENABLED=true`, đặt `PRIVATE_EVENTS_GROUP_ID` là UUID nhóm, rồi bật `VITE_PRIVATE_EVENTS_ENABLED=true` khi build hai giao diện (app học cần thêm chat). Mặc định không đăng ký các API, không tải thẻ.

## Quyền và các bước

1. Người soạn xem số phiên bản mới nhất, chọn kho từ vựng đã phát hành, đặt tên và giờ bắt đầu/kết thúc. Thời lượng tối đa 24 giờ; giờ kết thúc không xa hơn 7 ngày. Gateway trộn một lần năm câu đã duyệt, mỗi câu bốn lựa chọn. Lưu ảnh chụp đề chỉ trên máy chủ. Người soạn xem trước rồi gửi duyệt. Đề sai thì bỏ bản nháp và tạo bản mới.
2. Tài khoản nhân viên không được tham gia thi. Người duyệt khác người soạn đọc bản xem trước, phê duyệt rồi phát hành trước giờ bắt đầu. Dùng quyền hiện có: người duyệt có thể phát hành, chủ hệ thống thừa hưởng quyền, không ai tự duyệt/phát hành đề của mình. Ghi nhật ký quản trị cùng giao dịch, không đưa nội dung câu hỏi hoặc người học vào nhật ký. Không có đường sửa đề/điểm.
3. Trong **Bạn bè**, chỉ tài khoản đủ điều kiện chat đã tham gia nhóm trước khi phát hành và còn đủ quyền mới thấy lời mời. Không ai biết điểm qua mã hay liên kết công khai. Người chơi đồng ý chia sẻ điểm trong sự kiện rồi làm trong khoảng từ giờ mở đến ngay trước giờ kết thúc. Nộp một lần; gửi lại không đổi điểm. Rút lui bỏ điểm và không cho làm lại. Không lưu lựa chọn từng câu.
4. Đến giờ kết thúc tự chốt theo đồng hồ Gateway, không cần nút quản trị. Chỉ người đã nộp và còn đủ quyền xem bảng điểm theo bí danh riêng của sự kiện, đồng điểm cùng hạng. Lọc lại điều kiện nhóm, thời điểm gia nhập, chặn hai chiều, quyền chat và đồng ý. Xóa tài khoản hoặc giải tán nhóm xóa dữ liệu liên quan. Hết 24 giờ sau giờ kết thúc, không hiển thị nữa; dọn vật lý theo lượt quét mỗi giờ của Gateway (khi chạy ổn định, trong 25 giờ sau giờ kết thúc). Nếu máy dừng, dọn vào lần quét thành công sau khởi động. Hạn này không thay đổi chính sách của bản sao lưu hoặc nhật ký quản trị.

## Ba điều kiện cần giữ

- Nhóm tạo qua luồng chat có tin hệ thống số 1. Khi thêm người, dịch vụ ghi tin mới và lưu số thứ tự **trước** lượt thêm vào `joinedSeq`. Chỉ nhận thành viên có `joinedSeq` **nhỏ hơn** số thứ tự khi phát hành, kể cả khi thao tác nhập nhóm lấy giờ sớm nhưng hoàn tất muộn. Không tăng số đếm tin vì sự kiện.
- API quản trị cấp cả đáp án cho trình duyệt, kể cả lúc chưa mở khung xem trước. Tác giả không được thi. Với nhân viên khác, ngay trước khi trả đáp án, Gateway ghi dấu gồm mã sự kiện và mã tài khoản trong `private_event_previews` (0018). Không có tên, đáp án hay điểm trong dấu này. Mỗi cặp một dòng, không tạo lượt chơi. Kể cả sau khi mất vai trò, người đã được cấp đáp án không thể thi hoặc xuất hiện trên bảng. Xóa dấu cùng sự kiện hay tài khoản.
- Khi giải tán, xóa sự kiện, lượt chơi và dấu xem ngay cả khi phải giữ hội thoại để lưu bằng chứng của báo cáo chat. Không thêm dữ liệu thi vào báo cáo.

**Dữ liệu thử:** tạo mới ở 0018. Migration 0017 giữ nguyên; nếu còn bản thử cũ, 0018 không dựng lại lịch sử ai đã xem đáp án trước khi có dấu. Không dùng lại các vòng đó cho người học thật.

## Kiểm tra trước khi cân nhắc triển khai

- Không cờ, sai nhóm, nhóm riêng tư không hợp lệ: không lộ dữ liệu và không ghi lệnh quản trị/người chơi. Thử cả khi đã có dữ liệu.
- Soạn → gửi → duyệt → phát hành bằng hai tài khoản quản trị MFA khác nhau; từ chối tự duyệt, phát hành sai bước, yêu cầu ngoài vai trò; xác nhận khóa phiên bản và nhật ký.
- Hai người chơi đồng ý, làm đúng cùng đề kể cả sau phát hành kho mới, gửi đồng thời / thử lại, không XP, không rò đáp án; kiểm cạnh thời gian, chặn, rời/nhập lại, rút lui, xóa tài khoản, đồng hạng, hết hạn và dọn cả khi tắt.
- Kiểm PGlite và PostgreSQL 16 tạm, migration mới và nâng cấp, kiểm ứng dụng trên Chromium và trần gói không thay đổi. Không suy từ ca thử sang Android thật, nhóm thật hoặc hạ tầng thật.

## Đối chiếu khi triển khai có kiểm soát

1. Không tái sử dụng tài khoản, dữ liệu hay cấu hình của bộ thử. Chỉ xét mở cho **một** nhóm đã xác nhận, có 2–20 người đủ điều kiện, kho từ có bản đã phát hành và hai tài khoản nhân viên độc lập đã thiết lập MFA (người soạn, người duyệt). Không suy ra đồng ý chia sẻ điểm từ việc đã là bạn hay đã vào nhóm.
2. Sao lưu và kiểm khả năng khôi phục trước khi chạy migration theo nhật ký (0016 → 0017 → 0018). Giữ cờ tắt trong bước nâng cấu trúc. Nếu từng chạy 0017 trước khi ghi nhận lượt xem đáp án, **không mở lại** các vòng cũ; dùng nhóm và vòng mới. Không cài dữ liệu thử hay mã MFA trong bản triển khai.
3. Kiểm API quản trị, MFA, kho từ, chat, quyền và nhóm trước; cấu hình phía Gateway như trên, kiểm cả đường đọc và ghi bằng tài khoản được phép rồi mới phát hành hai giao diện đã build đúng cờ và cùng địa chỉ Gateway. Thử lại quy trình nhận lời, rút điểm, chặn, hẹn giờ và hai người duyệt độc lập. Chặn phát hành nếu API hoặc tài khoản lệch quyền, có dữ liệu không thuộc nhóm, hay máy chủ chưa sẵn sàng.
4. Khi phải dừng: tắt PRIVATE_EVENTS_ENABLED ở Gateway và khởi động lại đủ bản sao trước, kiểm GET/POST 404; phát hành lại bản giao diện đã tắt VITE_PRIVATE_EVENTS_ENABLED. Không hạ bảng dữ liệu hay kéo theo tắt chat. Giữ lịch dọn và kiểm tra hết hạn. Phía người học kiểm lại khi đổi thẻ, khi tới giờ và mỗi 30 giây lúc đang xem hạng; không hứa thu hồi tức thời trên máy mất mạng. Màn quản trị loại bỏ đề cũ khi thao tác bị từ chối và không tự gửi lại lệnh.
5. Bật lại không gia hạn giờ thi hay tạo lượt mới. Xác minh lại nhóm và điều kiện từng người, thời hạn, điểm và nhật ký trước khi mở lại. Không đổi nhóm chỉ để tiếp tục vòng cũ. Bật/tắt sự kiện không thay thế cặp cờ riêng cho 1–1 hay Chăm chỉ.
