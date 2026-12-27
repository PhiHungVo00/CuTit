# Ảnh so sánh React Native và web

Ngày 27/12/2026 · Phiên Codex · Issue #412 / PR #413

Thêm ảnh 45–59 trong `apps/mobile/scripts/emulator-smoke.mjs`. Mỗi ảnh báo kết quả riêng. Thẻ ôn được tạo bằng thao tác lưu từ phương ngữ. Hộp thư dùng hai tài khoản thử trên Gateway PGlite ở cổng 4030, với một chat riêng và một nhóm có tin mẫu. Ảnh 28 đã lưu màn thao tác xóa tài khoản, còn ảnh 48 mở trang hướng dẫn công khai từ màn đó.

## Đối chiếu với workflow chụp web

Điền các route cách nhau bằng dấu phẩy vào input `routes` của `.github/workflows/chup-man-hinh.yml`. Chạy một lượt cho mỗi giá trị `language`.

| Ảnh app | `routes` trên web | `language` | Thao tác hoặc dữ liệu cần để khớp ảnh |
|---|---|---|---|
| `45-hoc-them.png` | `/` | `vi` | Bấm **Thêm** trên lộ trình. |
| `46-muc-tieu-nhac-hoc.png` | `/#ct-reminder` | `vi` | Cuộn đến mục tiêu và nhắc học. |
| `47-camera-tu-vung.png` | `/hoi-thoai` | `vi` | Bấm **Học từ trong ảnh** để mở Camera từ vựng. |
| `48-xoa-tai-khoan-huong-dan.png` | `/xoa-tai-khoan` | `vi` | Trang hướng dẫn công khai. |
| `49-bai-hoc-cau-dau.png` | `/bai-hoc/u0al1` | `vi` | Qua thẻ dạy chữ để tới câu chọn đáp án đầu tiên. |
| `50-on-tap-co-the.png` | `/on-tap` | `vi` | Lưu một từ ở `/phuong-ngu`, rồi bắt đầu ôn thẻ đến hạn. |
| `51-hop-thu.png` | `/tin-nhan` | `vi` | Đăng nhập tài khoản thử đủ điều kiện chat và có hai hội thoại. |
| `52-chat-ban-be.png` | `/tin-nhan/<id-chat-rieng>` | `vi` | Dùng ID cuộc trò chuyện riêng trên Gateway của lượt chụp web. |
| `53-chat-nhom.png` | `/tin-nhan/<id-chat-nhom>` | `vi` | Dùng ID nhóm trên Gateway của lượt chụp web. |
| `54-en-hoc.png` | `/` | `en` | |
| `55-en-luyen-tap.png` | `/luyen-tap-chung` | `en` | |
| `56-en-cu-tit.png` | `/hoi-thoai` | `en` | |
| `57-en-ban-be.png` | `/ban-be` | `en` | |
| `58-en-ho-so.png` | `/ho-so` | `en` | |
| `59-en-cai-dat.png` | `/cai-dat` | `en` | |

Input `routes` chỉ mở URL. Các trạng thái cần bấm hoặc có dữ liệu phải được chuẩn bị thêm trong lượt chụp web. Riêng 51–53 cần bật chat ở bản build web và Gateway, tạo dữ liệu thử và đăng nhập trên cùng Gateway. ID của lượt Android thuộc cơ sở dữ liệu tạm riêng.

## Kiểm tra

- `node --check` đạt cho cả ba tệp `apps/mobile/scripts/*.mjs`. `git diff --check` đạt.
- Gateway PGlite cục bộ trả về hai hội thoại thử và có tin nhắn mẫu trong từng hội thoại.
- Chụp được 15/15 ảnh mới qua các lượt thử trên AVD `BeCuTit_Pixel_API35` chạy ở chế độ chỉ đọc, dùng APK debug có sẵn. Lượt thử cục bộ chạy bản sao script với điều kiện Windows và tập bước chọn lọc. APK cục bộ dùng nhãn cũ cho mục tiêu và nhắc học nên selector nhận cả hai cách ghi.
- Workflow Android giữ timeout 25 phút cho bước smoke. Chưa chạy trọn bộ trên runner CI.
