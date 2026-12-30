# Đi thử app như người mới (30/12/2026)

**Phiên:** luồng "đi thử app như người mới" (Claude), Codex Business (gpt-6.2-sol, medium, không sandbox) rà ảnh và mã.
**Phạm vi:** chỉ báo cáo và đề xuất, chưa sửa mã. Không đụng màn thông tin nhóm (luồng khác).

## Đã làm
- Bản web build từ `main` 0c2c18e1, Gateway trên máy (PGlite trong RAM), khung 412×915, tiếng Việt.
- Đi: mở app lần đầu, học thử, đăng ký, mã dự phòng, hướng dẫn 6 bước, bài đầu, các tab, Cu Tít chat/gọi, đặt tên, kết bạn hai tài khoản, hồ sơ, cài đặt, trợ giúp.

## Chỗ khó dùng và đề xuất
| # | Chỗ khó | Đề xuất |
|---|---|---|
| 1 | "Học thử" mở hướng dẫn 6 bước, không vào bài | Vào thẳng bài đầu; hướng dẫn để ở nút "Xem hướng dẫn" |
| 2 | Đăng ký xong bị đưa về Hồ sơ toàn số 0 | Đưa về bài học (hoặc nơi đang làm dở) |
| 3 | Kết bạn đòi hai tên ở hai nơi (tên hiển thị, rồi @tên); thiếu bước chỉ biết khi bấm lưu | Một màn hỏi cả hai ngay trong "Thêm bạn" |
| 4 | Lối vào Hướng dẫn: Hồ sơ → cuộn hết trang → Trợ giúp → Hướng dẫn (hoặc bánh răng → Cài đặt) | Nút "?" ở đầu màn Học, mở thẳng sổ tay |
| 5 | Xếp lớp giấu trong "Thêm" cuối bản đồ | Dòng "Đã biết chút tiếng Việt? Xếp lớp" dưới nút bài đầu |
| 6 | Bỏ qua câu nói, cuối bài mới biết bài chưa xong | Báo ngay tại nút bỏ qua, có lựa chọn tắt bài nói |
| 7 | Vừa đăng ký xong, màn mã dự phòng có tiêu đề "Đăng nhập" | Đổi thành "Đã tạo tài khoản" |

Với người mới, "Học thử" và "Xem hướng dẫn" hiện mở cùng một hướng dẫn. Đề xuất 1 đổi hành vi thẻ chào; đề xuất 4 và 5 thêm nút/dòng vào màn Học (giữ bản đồ, khóa nhẹ): cần chủ dự án duyệt trước khi làm.

## Tài khoản thử
Chỉ trong CSDL RAM của Gateway trên máy, đã mất khi tắt Gateway: `thu_nguoimoi01/02/03/05/07`, `thu_banthu04/06/08` và các phiên khách. Mật khẩu ngẫu nhiên, không lưu. Không tạo gì trên máy chủ thử. Có dùng 1 lượt chat AI thật (khóa Gemini trên máy).

## Chưa kiểm
Điện thoại và micro/camera thật, app Android, app React Native, tiếng Anh, màn hẹp 320px, cuộc gọi thật với Cu Tít, đăng nhập Google, nhắn tin và gọi giữa bạn bè (bản build trên máy không bật cờ chat). Thi đua đang tắt ở bản build trên máy nên không đánh giá.
