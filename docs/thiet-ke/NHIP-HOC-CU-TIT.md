# Thiết kế lại nhịp học Cu Tít

**16/12/2026 · Bản đề xuất để duyệt, chưa thay luồng phát hành.** Mục tiêu: từ bất kỳ tab nào, người học biết mình đang ở đâu, nên làm gì tiếp, và việc gì đã thật sự được tính.

## Học từ cơ chế, không sao lại giao diện

- Duolingo đặt bài kế tiếp vào một đường học theo chủ đề và xen nhắc ôn vào đúng thời điểm ([Home Screen Redesign](https://blog.duolingo.com/new-duolingo-home-screen-design/)). Cu Tít ưu tiên một bước thật từ tiến độ đã lưu, nhưng vẫn cho mở các bài khác và kiểm tra vượt chương. Nhắc ôn là lời mời, không khóa quyền học.
- Duolingo gom luyện có chủ đích theo nhu cầu như lỗi sai, từ đã học, nói, nghe ([Practice Hub](https://blog.duolingo.com/guide-to-duolingo-practice-hub/)). Cu Tít dành khu Ôn riêng cho **Lỗi gần đây** và **Thẻ đến hạn**; không đánh đồng cả hai với một con số.
- Duolingo chuẩn hóa vị trí tiêu đề, phân cấp chữ và khoảng trắng, chứ không buộc mọi tab có cùng một banner ([Core Tabs Redesign](https://blog.duolingo.com/core-tabs-redesign/)). Cu Tít dùng nhịp này với bộ sticker, chất giấy, xanh lá/nâu và cảnh làng của mình. Không sao lại hình, chữ, logo hay hình dáng đường zíc-zắc đặc trưng của hãng.

## Sơ đồ màn và thứ tự ưu tiên

| Mặt ứng dụng học | Tuyến hiện có và thiết kế đích | Điều giữ nguyên hoặc cần kiểm |
|---|---|---|
| **Học** | `/`: bài tiếp theo, tên và tiến độ chương, Ôn trong một chạm, các chặng thật. `/bai-hoc/:lessonId`, `/kiem-tra/:unitId`: phiên học tập trung. Đưa trợ giúp theo chương về đúng nơi cần dùng. | Chủ động chọn bài khác, nghe lại và ôn đều không bị khóa. Học xong hết thì mời học lại, không hiển thị bài tiếp giả. Vào bài → giải thích đáp án sai ngay → làm lại cuối bài → về lộ trình. Không thay thứ tự giáo trình ở bước đầu. |
| **Luyện tập / Ôn** | `/luyen-tap-chung` giữ hai nhóm: ôn điều đã học (`/on-tap`), luyện kỹ năng khi người học muốn (`/phat-am`, `/phong-thanh`, `/ghep-cau`, `/luyen-tap`). Các tài liệu tra cứu ở `/phuong-ngu`, `/xung-ho`, `/van-hoa` vẫn truy cập được. | Lỗi vừa sai dùng được ngay dù chưa đến lịch SM-2. Số ôn là số thực của từng nhóm; trạng thái trống giải thích và cho chuyển qua luyện kỹ năng. Không dồn lại bài đang làm vào khu Ôn. |
| **Tiến độ & nhiệm vụ** | `/tien-do` là nơi mở sâu từ Học hoặc Hồ sơ. Ưu tiên nhịp hôm nay, lịch tuần và việc tiếp theo; chỉ thêm một đường vào nhiệm vụ trước khi cân nhắc đổi tab. | Mục tiêu theo máy dùng dữ liệu thực, ghi rõ khi chờ đồng bộ. Không trộn tổng XP với XP tuần, hoặc gọi số XP chỉ từ một phần hành động là số toàn tuần. Không thưởng thêm cho việc chỉ bấm mở, nghe thử hoặc làm lại theo vòng lặp. |
| **Cu Tít** | `/hoi-thoai`, `/nhap-vai`, `/goi-thoai`, `/camera` có mục đích riêng: hội thoại, tình huống, nói/nghe, học qua ảnh. Giữ đường vào rõ ràng; có phương án nội dung đã duyệt/ôn ngoại tuyến nếu năng lực mạng không sẵn sàng. | Phân biệt tính năng cần mạng/độ tuổi/đồng ý. Không tự kích hoạt gửi giọng, ảnh hoặc bài học đến AI bên ngoài. Giữ kiểu màn gọi đã duyệt và không kéo mất chỗ đọc hội thoại. |
| **Bạn bè** | `/ban-be` mở bạn đã kết nối; `/ban-be/tim` tìm bạn; `/tin-nhan/*` phục vụ trao đổi riêng; thử thách/nhóm khi tính năng được bật hợp lệ. | Nhiệm vụ cùng bạn là mời đồng ý, không chia sẻ mặc định hoặc suy diễn bên kia bỏ học. Bảng điểm có nguồn, phạm vi, kỳ và trạng thái chờ xác minh; tính năng tắt không hiện nút mồi. |
| **Hồ sơ** | `/ho-so`, `/ho-so/nhan-vat`, `/cai-dat`, `/huong-dan` ưu tiên danh tính đã lưu, 1–2 điểm nổi bật, rồi tiện ích khác. `/dang-nhap` phục hồi tiến độ có chủ đích; `/bat-dau` để làm quen/xếp lớp. | Giữ người dùng học thử, từ chối quyền, công cụ khiếm thị và quy tắc nhắc tự nguyện; không biến hồ sơ thành trang tổng hợp trùng với Tiến độ. |
| **Trạng thái chung** | Dùng một hệ phân cấp cho tiêu đề, một CTA chính, trạng thái phụ gọn, nút quay lại và phản hồi. Desktop vẫn 3 cột; tablet/điện thoại dùng cùng URL và ưu tiên nội dung. | 320px, cỡ chữ lớn, VI/EN, bàn phím, trình đọc, giảm chuyển động, mạng chậm/mất mạng, chưa có dữ liệu, chưa đăng nhập và lỗi quyền. Giữ thông báo mạng có bằng chứng, không chặn chương đã tải. |

Landing và Quản trị **không phải tab học**. Landing giữ giới thiệu song ngữ, bản APK và mời học; Quản trị giữ điều hướng theo quyền, hàng chờ nội dung, phát hành và lịch sự kiện. Chỉ chia sẻ token có ích, không sao bố cục học hoặc đưa dữ liệu nội bộ vào app học.

## Triển khai theo lát cắt

1. **Xem trước Học** (PR này): giảm sân khấu trang trí cũ, giữ một thẻ bài thật, đường chặng và Ôn tách rõ ngay gần đầu. Giữ 5 tab, URL, Hướng dẫn, tiến độ và dữ liệu. Đối chiếu 320/390 và desktop, guest/post-lesson, cả online/offline; kiểm các trần bundle hiện có.
2. **Luyện tập + trạng thái chung:** ưu tiên Lỗi gần đây và Thẻ đến hạn, sau đó nhóm luyện theo mục tiêu; áp cấu trúc tiêu đề, empty/loading/error theo màn. Tránh sửa trùng PR đã xong hoặc đang mở. Xem trước trước khi đổi vị trí tab.
3. **Tiến độ + nhiệm vụ, rồi Bạn bè/Hồ sơ:** nhiệm vụ dùng sự kiện đã kiểm chứng, thưởng một lần nếu có tính; đối chiếu kỳ theo múi giờ và hiển thị đúng trạng thái chưa gửi/chờ sync/đã nhận. Phần mới tắt mặc định nếu chưa đủ kiểm thử; không tự bật mạng xã hội, bảng xếp rộng, quảng cáo, trả phí, hạn chế lượt học hay thay chính sách trẻ em.

Các bước 2–3 là định hướng, không phải tính năng đã được đưa vào bản này.
