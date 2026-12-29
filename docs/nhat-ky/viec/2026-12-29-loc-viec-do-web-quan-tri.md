# 29/12/2026 · Lọc việc dở của web, quản trị, landing và Gateway

- **Phiên:** Claude (kênh đồ-án-mobile). Mốc so sánh: `main@71f08a29`.
- **Phạm vi:** PR, issue và nhánh cũ của web, trang quản trị, landing, Gateway. App React Native (#413, #511, #513, #519, #521, #525) và năm PR của Dots (#493, #501, #505, #507, #509, gộp thử ở #515) do phiên khác làm.

## Đã làm trong đợt này

Chủ dự án đồng ý gộp cả sáu PR và phát hành ngày 29/12. #517, #523, #527, #529 đã vào main (`c7cffa6b`) và phát hành ở bản 1.0.79; #530 và PR này chỉ có tài liệu nên gộp sau.

| PR | Việc | Lưu ý sau khi gộp |
|---|---|---|
| #517 | Thử thách 1-1 và Sự kiện nhóm dễ nhìn hơn trên điện thoại, thêm kiểm thử tự động cho hai phần này (thay #218) | Chủ dự án đã xem ảnh trước khi gộp |
| #523 | Đọc nội dung bằng VieNeu miễn phí khi đặt `local` (thay #379) | Cập nhật máy chủ mới có tác dụng |
| #527 | Việc nền gửi thông báo không gọi cơ sở dữ liệu khi đang tắt, để Neon được ngủ | Cập nhật máy chủ mới có tác dụng |
| #530 | Báo cáo thiết kế kỹ thuật 3.1 (thay #337) | Chỉ tài liệu |
| #529 | Ba API cuối của Gateway hết trả dữ liệu mẫu | Cập nhật máy chủ mới có tác dụng |

**Landing page:** không còn việc dở. Đã chụp trang chủ (vi, en) và trang tải APK ở 390 và 1366 px, không thấy tràn chữ hay hình hỏng. Ảnh cũ trong `apps/landing/public/img/anh-chup/` không còn trang nào dùng, xóa khi tiện. Nút tải bản React Native chờ #413.

PR này gom tài liệu nằm lẻ ở #374, #391, #449 và nhánh âm thanh cũ.

## Đề nghị đóng (chờ chủ dự án đồng ý)

- **PR:** #218 (đã có #517), #227 (main đã có bản tốt hơn từ #229), #379 (đã có #523), #374, #391, #449 (tài liệu gom vào PR này), #337 (đã có #530), #252 (chỉ để thử trên Android 15, không bao giờ gộp).
- **Issue đã xong nhưng còn mở:** #494, #490, #477, #476, #473, #472, #457, #456, #450, #446, #445, #415, #411, #382, #381.
- **Nhánh nháp:** `claude/anh-truoc-su-kien-20261229` (chỉ để chụp ảnh màn hình).
- Giữ lại các nhánh chỉ có ảnh (`claude/anh-goi-truc-tiep`, `claude/project-thread-ptpuzp`, `claude/project-thread-o271dm`) vì PR cũ còn dẫn ảnh từ đó.

## Còn chờ người

- **#119** bộ cài máy chủ Azure: phải thử trên máy ảo thật.
- **Cập nhật máy chủ (Gateway):** làm bằng tay, chưa làm; #523, #527, #529 chỉ có tác dụng sau bước này.
- **#537** quản trị theo kịp web và app: chờ chủ dự án xem ảnh.
- **Đổi chữ cho câu khó đọc:** `docs/qa/am-thanh/de-xuat-doi-chu.md`, chủ dự án duyệt nội dung.
- **Đường cao độ mẫu ở trang Phát âm:** cần giọng thu của người bản xứ.
- **Người học tự báo cáo hồ sơ, nhóm, cuộc gọi:** Gateway có sẵn, web chưa có nút. Đây là chức năng mới nên cần chủ dự án duyệt giao diện.

## Cách kiểm lại

- Danh sách PR và issue: `gh api 'repos/PhiHungVo00/CuTit/pulls?state=open&per_page=100'`.
- Báo cáo 3.1: ở nhánh của #530 chạy `python3 tools/tai-lieu-tdd/kiem_bao_cao.py`.

## Lưu ý

Máy của phiên này không cài được npm nên không chạy kiểm thử tại chỗ, mọi kết quả lấy từ CI. Không đụng máy chủ hay dữ liệu thật.
