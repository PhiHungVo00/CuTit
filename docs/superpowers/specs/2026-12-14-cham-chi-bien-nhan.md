# Chăm chỉ: biên nhận bài học do Gateway chấm (bản thử cô lập)

Không đăng ký route; không đổi cấu hình, CSDL sản phẩm, giao diện, nội dung phát hành, đồng bộ hoặc điểm cá nhân. Chỉ chạy bằng bộ kiểm thử và bảng tạm của nó. Việc chấp nhận giao diện không phải đồng ý thu thập hoạt động.

1. Từ chối nếu chưa bật dịch vụ nội bộ hoặc chưa có đồng ý riêng đúng phiên bản. Người xem và bạn phải là tài khoản đủ tuổi, có handle, không bị hạn chế, đang là bạn trực tiếp và không chặn nhau. Không nhận user, thời gian, XP, số câu đúng, trạng thái đã học, tiến độ đồng bộ hay kết quả tự chấm trong payload. Actor/đồng hồ là ngữ cảnh tin cậy của Gateway.
2. Một lượt mở có khóa lặp theo lần đồng ý và mã yêu cầu. Máy chủ sinh ID, lấy bản phát hành mới nhất trong DB, đối chiếu manifest và băm gói; đóng băng đề cùng phiên bản. Chỉ nhận cả bài với câu nghĩa hoặc ghép trật tự A8. Không cắt phần không chấm được của bài hỗn hợp. Câu trả lời là chỉ số của lựa chọn máy chủ đã đưa ra. Chỉ chấm lần đầu của mỗi vị trí; sai quay lại cuối hàng tối đa hai lượt như lessonSession.ts.
3. Khóa hàng người dùng như thao tác Bạn bè; chỉ tiến một bước cho mỗi thứ tự. Yêu cầu lặp trả lại trạng thái đã có, không chấm lại. Không có nút tự báo hoàn thành. Mỗi lần học thực sự hoàn tất đều nhận biên nhận riêng; giữ số lượng và số đúng lần đầu, không lưu câu trả lời. Giới hạn thử nghiệm: một lượt đang mở mỗi người, 30 phút/lượt, tối đa 32 lượt mở mỗi đợt đồng ý/ngày Việt Nam. Không tăng hạn mức của sản phẩm. Cần duyệt giới hạn trước khi nối vào sản phẩm.
4. So hai bên từ mốc muộn nhất của kết bạn và hai lần bật hiện tại. Tính XP bài đã xác minh theo công thức gốc, tuần mới 00:00 thứ Hai tại Việt Nam. Chuỗi chỉ đếm ngày có bài chấm được, không cắt ở ranh giới tuần, không tính ngày đóng băng. **Chưa phải XP toàn app hay chuỗi học tổng quát.** Hai chỉ số tách rời: ngang XP thì ngang XP, không so chuỗi để phân thắng thua và ngược lại. Không trả hạng, không hiển thị bảng xếp hạng thật. Không trả ID, lịch, nội dung hay thông tin liên hệ của bạn.
5. Tắt vẫn được khi bị khóa xã hội hoặc tính năng dừng: xóa đồng ý và tất cả lượt theo cascade, bật lại là đợt mới. Xóa cứng tài khoản cũng cascade. Chặn hoặc chờ xóa thì không xem được. Trước khi triển khai phải nối lệnh thu hồi ngay lúc yêu cầu xóa, đặt lịch dọn/xóa theo chính sách đã duyệt, chốt bảo vệ chống cày tự động, nghĩa hoạt động offline, ôn, luyện nói và các loại bài khác; kiểm máy thật, tài khoản đổi thiết bị, yêu cầu bật lại sau khi rút quyền và chống phát lại lệnh đồng ý cũ. Không suy diễn người thật từ biên nhận đúng kỹ thuật.

## Trường hợp kiểm được

