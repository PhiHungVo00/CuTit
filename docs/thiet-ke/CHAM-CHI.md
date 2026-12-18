# Chuỗi cùng bạn (Friend Streak; mặc định tắt)

Tham khảo bản chính thức của Duolingo về [Friend Streak](https://blog.duolingo.com/friend-streak/) và [cách thiết kế](https://blog.duolingo.com/product-lessons-friend-streak/): mời một bạn, họ nhận lời, **cả hai** học trong ngày để giữ **một** chuỗi chung. Đây không phải hai chuỗi cá nhân cạnh nhau hay bảng XP tuần.

- Mời, nhận hoặc từ chối ngay phần Bạn bè. Hỗ trợ tối đa 5 chuỗi đang hoạt động mỗi người, kiểm cả hai phía trong giao dịch. Không ai tự nhận lời mời của mình. Chỉ hai bạn đã đồng ý thấy ảnh hồ sơ và trạng thái hôm nay; người chưa nhận hoặc đã rút không thấy lịch sử, điểm, hoạt động hay lý do bị ẩn.
- Mỗi ngày giờ Việt Nam (00:00 UTC+7), cả hai phải hoàn tất một bài thường được xác minh. Bảng chỉ tăng một lần mỗi ngày, dù học nhiều lượt. TTL vé 30 phút; ngày tính lúc máy chủ nhận bài, không tin giờ hoặc số điểm do máy khách khai. Không hồi tố trước lúc đồng ý. Bỏ trọn một ngày thì chuỗi ngắt, không có đóng băng trả phí hay nhắc đẩy.
- 12 bài thường, cả ba phương ngữ, kiểm đúng bộ câu hỏi và toàn bộ lượt trả lời khách quan ban đầu; phải đi tới cuối bài, không tính mở bài hoặc bản làm dở. Không bắt đạt phần trăm đúng, không ghi nhận riêng lượt sửa. Bài vượt, nhập vai và các bài ngoài gói hỗ trợ chưa tính. Không bổ sung mic, âm thanh, AI hoặc dữ liệu bên ngoài. Trong bài, phần phát âm vẫn dùng luồng cá nhân hiện có.
- Mất mạng vẫn học được và lưu tiến độ cùng XP cá nhân như trước. Không bù một ngày chung theo đồng hồ điện thoại. Nhãn “Chưa xác nhận hôm nay” không nói người dùng chưa học.
- Chỉ lưu vòng đồng ý, hai dấu học trong ngày và vé ngắn; không lưu đáp án, lịch sử từng bài cho bạn, audio hoặc XP. Dấu từng ngày có cửa sổ dọn 90 ngày. Số tổng của chuỗi còn nối vẫn tăng qua ngày 90, giữ cùng ngày cuối cho tới khi rút. Rút ở một bên xóa dữ liệu cặp và thu hồi quyền xem ở Gateway; UI tự hỏi lại mỗi 15 giây khi mở, ẩn ngay khi mất mạng, đổi tài khoản hoặc rời màn.
- Gateway CHAT_ENABLED + DILIGENCE_ENABLED và client VITE_CHAT_ENABLED + VITE_DILIGENCE_ENABLED. Mặc định OFF. Đóng cờ vẫn cho hủy lời mời/dừng chuỗi cũ. Không chạy trên dữ liệu thật khi thử PR.
- Thứ tự dữ liệu: 0017 và 0018 nhóm, 0019_push_opt_in, 0020_friend_streak. Không nhập bảng thử từ #212, không sửa migration đã áp dụng. Cần kiểm cài mới và nâng tuần tự, xác nhận lịch sử dữ liệu trước release.

## Đầu việc tách riêng: XP tuần

[Duolingo League](https://blog.duolingo.com/duolingo-leagues-leaderboards/) có bảng XP theo chu kỳ, tách khỏi Friend Streak. Cu Tít chưa có nguồn XP máy chủ đủ mọi dạng học nên **không xuất bảng XP một phần**, không lấy điểm game nhóm, số phút hay XP đồng bộ làm thay thế. Nếu làm sau, dùng sổ cộng được xác minh, gắn bản đề và tài khoản, chống nhận trùng, bao phủ toàn bộ dạng bài được công bố, kiểm cả offline và chống gian lận; công bố khung tuần/múi giờ cố định, chọn tham gia riêng tư, rút thoải mái. Tổng XP cá nhân không thay đổi.

## Kiểm thử

ON cô lập: hai hồ sơ giả, cả hai học bài có phần âm thanh nhưng không gửi giọng; A học một mình → 0 ngày, B hoàn tất cùng ngày → 1, rút → ẩn cả ảnh và số ngày; so XP cá nhân khi không chia sẻ. Gateway: cả 12 × 3, đua chấp nhận 5/6, đúng 0 vẫn nhận, sai/thiếu đề và hết hạn không nhận, nửa đêm VN/ngày bỏ lỡ/chung một ngày, rút/chặn/xóa, avatar theo đúng cặp. GitHub giữ ảnh 320/390 và kiểm ngôn ngữ/kích thước đến desktop. Chỉ gộp sau khi kiểm đúng cây cuối và hai điều kiện dữ liệu.

## Danh sách gọn

Một hàng mỗi bạn: ảnh/tên bên trái, ngày chuỗi và trạng thái hôm nay bên phải. Theo bố cục [Friend Streak](https://blog.duolingo.com/friend-streak/), dùng chữ, màu và tranh Cu Tít. Lời mời chưa có ngày/ảnh. Hành động dừng nằm trong tùy chọn có xác nhận và có thể đóng bằng Escape.

`GET /v1/diligence?list=1` chỉ thêm trường tùy chọn `pairIds` gồm cặp của phiên hiện tại đã chấp nhận hoặc đã mời, tối đa 5 chuỗi + 5 lời mời đã gửi. Tắt cờ vẫn có ID cặp đã tham gia để dừng, không có ngày/ảnh. Mỗi trang chỉ hỏi chi tiết 5 lời mời đến; không quét danh sách bạn bè. Đáp ứng mặc định cho bản cũ và lúc mở bài giữ nguyên. Không chỉnh schema, điều kiện tính ngày, XP hoặc quyền.

## Bản kiểm riêng #212: Chăm chỉ (XP xác minh theo cặp)

Phần này không đổi cách tính Chuỗi cùng bạn phía trên, không phải bảng xếp hạng toàn ứng dụng. Chỉ hai tài khoản còn là bạn, không chặn nhau và cùng đồng ý ở thẻ Chăm chỉ mới xem hai tổng XP tuần và số ngày có XP. Không hồi tố trước ngày đồng ý hoặc kết bạn. Tuần bắt đầu thứ Hai giờ Việt Nam. Vẫn có thể luyện và nhận XP cá nhân khi mất mạng hoặc không chia sẻ.

- Vé riêng cho mỗi lần học trực tuyến, hết hạn sau 30 phút, gắn tài khoản, lần đồng ý, bản phát hành và thứ tự câu hỏi đã bỏ thẻ dạy. Nộp lại cùng vé trả đúng XP đã ghi; không tính lượt sửa. Một lượt học lại mới là lượt học độc lập như bản kiểm cũ. Câu khách quan do Gateway chấm; không nhận điểm/đúng sai do thiết bị khai. Thiếu bằng chứng giọng nói thì câu đó 0 điểm, vẫn học được. Không tạo lại điểm quá khứ từ phút học hay trạng thái đồng bộ.
- Chỉ bản bật cả hai cờ mới mở vé, nộp, đối chiếu và chấm thanh điệu. Cờ tắt vẫn được đọc và rút lựa chọn của chính mình; không thể bật lại khi cờ đang tắt. App chỉ gửi bản ghi luyện thanh WAV ngắn khi có vé, đang ở lần đầu, và công tắc giọng nói đang bật. Gateway kiểm chủ vé và đồng ý đồng bộ, dùng DSP để chấm trong bộ nhớ, bỏ mẫu ngay cả khi lỗi. Không ghi đĩa, ghi log, gửi AI hoặc lưu WAV. Vé chỉ lưu cờ đúng/sai theo vị trí, xóa khi nộp; phần bài nói chỉ dùng lại kết quả thật sẵn có của chấm phát âm, không gọi STT thêm. Khi không có STT thật, phần bài nói không được xác minh.
- Mặc định tắt; không bật môi trường thật. #229 dùng `diligence_runs`; #212 dùng `verified_xp_runs` và `verified_xp_choices` (migration 0024, giữ nguyên 0000–0023). Hẹn xóa tài khoản/xóa lựa chọn sẽ xóa vé của lần đồng ý. Khi cờ tắt, thẻ chỉ hiện với người đã chia sẻ để họ có thể ngừng và xóa vé XP cũ; người chưa chia sẻ không thấy thẻ. Dừng cờ Gateway trước khi rollback client; dữ liệu hết hạn tiếp tục được dọn.
- Kiểm riêng với Gateway/PGlite và PostgreSQL 16 trong CI bằng dữ liệu giả: 12 bài thường, 3 bài vượt, ba miền, dùng STT tiêm cục bộ và WAV lập trình. Không phải kiểm với giọng người thật hay AI thật.

Bản thiết kế XP 1/12 trước khi mở rộng và quy trình tái hiện cũ vẫn có trong lịch sử nhánh ([mốc trước thay đổi](https://github.com/PhiHungVo00/CuTit/blob/320ae4edf0d84fc0e8b44bba949c2d8f86539cd5/docs/thiet-ke/CHAM-CHI.md)).
