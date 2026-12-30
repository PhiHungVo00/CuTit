# 29/12/2026 — App React Native: làm tới đâu, còn gì, bước kế

Đọc tệp này trước nếu nhận tiếp việc app React Native. Mọi thứ đã làm đều nằm trên GitHub, không có phần nào chỉ ở máy.

## Đang ở đâu

- Nhánh gom đủ mọi phần: `claude/rn-hoan-thien-20261229` (PR #511), gồm main tới #537 và các PR #513, #519, #521, #525, #539, #544,
  #545, #550. PR mới cho app thì xếp vào nhánh này.
- Nhánh của #413 đang ở `dcec49cd`, mốc đã đạt đủ kiểm thử: hai máy giả lập, cài đè, Jest, E2E web.
- Web riêng: PR #541 (gộp tiến độ không làm tụt số bài, không cộng XP hai lần) vào thẳng main, kiểm thử đạt hết.

## Đã xong

- Học, ôn, đọc đoạn, chính tả, nói, luyện thanh theo như web; đề và lời giải theo tiếng Việt hoặc tiếng Anh.
- Bài học tính Thi đua XP và Chăm chỉ; có âm và rung khi trả lời, khi xong bài.
- Học thử rồi đăng nhập thì hỏi gộp hay thay tiến độ, như web.
- Gửi góp ý kèm ảnh, video (Android); gợi ý kết bạn; báo rõ khi chưa nhắn tin được.
- Cài đè lên app cũ giữ được dữ liệu (9 tình huống trên máy ảo).

## Bước kế

1. Chờ #511 đạt đủ kiểm thử rồi đưa vào nhánh của #413 (tua tới, không ép đẩy). `53-chat-nhom` từng hỏng một lần ở `1d6b08b0`,
   các lượt sau đều đạt, chưa rõ nguyên nhân; hỏng lại thì tìm dòng `Đang hiện:` trong log.
2. Hỏi chủ dự án trước khi gộp #413 và #541 vào main: gộp là tự phát hành web và APK hiện tại.
3. Nhận #554 (lời nhắc đổi ảnh, tên) và #557 (màn Bạn bè kiểu mới) sau khi chủ dự án duyệt bản web #551, #555.
4. Phát hành bản React Native là bước riêng, chạy tay theo `docs/van-hanh/PHAT-HANH-RN.md`.

## Còn thiếu và lưu ý

- #547 (nhánh `dot/`) cất riêng tiến độ của khách thay vì gộp như web; chưa đưa vào, cần chủ dự án chọn hướng.
- Gửi góp ý từ iPhone: mã đã có trong main (#537), chạy được sau khi máy chủ được cập nhật (migration 0033).
- Chưa thử trên điện thoại thật; đăng nhập Google và thông báo đẩy chưa thử với máy chủ thật; chưa có tài khoản Apple.
- Tài khoản đã bị tụt số bài từ trước #541 không tự khôi phục được.