- Kiểm từ dữ liệu do `seedAndPublish` phát hành cục bộ. Bài `u1l1` (Xin chào!) gồm 7 câu nghĩa và 1 câu ghép A8. Máy chủ tự đảo 4 phương án lấy từ các từ của chính bài này. Không khẳng định phương án nhiễu, ngôn ngữ giao diện hay giọng vùng trùng với bộ sinh đề trên máy.
- Một **biên nhận** là hàng đã hoàn tất gắn với đợt đồng ý của đúng tài khoản. Có phiên bản bài, dấu băm hai gói và mã bài, số câu, số đúng lần đầu, giờ mở và hoàn tất. Không phải chữ ký số gửi cho máy để nộp lại. Máy chủ tự truy vấn trong DB; không có hàm nhận kết quả từ bên ngoài. Đề tạm bị bỏ lúc hoàn tất hoặc khi mở lượt mới sau hạn. Tối đa 10.000 lượt hoàn tất trong một truy vấn so sánh; vượt thì không trả số liệu thay vì cắt bớt chuỗi.
- Điểm dùng quy tắc `lesson-v1`: 10 + làm tròn 10 × tỉ lệ đúng lần đầu + 5 nếu đúng hết; bài rỗng không được mở. Ví dụ 6/8 được 18 XP, 8/8 được 25 XP. Giờ tính điểm là lúc hoàn tất. Câu sai thử lại không đếm thêm, học lại từ đầu là lượt riêng như `completeLesson`. Không tính điểm vượt bài, ôn thẻ hoặc điểm nhiệm vụ. Không đọc hay sửa dữ liệu cá nhân từ `daily_activity`, `lesson_progress`.
- Chạy sau khi dựng Gateway và các gói phụ thuộc: `cd apps/gateway && node --test test/diligence-ledger.test.mjs`. Mặc định bộ kiểm dùng PGlite bộ nhớ; đường Postgres dùng `testDbProvider` của dự án trên cụm kiểm thử riêng. Hai bảng tên `qa_diligence_*` chỉ do fixture tạo; không có migration.

## Độ phủ trên bản v1 đi kèm mã nguồn

Đã mở thử 15 bài từ ảnh chụp dữ liệu do `seedAndPublish` dựng cục bộ, **không phải máy chủ đang chạy**. Trong 12 bài có 135 câu, chỉ **1/12 bài** (`u1l1`) được chấm trọn vẹn. Cả 11 bài còn lại đều có câu luyện thanh hoặc nói. Ba bài nhập vai không phải bài có câu; không tự gán điểm. Bộ kiểm ghim danh sách bài gốc thay vì coi đây là số liệu cố định của mọi phiên bản.

Mốc ít loại còn thiếu nhất là `u2l2` (Số từ 6 đến 10). Bảy câu nghĩa có thể dùng bộ chấm hiện tại. Hai dạng tiếp theo có thể kiểm mà **không cần thu giọng**:

- Nghe/chọn `w22`: ghim bản âm đã duyệt của “bảy” theo đúng `audioMap` của gói, giọng và mã băm; không tự tổng hợp khi thiếu. Kiểm đáp án lựa chọn, không khẳng định người học đã nghe.
- Tình huống `hs3`: ghim đáp án `em – chị` (h11) và phương án nhiễu như màn học.

Còn một câu luyện thanh hỏi “bảy”. Kết quả hiện do thiết bị tự chấm, chưa phải bằng chứng Gateway có thể xác nhận. Không cấp XP cho cả bài nếu chưa giải quyết câu này; hai dạng trên là bước đề xuất, không nằm trong bản thử. Không lấy, tải lên hoặc lưu giọng người học. Muốn đổi cách xử lý dữ liệu giọng phải thống nhất riêng trước. Ôn và vượt bài cần quy tắc điểm riêng. Khi nối giao diện phải ghi rõ phạm vi đã xác minh; không gửi bù kết quả offline do thiết bị tự khai, không giảm XP cá nhân.
