# Hướng dẫn quản trị các thao tác mới (#675)

Ảnh được chụp tự động bằng `apps/admin/e2e/huong-dan-675.spec.ts` khi đặt `E2E_HUONG_DAN=1` và `E2E_SHOTS=<thư mục>`; toàn bộ dữ liệu trong ảnh là dữ liệu giả.

## 1. Tạo và xóa tài khoản người học

- ![hd675-tai-khoan-1-nut-tao.png](hd675-tai-khoan-1-nut-tao.png) — Mở **Người học → Tài khoản**, rồi bấm **Tạo tài khoản người học** (1).
- ![hd675-tai-khoan-2-form-tao.png](hd675-tai-khoan-2-form-tao.png) — Nhập tên đăng nhập (1), mật khẩu ban đầu (2), rồi bấm **Tạo tài khoản người học** (3).
- ![hd675-tai-khoan-3-ma-du-phong.png](hd675-tai-khoan-3-ma-du-phong.png) — Sao chép mã dự phòng chỉ hiện một lần (1) để gửi riêng cho người học, rồi bấm đóng (2).
- ![hd675-tai-khoan-4-nut-xoa.png](hd675-tai-khoan-4-nut-xoa.png) — Tìm và mở chi tiết tài khoản cần xóa, rồi bấm **Xóa tài khoản người học** (1).
- ![hd675-tai-khoan-5-xac-nhan-xoa.png](hd675-tai-khoan-5-xac-nhan-xoa.png) — Nhập mã TOTP 6 số mới (1), rồi bấm **Xóa tài khoản vĩnh viễn** (2) hoặc **Hủy** (3).

## 2. Nhóm chat (danh sách, đổi tên, xóa)

- ![hd675-nhom-chat-1-danh-sach.png](hd675-nhom-chat-1-danh-sach.png) — Mở **Người học → Nhóm chat** để xem từng nhóm (1) cùng hai nút **Đổi tên nhóm** (2) và **Xóa nhóm** (3).
- ![hd675-nhom-chat-2-doi-ten.png](hd675-nhom-chat-2-doi-ten.png) — Nhập tên nhóm mới (1), rồi bấm **Lưu tên nhóm** (2) hoặc **Hủy** (3).
- ![hd675-nhom-chat-3-xac-nhan-xoa.png](hd675-nhom-chat-3-xac-nhan-xoa.png) — Trong hộp thoại xác nhận xóa nhóm, bấm **Xóa nhóm** (1) hoặc **Hủy** (2).

## 3. Chỉnh hạn mức trong Cài đặt

- ![hd675-han-muc-1-chinh-o-nhap.png](hd675-han-muc-1-chinh-o-nhap.png) — Mở **Hệ thống → Tính năng & giới hạn**, rồi nhập mức mới nhỏ hơn mức tối đa của máy chủ vào ô hạn mức (1).
- ![hd675-han-muc-2-luu-thay-doi.png](hd675-han-muc-2-luu-thay-doi.png) — Ở thanh lưu phía dưới, bấm **Hoàn tác** (1) để bỏ nháp hoặc bấm **Lưu 1 thay đổi** (2) để sang bước xác nhận.
- ![hd675-han-muc-3-xac-nhan-luu.png](hd675-han-muc-3-xac-nhan-luu.png) — Kiểm tra lại dòng thay đổi (1), rồi bấm **Xác nhận lưu** (2) hoặc **Hủy** (3).

## 4. Xóa nhân viên

- ![hd675-nhan-vien-1-nut-xoa.png](hd675-nhan-vien-1-nut-xoa.png) — Mở **Hệ thống → Nhân viên**, tìm dòng nhân viên cần xóa (1) rồi bấm **Xóa** (2).
- ![hd675-nhan-vien-2-xac-nhan-xoa.png](hd675-nhan-vien-2-xac-nhan-xoa.png) — Nhập mã TOTP 6 số mới (1), rồi bấm **Xóa tài khoản nhân viên** (2) hoặc **Hủy** (3).

## 5. Xóa góp ý

- ![hd675-gop-y-1-nut-xoa.png](hd675-gop-y-1-nut-xoa.png) — Mở **Cần xử lý → Góp ý**, chọn một góp ý để mở chi tiết rồi bấm **Xóa góp ý** (1).
- ![hd675-gop-y-2-xac-nhan-xoa.png](hd675-gop-y-2-xac-nhan-xoa.png) — Trong hộp thoại xác nhận, bấm **Xóa góp ý** (1) để xóa vĩnh viễn góp ý kèm tệp đính kèm hoặc bấm **Hủy** (2).

## 6. Xóa thông báo nháp

- ![hd675-thong-bao-1-nut-xoa-nhap.png](hd675-thong-bao-1-nut-xoa-nhap.png) — Mở **Người học → Thông báo**, tìm bản nháp trong danh sách (1) rồi bấm **Xóa bản nháp** (2).
- ![hd675-thong-bao-2-xac-nhan-xoa.png](hd675-thong-bao-2-xac-nhan-xoa.png) — Trong hộp thoại xác nhận, bấm **Xóa bản nháp** (1) để xóa vĩnh viễn hoặc bấm **Đóng** (2).

## 7. Xóa chương chưa phát hành

- ![hd675-chuong-1-tao-chuong-nhap.png](hd675-chuong-1-tao-chuong-nhap.png) — Ở **Bài học → Soạn → Kho học liệu**, chọn **Chủ đề** (1), nhập tiêu đề tiếng Việt (2) rồi bấm **Tạo bản nháp** (3).
- ![hd675-chuong-2-nut-xoa-chuong.png](hd675-chuong-2-nut-xoa-chuong.png) — Chuyển sang **Lộ trình**, chọn chương chưa xếp thứ tự (1) rồi bấm **Xóa hẳn chương** (2).
- ![hd675-chuong-3-xac-nhan-xoa.png](hd675-chuong-3-xac-nhan-xoa.png) — Trong hộp thoại xác nhận, bấm **Xác nhận xóa hẳn chương** (1) hoặc **Hủy** (2).

## 8. Dùng lại mục đã ngừng

- ![hd675-dung-lai-1-ngung-dung.png](hd675-dung-lai-1-ngung-dung.png) — Mở một mục đã phát hành trong **Kho học liệu**, rồi bấm **Ngừng dùng** (1) để đánh dấu ngừng dùng.
- ![hd675-dung-lai-2-nut-dung-lai.png](hd675-dung-lai-2-nut-dung-lai.png) — Khi mục hiển thị nhãn **Đã ngừng dùng** (1), bấm **Dùng lại** (2).
- ![hd675-dung-lai-3-xac-nhan-dung-lai.png](hd675-dung-lai-3-xac-nhan-dung-lai.png) — Trong hộp thoại xác nhận, bấm **Xác nhận dùng lại** (1) hoặc **Hủy** (2).
