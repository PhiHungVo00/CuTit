# Trang quản trị: phân cấp lại menu và dễ dùng hơn

Chủ dự án (01/01/2027): "nhiều phần quá phân tùm lum làm người quản trị bị rối"; "làm mấy tính năng hiện có trong đó dễ dùng hơn nữa"; "phân cấp lồng ghép lại sao cho hợp lí, phân tích kỹ". Codex viết mã. Xong trước 20/01.

## Nguyên tắc chia

1. Cấp 1 là **việc người quản trị muốn làm**, không phải loại dữ liệu.
2. Trong "Bài học", thẻ đi theo đúng thứ tự công việc: Soạn → Duyệt → Phát hành.
3. Việc hằng ngày nằm trước, việc hiếm (nhân viên, nhật ký, việc nền) nằm sâu nhất.
4. Tối đa 2 cấp trên menu (mục → thẻ). Cấp 3 là nút lọc ngay trong trang.
5. Không bỏ tính năng nào. Quyền theo vai trò giữ nguyên; mục không còn thẻ nào thì ẩn.

## Cây mới

| Mục (cấp 1) | Thẻ (cấp 2) | Trong trang (cấp 3) | Màn cũ gộp vào | Vai trò |
|---|---|---|---|---|
| Tổng quan | Việc cần làm | thẻ số bấm được | mới | mọi vai trò, chỉ hiện việc được quyền |
| | Số liệu | Người học · AI · Bạn bè & chat · Hệ thống | Số liệu | chủ app |
| Bài học | Soạn | Lộ trình · Kho học liệu; nút "Nhập/xuất tệp" | Chủ đề & bài học, Kho nội dung, Nhập/xuất | chủ app, biên tập, duyệt |
| | Duyệt | Nội dung · Tiếng đọc chờ nghe · Tiếng còn thiếu | Chờ duyệt, Tiếng đọc | soạn/duyệt như hiện nay |
| | Phát hành | Sắp phát hành · Lịch sử | Phát hành nội dung | như hiện nay |
| Cần xử lý | Góp ý | lọc trạng thái, loại | Góp ý bài học | chủ app, hỗ trợ |
| | Báo cáo vi phạm | lọc trạng thái, đối tượng | Báo cáo chat | chủ app |
| Người học | Tài khoản | | Tài khoản | chủ app, hỗ trợ |
| | Thông báo | | Thông báo hàng loạt | chủ app |
| | Sự kiện nhóm | (khi cờ bật) | Sự kiện | như hiện nay |
| Hệ thống | Tính năng & giới hạn | AI · Bạn bè & chat · Gọi · Tài khoản & thư | Bật/tắt (phần công tắc, hạn mức) | chủ app |
| | Bảo trì & cập nhật | Bảo trì · Ép cập nhật · Dịch vụ đã cấu hình | Bật/tắt (phần còn lại) | chủ app |
| | Nhân viên | | Nhân viên | chủ app |
| | Lịch sử | Nhật ký · Việc nền | Nhật ký, Việc nền | chủ app |

Màn hình rộng: menu trái mở các thẻ con của mục đang chọn. Điện thoại: cùng cây trong ngăn kéo. Địa chỉ trang ghi mục và thẻ (`#bai-hoc/duyet`) để tải lại vẫn đúng chỗ.

## Dễ dùng hơn trong từng màn

- Tổng quan: góp ý mở, báo cáo mở, nội dung và tiếng chờ duyệt, đã duyệt chưa phát hành, việc nhập lỗi, sức khỏe máy chủ. Số đếm đỏ trên menu.
- Đầu mỗi màn: một dòng tiêu đề, bỏ khối minh họa cao; hướng dẫn thành nút nhỏ.
- Tính năng & giới hạn: ô tìm; hạn mức đặt cạnh công tắc liên quan; công tắc khóa gom xuống cuối, thu gọn; nút "Lưu N thay đổi" dính đáy.
- Nhật ký: tên đăng nhập người làm, tên đối tượng, lọc theo người (đổi contract và Gateway; Gateway cũ thì ẩn phần mới).
- Công tắc tạm đóng đăng ký tài khoản mật khẩu mới (contract → Gateway → quản trị → test; app báo rõ khi đang đóng).
- Rà từng màn còn lại: nút chính dễ thấy, lọc gọn một hàng, chữ kỹ thuật (Gateway, TOTP, STT/TTS, TURN, build) đổi sang lời thường, màn trống nói bước tiếp theo.

## Xong là khi

Đủ mọi thao tác cũ; vitest và e2e trang quản trị xanh; ảnh trước/sau ở 1366px và 390px; thử vai trò biên tập, duyệt, hỗ trợ; hướng dẫn quản trị (`AdminGuide`) theo menu mới.

Chưa làm đợt này: tạo tiếng hàng loạt, đổi tên/giải tán nhóm bị báo cáo, xu hướng số liệu.
