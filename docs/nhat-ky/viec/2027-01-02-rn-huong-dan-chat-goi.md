# 2027-01-02 · React Native · Hướng dẫn, chat và gọi bạn bè

- Phiên Codex làm hộ phiên Claude ở issue #654, nhánh `codex/rn-huong-dan-chat-goi`. Thay đổi trong worktree hiện tại.
- `useHomeIntro.ts` ghi cờ bong bóng giới thiệu lúc hiện lần đầu. Trước đó cờ chỉ được ghi khi bấm “Đã hiểu”, giống cách bong bóng web ghi cờ khi đóng. Cờ hướng dẫn màn Học đã xem cũng được ưu tiên khi tiến độ chưa có, để người học đã xem hướng dẫn khỏi quay về màn chào. `WelcomeIntro.tsx` và `LearnerSpotlight.tsx` vốn đã ghi cờ khi spotlight có đích và hiện lên. Các khóa là theo thiết bị. Luồng đổi tài khoản và xóa dữ liệu theo chủ tài khoản đã rà không cho thấy đường xóa các cờ này.
- `SocialChat.tsx` và `useIncomingCall.ts` dùng `auth/realtimeTokens.ts` để gia hạn đúng token mà socket đã lấy, đồng thời kiểm tra phạm vi còn hiệu lực trước và sau khi đọc token. Trước đó cả hai chỉ truyền hàm lấy token lúc kết nối. Hàm gia hạn mặc định đọc phiên Gateway toàn cục. Đường nối lại nền/tiền cảnh vẫn qua nguồn `AppState` của WebSocket dùng chung. Khi kết nối lại, màn chat bù bằng `afterSeq` và hộp thư đọc lại danh sách từ API theo nhịp gom sự kiện 2 giây đã có.
- `useTrialCall.ts` giữ TURN trong thông tin vào cuộc gọi khi yêu cầu ICE kế tiếp trả STUN-only. Test giả lập kiểm tra cấu hình thực sự truyền vào hàm tạo peer. Gateway có thể trả STUN-only qua `CallBackend.ts` khi cấp TURN thất bại. Web `CallScreen.tsx` cũng thay danh sách ICE khi phản hồi thứ hai khác rỗng, nên có cùng khả năng bỏ cấu hình TURN cấp ở lần đầu.
- Rà `nativeMedia.ts` và transport mesh. RN đã xếp hàng ICE đến trước SDP hoặc trong khi bridge áp SDP. Luồng gọi gắn track cục bộ và bật/tắt mic qua `track.enabled`. Android dùng `CallAudioModule.kt` để đặt chế độ gọi và chọn thiết bị giao tiếp. Khi tắt loa ngoài, mã ưu tiên loa tai tích hợp nếu thiết bị có. Chưa tái hiện thêm lỗi ở track, hàng đợi ICE hoặc đường âm thanh. Chưa xác minh nghe hai chiều và định tuyến tai nghe trên thiết bị Android 17 với WebRTC 155.0.2, hay khả năng đi qua TURN trên mạng thực tế.

## Kiểm thử

- Xác nhận 5 ca đỏ trước khi sửa. Hai ca mở lại app, hai ca gia hạn token WebSocket và một ca giữ TURN. Sau sửa cả 5 ca đều đạt.
- Lượt Jest liên quan đầu tiên đạt 83, hỏng 1 trên 84. Ca Spotlight quá 5 giây khi chuyển bước và đã đạt trong lượt toàn bộ.
- `npx tsc --noEmit` đạt.
- ESLint trên 9 tệp TS/TSX đã sửa báo 9 lỗi và 61 cảnh báo. Đối chiếu các tệp gốc từ `HEAD` bằng `eslint --stdin --stdin-filename` cho cùng số lỗi và cảnh báo ở từng tệp. Các lỗi đều thuộc quy tắc phụ thuộc hook `react-hooks/exhaustive-deps` có sẵn.
- Jest toàn bộ (`npx jest --runInBand --silent`) đạt 91/91 bộ, 917 test đạt, 0 hỏng, 5 bỏ qua trên 922 test. `git diff --check` đạt.
