# 29/12/2026 — App React Native: làm tới đâu, còn gì, bước kế

Đọc tệp này trước nếu nhận tiếp việc app React Native. Mọi thứ đã làm đều nằm trên GitHub, không có phần nào chỉ ở máy.

## Đang ở đâu

- Đầu nhánh gom đủ mọi phần: `claude/rn-am-hieu-ung-20261229` (PR #525). Gồm main tới #515, #511, #513, #519, #521, #539,
  #544, #545.
- Chồng PR: #413 (vào main) ← #511 ← #513 ← #519 ← #525. Các nhánh dưới chưa có phần của nhánh trên.
- Web riêng: PR #541 (gộp tiến độ không làm tụt số bài, không cộng XP hai lần) vào thẳng main, kiểm thử đạt hết.

## Đã xong

- Học, ôn, đọc đoạn, chính tả, nói, luyện thanh theo như web; đề và lời giải theo tiếng Việt hoặc tiếng Anh.
- Bài học tính Thi đua XP và Chăm chỉ; có âm và rung khi trả lời, khi xong bài.
- Học thử rồi đăng nhập thì hỏi gộp hay thay tiến độ, như web.
- Gửi góp ý kèm ảnh, video (Android); gợi ý kết bạn; báo rõ khi chưa nhắn tin được.
- Cài đè lên app cũ giữ được dữ liệu (9 tình huống trên máy ảo).

## Bước kế

1. Chờ #525 đạt đủ kiểm thử. Màn `53-chat-nhom` từng hỏng một lần chưa rõ nguyên nhân; hỏng lại thì tìm dòng `Đang hiện:` trong log.
2. Đưa đầu #525 vào #519, #513, #511 rồi vào nhánh #413 (tua tới, không ép đẩy). Kiểm trước là không ai đang sửa nhánh đó.
3. Hỏi chủ dự án trước khi gộp #413 và #541 vào main: gộp là tự phát hành web và APK hiện tại.
4. Phát hành bản React Native là bước riêng, chạy tay theo `docs/van-hanh/PHAT-HANH-RN.md`.

## Còn thiếu và lưu ý

- #547 (nhánh `dot/`) cất riêng tiến độ của khách thay vì gộp như web; chưa đưa vào, cần chủ dự án chọn hướng.
- Gửi góp ý từ iPhone chưa được: máy chủ chỉ nhận `android` và `web`, phải sửa hợp đồng rồi cập nhật máy chủ.
- Màn Bạn bè đang được thiết kế lại ở việc khác; web xong thì app phải làm theo.
- Chưa thử trên điện thoại thật; đăng nhập Google và thông báo đẩy chưa thử với máy chủ thật; chưa có tài khoản Apple.
- Tài khoản đã bị tụt số bài từ trước #541 không tự khôi phục được.
