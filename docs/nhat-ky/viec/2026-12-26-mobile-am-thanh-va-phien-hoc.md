# 2026-12-26 · Âm thanh và phiên học React Native

Issue #412, PR #413 · Phiên Codex

- Nối nút nghe ở bài học, ôn tập, luyện tập, tra cứu, nhập vai và chat vào `src/audio/playSample.ts`. Dùng bản thu theo miền qua Gateway, giọng tiếng Việt trên máy, gói chung và TTS Gateway theo luồng của từng màn. Giữ hệ số nghe chậm 0,75 và thêm tùy chọn giọng trong Cài đặt → Học.
- Dùng Android TextToSpeech và MediaPlayer, iOS AVFoundation. Không thêm thư viện.
- Bổ sung bài nói lại câu, nghe truyện, nhìn tranh, chấm thanh điệu và lối vào ba bài nhập vai trong lộ trình. Dùng lại A1/A2, A3, A7 và A8. Lưu phiên đang học, lượt làm bài, XP và thẻ ôn SM-2 trên máy. Luyện tập theo câu và Ghép câu cũng ghi lượt làm bài và thẻ sai.
- Rà 902 mục của 83 bài và 106 mục đề vượt cấp qua bộ dựng bài ở ba miền. Kiểm thứ tự nguồn phát và nghe chậm bằng mô phỏng. Kiểm lưu bản nháp, XP, dữ liệu cũ và lịch SM-2 bằng kho lưu trữ mô phỏng. Giữ các testID.
- `npx tsc --noEmit -p .` và lệnh bundle Android đã chạy thành công với bản sao các gói workspace được build trong thư mục build của mobile. Bundle ở `%TEMP%\cx.bundle`. Mô-đun Kotlin biên dịch trực tiếp với Android SDK và React Native 0.88.2.
- Chưa chạy trên thiết bị, chưa đối chiếu ảnh giao diện thực tế, chưa build iOS. Gradle dừng vì thiếu Android NDK. Mục Vượt cấp riêng trên bản đồ vẫn cần màn chạy phiên kiểm tra.
