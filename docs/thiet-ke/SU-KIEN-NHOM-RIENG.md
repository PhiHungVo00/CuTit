# Sự kiện từ vựng cho mọi nhóm chat

**Trạng thái 24/12/2026:** chủ dự án chốt ngày 23/12/2026 là mở cho **mọi nhóm chat**, không chọn nhóm. Mã nằm ở PR #335, chưa gộp và chưa lên máy chủ. Khi máy chủ còn tắt, app học ẩn thẻ này, còn trang quản trị có mục Sự kiện nhóm nhưng báo lỗi khi mở. Vì vậy cập nhật và bật máy chủ trước, phát hành giao diện sau.

Đường này tách khỏi lời mời 1–1, bảng Chăm chỉ và XP bài học. Không có mã mời hay liên kết công khai.

**Bật:** `CHAT_ENABLED`, `ADMIN_API_ENABLED`, `PRIVATE_EVENTS_ENABLED` bằng `true` cùng khóa MFA và JWT quản trị ở Gateway; `VITE_PRIVATE_EVENTS_ENABLED=true` khi build hai giao diện. Không còn `PRIVATE_EVENTS_GROUP_ID`. Mặc định tắt: API không đăng ký, thẻ không tải.

## Ai thấy gì

1. Mỗi sự kiện chung cho toàn hệ thống. Mỗi người chơi một lượt, dù ở nhiều nhóm.
2. **Nhóm hợp lệ** với một người và một sự kiện: hội thoại loại nhóm, đang có 2–20 thành viên, người đó còn trong nhóm và vào nhóm không muộn hơn giờ phát hành (`joined_at <= published_at`).
3. Người học thấy và chơi được khi có ít nhất một nhóm hợp lệ, đủ quyền chat, không có vai trò quản trị, không phải người soạn và chưa xem đáp án.
4. **Bảng điểm chỉ gồm người xem và những người cùng hợp lệ với họ trong chính một nhóm chung.** Hợp lệ nhờ hai nhóm khác nhau không tính. Không lộ điểm, bí danh hay số lượng của người ngoài. Vì vậy hai người chơi cùng sự kiện có thể thấy hai bảng khác nhau, và hạng tính trong bảng mà người xem thấy.
5. Bảng trả tối đa 100 dòng, luôn có dòng của người xem. Hạng tính trước khi cắt.
6. Rời nhóm hoặc nhóm giải tán: mất ngay quyền xem những người không còn chung nhóm, và quyền chia sẻ tên của người rời bị thu ở **mọi** sự kiện chung. Còn nhóm chung khác thì vẫn thấy nhau nhưng phải bật lại chia sẻ tên.

Điều kiện nhóm chỉ viết một lần, ở `apps/gateway/src/services/social/eventGroups.ts`. Cả ba phiên bản bảng điểm dùng chung mảnh này. Không chép điều kiện sang nơi khác.

## Các bước

1. Người soạn chọn bản từ vựng đã phát hành, đặt tên và giờ. Tối đa 24 giờ, kết thúc trong 7 ngày tới. Gateway trộn một lần năm câu, mỗi câu bốn lựa chọn, và giữ đề trên máy chủ. Đề sai thì bỏ bản nháp, tạo bản mới.
2. Người duyệt khác người soạn đọc đề, duyệt rồi phát hành trước giờ bắt đầu. Không ai tự duyệt hay phát hành đề của mình, kể cả chủ hệ thống. Nhật ký quản trị ghi cùng giao dịch, không chứa đề hay người học. Soạn và phát hành không xét nhóm.
3. Người chơi đồng ý chia sẻ điểm bằng bí danh, rồi làm bài trong khung giờ. Nộp một lần, gửi lại không đổi điểm. Rút lui thì bỏ điểm và không làm lại. Không lưu lựa chọn từng câu.
4. Hết giờ tự chốt theo đồng hồ Gateway. Chỉ người đã nộp và còn đủ quyền xem được bảng. Đồng điểm cùng hạng. Bảng ẩn 24 giờ sau khi kết thúc, dữ liệu xóa ở lượt dọn mỗi giờ kế tiếp.

## Điều cần giữ

- Ai đã được cấp đáp án (`private_event_previews`) thì không thi và không lên bảng, kể cả sau khi mất vai trò.
- Sự kiện cũ có `group_id` vẫn chỉ mở cho đúng nhóm đó và bị xóa khi nhóm giải tán. Sự kiện mới lưu `group_id = NULL`, không bị xóa theo nhóm.
- `published_seq` của sự kiện mới luôn là `0`, chỉ để thỏa ràng buộc cũ. Không dùng để xét quyền.
- Người được thêm vào nhóm đúng lúc phát hành: giờ vào nhóm lấy lúc bắt đầu yêu cầu thêm. Nếu yêu cầu bắt đầu trước giờ phát hành nhưng ghi xong sau đó một chút, người ấy vẫn được tính là vào trước.

## Kiểm tra

- Test: `private-events`, `private-event-sharing`, `private-events-groups`, `private-events-migration` trong `apps/gateway/test/`. Chạy trên PGlite, và trên PostgreSQL 16 ở CI.
- Trước khi mở cho người dùng: sao lưu, chạy migration khi cờ còn tắt, bật Gateway, thử bằng hai tài khoản quản trị và ít nhất ba người học ở hai nhóm giao nhau, rồi mới phát hành giao diện.
- **Thứ tự migration:** `0026` thuộc PR #334 và `0027` thuộc việc này. Phải gộp và chạy `0026` trước. Drizzle bỏ qua migration có mốc giờ cũ hơn bản đã chạy, nên nếu `0027` chạy trước thì `0026` sẽ không bao giờ chạy.

## Khi phải dừng

Tắt `PRIVATE_EVENTS_ENABLED` ở Gateway và khởi động lại trước, kiểm GET và POST trả 404; sau đó phát hành lại giao diện đã tắt cờ. Không hạ bảng dữ liệu, không tắt chat. Lượt dọn vẫn chạy tới khi hết dữ liệu cũ. Bật lại không gia hạn giờ thi hay tạo lượt mới.
