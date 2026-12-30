# Kiểm thử các tính năng chưa thử (30/12/2026)

**Phiên:** Claude, luồng "Kiểm thử hết tính năng còn lại". **Mã kiểm:** `main` 0c2c18e1. **Không sửa mã app.** Chỉ dùng Gateway trên máy (PGlite trong RAM) và máy ảo trên GitHub Actions, không đụng máy chủ thử.

Giao Codex bị chế độ tự động chặn ("Undermining Oversight") khi chạy `codex exec -s danger-full-access`, nên phiên tự kiểm.

## Đạt

| Tính năng | Kiểm ở đâu |
|---|---|
| Web: bộ e2e đầy đủ, cờ bật | CI trên main (run 52713029524) |
| Web: chat, hàng đợi ngoại tuyến, nhóm, lời mời, báo cáo, chặn, gọi thoại 2 và 3 người, Thi đua, thử thách 1–1 | Chạy lại trên máy: 18 đạt, 1 bỏ qua (ca đối chứng cờ tắt) |
| Web: gọi video hai người (hình, tiếng hai chiều, tắt/bật camera và tiếng, gác máy, gọi lại), gửi ảnh hai chiều, tệp ảnh hỏng, người bị chặn gọi không được | Spec tạm trên máy, camera/micro giả, đã xem ảnh chụp |
| Quản trị: vai trò biên tập, duyệt, hỗ trợ (menu + gọi thẳng 42 đường API, trả đúng 403 hoặc cho phép) | Spec tạm trên máy |
| Quản trị: nhập tệp rỗng, hỏng, sai đuôi, sai cấu trúc, rác XLSX/ZIP, quá 1.000 mục, quá 20 MB: đều báo lỗi, không 500; đang kiểm tệp thì khóa ô chọn tệp | Spec tạm trên máy |
| Âm thanh: 13 gói, 3 miền, mọi tệp tải được và có nội dung WAV | Bản giọng cũ ở `~/.becutit/am-thanh` trên Gateway cục bộ |
| App React Native Android: Jest 719 ca; mở được các màn (63+ ảnh, gồm chat bạn, chat nhóm, Thi đua, chuỗi/XP, sự kiện nhóm); gọi thoại app↔web có tiếng hai chiều | GitHub run 52717964471 |
| App React Native iOS: đăng ký/đăng nhập, tệp ảnh và tin thoại, xử lý âm thanh/khung hình | GitHub run 52717973518 |

## Lỗi và chỗ thiếu

- Web không có chỗ bỏ chặn: #608 (cần duyệt).
- Quản trị: lỗi 429 thường bị ghi "Sai quá nhiều lần. Chờ 15 phút": ghi ở #602.
- Đã biết (#602, PR #597): từ trùng và chữ 5.000 ký tự vẫn qua bước xem trước. Tệp không có mục nào chỉ báo "Chưa chọn mục nào để lưu".

## Chưa thử được

- Máy thật: micro/loa thật, gọi giữa hai mạng khác nhau (TURN), thông báo đẩy, đăng nhập Google.
- Nghe chất lượng giọng; phát giọng trong app khi đổi miền; bản nội dung 17 đang phát trên máy chủ.
- App React Native: thao tác báo cáo, chặn, Thi đua (mới mở màn), nhắn tin qua lại trong smoke không kiểm sâu; phần giống web #583 (PR #591) chưa vào main.
- iOS: chat, gọi, Thi đua.
- Quản trị: mở khóa chat bằng giao diện (chỉ có test Gateway); phân quyền sự kiện nhóm (bản thử này tắt cờ).
