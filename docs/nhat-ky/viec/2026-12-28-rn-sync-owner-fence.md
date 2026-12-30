# Hàng rào chủ tài khoản đồng bộ RN (28/12/2026)

## Vấn đề thực tế
- Nền kiểm tra: #413, `4303f1083b7e157a9f9ca6da33019fc6bf6879fb`. Trước sửa, syncEngine đọc phiên nhưng request dùng getToken mặc định; chỉ kiểm chủ sau phản hồi.
- Chạy mã syncEngine + api-client request/session thật với kho và HTTP fixture cô lập: event attempt.add của A đi trong request hợp schema mang Bearer B (1 refresh, 1 sync). HTTP fixture cố ý dừng, không gọi mạng thật, không dùng tài khoản/dữ liệu người học thật. Gateway ghi theo userId của Bearer và khóa chống trùng gồm (userId, clientEventId), không thể biết chủ cũ của event.
- Cần sửa trước nâng cấp Capacitor → RN giữ dữ liệu. Chuyển đổi native/JS riêng, không nằm trong patch này.

## Thay đổi
- Xác minh chủ trước khi quét, truyền, ACK và áp snapshot, request/retry 401 dùng getUserToken lệ thuộc đúng userId/kind; kiểm thế hệ phiên và chủ snapshot.
- Giữ nguyên UUID/outbox/shadow của chủ cũ; kho vô chủ không tự tạo khách/nhận chủ. Chỉ cài mới thật sự trống đã ghi dấu bền được nhận khách mới có sự kiện guest xác nhận; tài khoản đã có trên kho trắng kéo trước, không gửi mặc định.
- Dấu xung đột và SHA-256 canonical của dữ liệu học/cài đặt/giọng đã thấy cùng chủ, không ghi log hoặc gửi hash. Nếu đã thấy chủ khác, chỉ mở lại khi chứng minh ảnh dữ liệu không đổi; bản cũ chưa có hash chỉ tự mở lại nếu kho thực sự trống và bóng khớp. Không nhận chỉnh sửa không rõ chủ; kho được giữ nguyên. Lưu ID event trước gửi, lưu hoàn tất replacement bền.
- Đăng xuất chờ đúng chủ; giữ nguyên hàng đợi khi keep-local. Remote-deleted B không xóa kho học A, chỉ xóa lịch sử chat đúng B. Xóa đúng chủ vẫn cleanup cũ.
- Scope: syncEngine.ts + test + nhật ký. Chưa thay UI, chưa thiết lập import, chưa thay logic phần thưởng. Merge/discard UI cần cổng riêng (flush lỗi/failedEvents còn lại phải chặn trước merge) và đổi chủ cục bộ toàn diện cần scope riêng.

## Kiểm chứng
- Typecheck RN pass. Targeted sync tests 25/25, gồm A→B→A, retry 401, phản hồi cũ, chủ snapshot sai, chủ không xác định, fresh offline, marker sống qua reload, xóa B bảo toàn A, sign-out theo chủ, chuyển chủ rõ ràng.
- Chạy Jest toàn bộ với Gateway smoke localhost, PGlite RAM và provider fixture cô lập theo script dự án: DB HTTP200, 33/33 suite, 335/335 test pass, không skip.
- Harness request/session thật sau sửa: A queue+B phiên 0 refresh/0 sync; A trở lại 1 refresh/1 sync đúng UUID/A Bearer, contract thật valid, ACK. A→B trong 401: A 1 sync/1 refresh, B 0/0, giữ UUID. Không mạng ngoài, không dữ liệu thật/paid calls.
- Chưa push/gộp, cần review tích hợp và CI đúng head mới. Không kết luận đã chuyển dữ liệu sản xuất.
