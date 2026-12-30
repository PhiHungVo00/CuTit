# 28/12/2026 — Android: cầu đọc dữ liệu Capacitor khi nâng cấp sang RN

## Phạm vi

- Duy trì dữ liệu học thật khi nâng cấp cùng application ID/chữ ký, không gỡ hoặc đặt lại dữ liệu. Đọc source Preferences 7.0.4 (`CapacitorStorage`, khóa `becutit.auth`) và WebView Capacitor 7.6.10 (origin `https://localhost`).
- Native Android chỉ chạy bản release đúng ID cũ hoặc fixture release cô lập có cờ build tương ứng. Không đọc file LevelDB/SQLite thô, không điều hướng app Web cũ, không kết nối mạng, không cấp bridge JS tùy ý. WebView riêng dùng profile cũ; HTML cố định/CSP, chặn request và Service Worker, kiểm tra origin + marker, allowlist dữ liệu, giới hạn kích thước, chỉ đọc IndexedDB. Không xuất token từ cầu migration.
- Chỉ trả dữ liệu người học gắn với đúng chủ của phiên Capacitor và `becutit.sync.owner`; chặn khi còn cờ đổi chủ/gộp/đăng xuất. Ngoại lệ auth-only: sync và toàn bộ dữ liệu gắn chủ tuyệt đối không có, chỉ cho phép tùy chỉnh thiết bị; không tự tạo tiến độ. JS mapper (việc riêng) phải xác thực/chốt dữ liệu bền vững trước khi gọi `stageAuth` rồi `complete`.
- Dùng AES-GCM/AndroidKeyStore khóa hiện hành, biên nhận ghi cùng session trong commit kho bảo mật, journal riêng sống qua đăng xuất, giữ owner ban đầu bất biến để kiểm tra chéo journal JS; thử lại không ghi đè phiên RN khác hoặc phục hồi phiên đã xóa. Dữ liệu nguồn không bị xóa ở việc này. Kho chat Cu Tít cũ không có chủ → chỉ đếm cả hai kho conversations/messages, giữ nguyên và báo cờ retained; hàng đợi bạn bè cũ chưa có đích RN lưu bền → chặn migration nếu đếm thấy hàng đúng chủ hoặc bất kỳ hàng khác/không rõ chủ, không bỏ hoặc tự gửi lại.

## Kiểm chứng / giới hạn

- Kiểm tra ownership Windows read-only với checker hash xác minh, 407 nhánh live và cây của 19 ref thay đổi; chỉ #413 sở hữu hai tệp hiện hữu, các đường dẫn mới không trùng. Base đúng `4303f1083b7e157a9f9ca6da33019fc6bf6879fb`.
- Test mô phỏng JS template trích nguyên vẹn + IndexedDB fixture 9/9: allowlist, không đọc auth, no-origin/mất marker, IDB không tự tạo, outbox đúng chủ chỉ đếm khóa, không đọc/xuất blob, chat chỉ báo còn dữ liệu, không đọc chủ không rõ, schema sai và giới hạn kích thước. Đây *không* phải chứng minh WebView Android thực.
- Có `LegacyMigrationPolicyTest` (JUnit) kiểm các ID build, allowlist, owner transition và biên nhận chống phục hồi sau logout. Cần tích hợp Gradle cờ `MIGRATION_FIXTURE`, JUnit, mapper RN rồi compile/test Android. Chưa cài lên máy thực, chưa chạy fixture APK cũ → APK RN cùng ID/chữ ký. Chỉ được xem migration thành công sau fixture Android thực chứng minh origin/profile, dữ liệu nguồn nguyên vẹn, interrupted/owner guard và không mạng.

## Quyết định giữ kho cũ không có owner
User duyệt giữ nguyên chat Cu Tít cũ và nháp góp ý không gắn owner, không hiển thị/gửi/chuyển nội dung sang chủ mới. Cầu native chỉ báo `retainedChatHistory` + `retainedFeedbackDraft` boolean, giữ flags trong journal complete; loại khóa nháp góp ý khỏi allowlist trả về RN. Tài khoản có auth + sync.owner khớp có thể mở app thật qua note trung thực sau mapper đã xác minh; auth-only không có sync owner mà vẫn có kho không rõ chủ vẫn chặn, pending social/owner khác vẫn chặn cho đến khi có hồi phục đúng chủ.
