# Quy tắc bố cục màn điện thoại

> Ngày 18/12/2026. **Đọc trước khi thiết kế hoặc sửa bất kỳ màn nào.**
> Chủ dự án thấy vài màn "hơi kì mà không biết kì ở đâu". Tài liệu này gọi tên những chỗ đó để tránh lặp lại.
> Số đo (cỡ chữ, tương phản, lưới 8pt) ở [`NGUYEN-TAC-UI-UX.md`](NGUYEN-TAC-UI-UX.md). Quy tắc chủ dự án ở [`QUY-TAC-CHU-DU-AN.md`](QUY-TAC-CHU-DU-AN.md) thắng khi trái nhau.

## Mười quy tắc

| # | Quy tắc | Sai | Đúng |
|---|---|---|---|
| 1 | **Một màn, một tiêu đề.** Dòng nhỏ phía trên chỉ dùng khi thêm thông tin mới. | "HỘ CHIẾU · XÓM CU TÍT / Hồ sơ của bạn", rồi "HỘ CHIẾU · HỒ SƠ / Bạn học tiếng Việt" | "Hồ sơ", rồi tên người học |
| 2 | **Một nút đậm mỗi màn.** Việc phụ dùng nút viền, nút chữ hoặc hàng trong danh sách. | Ba nút to ngang nhau | Một nút xanh, còn lại là hàng có mũi tên |
| 3 | **Thứ người dùng vào xem nằm trên cùng.** Lời mời, quảng bá, mẹo đứng sau nội dung. | Thẻ mời đăng nhập chiếm nửa đầu Hồ sơ | Ảnh, tên, số liệu trước; lời mời gọn bên dưới |
| 4 | **Thứ liên quan nằm chung một khối.** | Ảnh, tên, nút đổi tên ở ba chỗ | Một khối danh tính với một nút "Sửa hồ sơ" |
| 5 | **Không để nút lẻ loi.** Mỗi nút thuộc một thẻ, một hàng hoặc một thanh. | Nút "Tên hiển thị" trôi giữa hai thẻ | Một hàng trong "Sửa hồ sơ" |
| 6 | **Không lồng thẻ trong thẻ.** Bên trong thẻ dùng khoảng trắng hoặc đường kẻ mảnh. | Thẻ có viền chứa bốn thẻ có viền, mỗi thẻ lại có khung | Một thẻ, các hàng ngăn bằng kẻ mảnh |
| 7 | **Lời nhắc là bong bóng, không phải chữ tĩnh.** Câu hướng dẫn chỉ cần đọc một lần thì Cu Tít nói trong bong bóng, đóng được. | "Mỗi ngày một chặng ngắn…" nằm mãi ở đầu màn Học | Bong bóng khi vào app, bấm "Đã hiểu" là đóng |
| 8 | **Một thứ chỉ hiện một lần mỗi màn.** | Chuỗi ngày ở góc và lại ở lưới; hai ảnh đại diện khác nhau | Mỗi số liệu, ảnh, lối vào một chỗ |
| 9 | **Danh sách lối vào là hàng, không phải đám nút.** Hàng cao ít nhất 48 px: biểu tượng, nhãn, mũi tên. | Năm nút viên thuốc dài ngắn khác nhau | Năm hàng thẳng mép trái |
| 10 | **Màn không có khoảng chết và không bị che.** Chừa khoảng cho đồng hồ, tai thỏ và thanh dưới bằng `env(safe-area-inset-*)`. | Đồng hồ đè lên tiêu đề; nửa màn trống không có lý do | Nội dung bắt đầu ngay dưới vùng an toàn |

Vẫn giữ: vùng chạm từ 44 px, hai mục chạm cách nhau từ 8 px, khoảng cách theo lưới 4/8, chữ phụ đủ tương phản 4.5:1.

## Khung mẫu cho từng loại màn

| Loại màn | Thứ tự từ trên xuống |
|---|---|
| **Tab chính** (Học, Luyện tập, Bạn bè) | Tiêu đề, nội dung chính, nút chính, phần phụ |
| **Hồ sơ** | Ảnh + tên + Sửa hồ sơ, số liệu 2×2, lời mời (chỉ khách), danh sách lối vào |
| **Danh sách** (Tin nhắn, Cài đặt) | Tiêu đề + nút biểu tượng, ô tìm nếu cần, các hàng |
| **Chi tiết hoặc biểu mẫu** | Quay lại + tiêu đề, nội dung, nút chính ở đáy |
| **Trạng thái rỗng** | Cu Tít, một câu, một nút |

## Giữ chất Cu Tít mà không rối

- Chất riêng nằm ở nền giấy ấm, phông Baloo 2, viền sticker và nhân vật.
- Mỗi màn chỉ một chỗ trang trí nổi bật: một nhân vật, hoặc một con dấu, hoặc một dải giấy.
- Trang trí không chứa chữ lặp lại tiêu đề.

## Soát nhanh trước khi đưa ảnh duyệt

Chụp 390×844 cho cả khách lẫn tài khoản, rồi trả lời:

1. Che tiêu đề đi, còn tiêu đề nào nói lại điều tương tự không?
2. Nheo mắt thấy mấy nút đậm? Nhiều hơn một là sai.
3. Không cuộn, đã thấy thứ người dùng vào đây để xem chưa?
4. Có nút, chữ hay ảnh nào đứng một mình không thuộc khối nào không?
5. Có viền nằm trong viền không?
6. Có câu nào người quen dùng không cần đọc lại không? Chuyển nó vào bong bóng.
7. Ở 320 px và chữ 130% có cắt chữ, tràn ngang không?

## Nguồn tham khảo

- Apple, HIG Layout: căn chỉnh để thể hiện thứ bậc, tôn trọng vùng an toàn. https://developer.apple.com/design/human-interface-guidelines/layout
- Apple, WWDC17 Essential Design Principles / tiêu đề lớn chỉ hợp vài loại màn. https://developer.apple.com/videos/play/wwdc2017/810
- UXPin và Eleken, màn hồ sơ: khối danh tính trên cùng, phần phụ ở dưới. https://www.uxpin.com/studio/blog/profile-page-ui-design/ · https://eleken.co/blog-posts/profile-page-design
- Duolingo, thiết kế lại các tab chính: thẻ phẳng hơn, bớt rối. https://blog.duolingo.com/core-tabs-redesign

Mười quy tắc trên là lựa chọn của dự án, rút từ các nguồn này và từ góp ý của chủ dự án. Chúng không phải trích nguyên văn chuẩn của Apple hay Google.
