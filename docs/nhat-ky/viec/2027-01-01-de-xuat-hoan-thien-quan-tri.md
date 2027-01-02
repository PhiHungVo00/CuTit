# Đề xuất hoàn thiện trang quản trị (01/01/2027)

Phiên Claude, luồng "Hoàn thiện trang quản trị dễ dùng". Chỉ nghiên cứu, **không sửa mã**.

## Cách kiểm

`main` tại deb22c72, build đủ, Gateway (PGlite tạm) và bản build `apps/admin` trên máy ảo; chụp 14 màn của chủ app ở 1366px và 390px. Dữ liệu thử, không đụng máy chủ thử. Đọc lại đợt sửa 30/12 (PR 600) để không đề xuất trùng.

## Đề xuất (chờ chủ dự án chọn)

Trước 20/01:

| Mục | Việc | Cỡ | Đổi máy chủ |
|---|---|---|---|
| A | Màn Tổng quan "việc cần làm" và số đếm trên menu (góp ý, báo cáo chat, chờ duyệt) | Vừa | Dự kiến không |
| B | Bật/tắt và giới hạn: chia thẻ, ô tìm, công tắc khóa thu gọn, nút Lưu dính | Vừa | Không |
| C | Nhật ký: hiện tên người làm và đối tượng, lọc theo người | Vừa | Có |
| D | Thu gọn khối tiêu đề và thanh hướng dẫn đầu mỗi màn | Nhỏ | Không |
| E | Công tắc tạm đóng đăng ký tài khoản mới khi bị spam | Nhỏ | Có |

Sau 20/01: tạo tiếng đọc còn thiếu hàng loạt; đổi tên hoặc giải tán nhóm bị báo cáo; xu hướng theo ngày ở màn Số liệu; lọc hàng chờ nghe duyệt.

Bảng `docs/qa/quan-tri-phu-tinh-nang.md` (30/12) đã cũ ở mục báo cáo hồ sơ/nhóm/cuộc gọi (PR 583 đã làm).

## Chưa kiểm

Vai trò biên tập, duyệt, hỗ trợ; sự kiện nhóm (cờ build tắt); điện thoại thật; máy chủ thử.
