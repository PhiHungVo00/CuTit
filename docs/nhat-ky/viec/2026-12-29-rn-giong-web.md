# 29/12/2026 · App React Native: đưa các màn về giống web (#520)

- **Phiên:** Claude (kênh đồ-án-mobile). Chủ dự án giao dev tiếp phần dở; màn app giống web thì tự so, tự duyệt. Nhánh `claude/rn-giong-web-20261229`, PR #521 vào `claude/rn-hoan-thien-20261229`, không vào `main`.
- **Phạm vi:** chỉ màn, kiểu và chữ ở `apps/mobile`. Không đổi web cho khớp app.
- **Cách so:** workflow `so-man-hinh-rn.yml` dựng web và APK debug từ cùng commit, cùng Gateway thử, cùng tài khoản thử, rồi in ảnh hai bên ra log (`ANH <tên> <base64>`). Chữ tiếng Việt của app được so tự động với chữ trên web; phần không chụp được thì đọc mã hai bên.

## Đã sửa

| Chỗ | Trước | Giờ, như web |
|---|---|---|
| Lần mở đầu | Bong bóng, rồi màn chào, rồi hướng dẫn | Màn chào, hướng dẫn tô sáng từng mục, rồi bong bóng; từ lần mở sau nhắc một lần mỗi ngày |
| Trang Học | Bấm bài còn khóa không có hộp giải thích, không tự cuộn tới bài đang học | Hộp "học sớm", bảng chọn chương, tự cuộn tới bài đang học |
| Mục tiêu và nhắc học | Trang riêng | Bảng nổi trên lộ trình, nút quay lại về bảng Thêm |
| Báo trạng thái | Thiếu | Dải mất mạng, dải đăng xuất / gộp / xóa tài khoản, hộp tài khoản bị khóa, màn "có lỗi, thử lại" |
| Hộp hỏi trên Android | Hộp của hệ điều hành | Hộp trong app theo kiểu web (iOS vẫn dùng hộp hệ thống) |
| Đăng nhập | Ở lại thẻ phiên | Xong thì về Hồ sơ; mã khôi phục hiện riêng |
| Tin nhắn | Còn cổng hỏi tuổi cũ | Bỏ như web |
| Chữ | Câu lỗi, câu báo khi gọi, nhập vai, ghi âm, tên giọng đọc viết riêng | Dùng đúng câu của web |

## Khác web có chủ ý

- iOS dùng hộp thoại hệ thống, chụp ảnh dùng app camera của máy, quyền micro và camera có nút mở Cài đặt của máy.
- Diều giấy ở màn tổng kết chỉ bay vào, không có cảnh mặt trời mọc.
- Lỗi phát tiếng hiện thành hộp báo thay vì dòng chữ trong trang.
- Các mục "Debug QA" ở Hồ sơ chỉ có ở bản debug.
